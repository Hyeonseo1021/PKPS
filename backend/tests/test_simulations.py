import json
import re
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from app.api import simulations as api
from app.services import simulation_service as sims
from app.services.ai_service import AIFormatError, AIServiceError

CELL = ("세포에는 핵, 미토콘드리아, 리보솜, 세포막이 있다. 핵은 유전 정보를 보관한다. 미토콘드리아는 에너지를 만든다. "
        "리보솜은 단백질을 합성한다. 세포막은 물질의 출입을 조절한다.")
PARTS = [
    {"name": "핵", "place": "유전 정보를 보관하는 곳", "why": "핵 안에 DNA가 있다."},
    {"name": "미토콘드리아", "place": "에너지를 만드는 곳", "why": "세포 호흡이 일어난다."},
    {"name": "리보솜", "place": "단백질을 합성하는 곳", "why": "단백질 합성을 맡는다."},
    {"name": "세포막", "place": "물질의 출입을 조절하는 경계", "why": "안팎을 나눈다."},
]
REPLY = {"note": "study", "kind": "parts", "title": "세포의 구조", "parts": PARTS}
OHM = "옴의 법칙에 따르면 전류는 전압에 비례하고 저항에 반비례한다."


class WriteTests(unittest.TestCase):
    @patch.object(sims, "_json_reply", return_value=REPLY)
    def test_parts_from_the_note(self, _reply):
        out = sims.write_simulation("세포", CELL, "ko")
        self.assertEqual((out["kind"], out["title"], len(out["parts"])), ("place", "세포의 구조", 4))

    @patch.object(sims, "_json_reply", return_value={"note": "study", "kind": "ohm"})
    def test_formula_the_note_is_about(self, _reply):
        self.assertEqual(sims.write_simulation("옴의 법칙", OHM, "ko"), {"kind": "formula", "formula": "ohm"})

    @patch.object(sims, "_json_reply", side_effect=[{"note": "study", "kind": "ohm"}, REPLY, REPLY])
    def test_formula_the_note_never_mentions_is_asked_about_again(self, reply):
        self.assertEqual(sims.write_simulation("세포", CELL, "ko")["kind"], "place")
        self.assertEqual(reply.call_count, 3)

    @patch.object(sims, "_json_reply", return_value={"note": "personal", "kind": "parts"})
    def test_only_formulas_the_note_backs_up_are_offered(self, reply):
        sims.write_simulation("옴의 법칙", OHM, "ko")
        sims.write_simulation("세포", CELL, "ko")
        (ohm, cell) = [(c.args[0][1]["content"], c.args[3]["properties"]["kind"]["enum"]) for c in reply.call_args_list]
        self.assertIn("옴의 법칙: 전류", ohm[0])
        self.assertNotIn("kinetic", ohm[0])
        self.assertEqual((ohm[1], cell[1]), (["ohm", "power", "steps", "cases", "parts"], ["steps", "cases", "parts"]))

    @patch.object(sims, "_json_reply", return_value=REPLY)
    def test_the_second_turn_asks_for_the_chosen_kind_alone(self, reply):
        sims.write_simulation("세포", CELL, "ko")
        self.assertEqual(set(reply.call_args_list[1].args[3]["properties"]), {"title", "parts"})

    @patch.object(sims, "_json_reply", side_effect=[REPLY, {**REPLY, "parts": PARTS[:2]}, REPLY])
    def test_asks_again_when_too_few_parts_pass(self, reply):
        self.assertEqual(len(sims.write_simulation("세포", CELL, "ko")["parts"]), 4)
        self.assertEqual(reply.call_count, 3)

    @patch.object(sims, "_json_reply", return_value={**REPLY, "parts": PARTS[:3]})
    def test_no_simulation_after_the_second_try(self, reply):
        self.assertIsNone(sims.write_simulation("세포", CELL, "ko"))
        self.assertEqual(reply.call_count, 3)

    @patch.object(sims, "_json_reply", return_value={"note": "personal", "kind": "parts"})
    def test_a_note_that_suits_none_is_asked_about_once(self, reply):
        self.assertIsNone(sims.write_simulation("일기", "오늘은 비가 왔다.", "ko"))
        self.assertEqual(reply.call_count, 1)

    @patch.object(sims, "_json_reply", return_value={**REPLY, "parts": [{**p, "name": n} for p, n in zip(PARTS, ("기상 시간", "점심 식사", "학습 활동", "저녁 휴식"))]})
    def test_made_up_parts_are_not_asked_about_again(self, reply):
        self.assertIsNone(sims.write_simulation("일기", "아침에 일어나 학교에 갔다.", "ko"))
        self.assertEqual(reply.call_count, 2)

    @patch.object(sims, "_json_reply", return_value=["x"])
    def test_wrong_shape(self, _reply):
        with self.assertRaises(AIFormatError):
            sims.write_simulation("세포", CELL, "ko")


PAGE_FAULT = ("페이지 폴트가 발생하면 운영체제가 처리한다. 먼저 트랩이 걸리고, 디스크에서 페이지를 찾아 빈 프레임에 적재한다. "
              "그다음 페이지 테이블을 갱신하고 명령을 다시 실행한다.")
STEPS = [
    {"name": "트랩 발생", "what": "운영체제로 제어가 넘어간다.", "why": "없는 페이지를 읽으려 했기 때문이다."},
    {"name": "페이지 적재", "what": "디스크의 페이지를 빈 프레임에 읽어 온다.", "why": "운영체제가 제어를 받아야 읽을 수 있다."},
    {"name": "페이지 테이블 갱신", "what": "새 위치를 적는다.", "why": "적재한 위치가 정해져야 적을 수 있다."},
    {"name": "명령 다시 실행", "what": "멈췄던 명령을 처음부터 한다.", "why": "이제 페이지를 찾을 수 있다."},
]
BURN = "가벼운 화상은 흐르는 찬물에 식힌다. 물집이 생기면 터뜨리지 않고 깨끗한 천으로 덮는다. 넓은 화상은 바로 119에 신고한다."
CASES = [
    {"rule": "가벼운 화상은 흐르는 찬물에 식힌다.", "when": "가벼운 화상", "answer": "흐르는 찬물에 식힌다", "scene": "냄비에 손끝이 살짝 닿아 붉어졌다."},
    {"rule": "물집이 생기면 터뜨리지 않고 깨끗한 천으로 덮는다.", "when": "물집이 생기면", "answer": "깨끗한 천으로 덮는다", "scene": "덴 자리가 볼록하게 부풀었다."},
    {"rule": "넓은 화상은 바로 119에 신고한다.", "when": "넓은 화상", "answer": "119에 신고한다", "scene": "뜨거운 물이 등 전체에 쏟아졌다."},
]


class FlowAndScenarioTests(unittest.TestCase):
    def write(self, text, *replies):
        with patch.object(sims, "_json_reply", side_effect=[{"note": "study", **replies[0]}, *replies]) as reply:
            return sims.write_simulation("노트", text, "ko"), reply.call_count - 1

    def test_steps_keep_their_order(self):
        out, _ = self.write(PAGE_FAULT, {"kind": "steps", "title": "페이지 폴트 처리", "steps": STEPS, "parts": PARTS})
        self.assertEqual((out["kind"], [s["name"] for s in out["steps"]]), ("flow", [s["name"] for s in STEPS]))

    def test_steps_the_note_never_mentions_are_dropped(self):
        made_up = {"name": "캐시 비우기", "what": "모두 지운다.", "why": "깨끗해야 한다."}
        self.assertEqual(len(sims.clean_steps([*STEPS, made_up, STEPS[0], None], PAGE_FAULT)), 4)

    def test_a_step_in_other_words_counts_by_what_happens(self):
        # What gemma-4-e2b really sent.
        steps = [{"name": "정보 갱신", "what": "페이지 테이블을 갱신한다.", "why": "위치가 바뀌었다."}, {"name": "프레임 확보", "what": "빈 프레임을 찾아 적재한다.", "why": "자리가 있어야 한다."}]
        self.assertEqual(len(sims.clean_steps(steps, PAGE_FAULT)), 2)

    def test_days_are_not_steps(self):
        days = [{"name": name, "what": f"{name}에 책을 {i}번 읽는다.", "why": "계획이다."} for i, name in enumerate(("월요일", "주말", "3일 차", "오전 운동"))]
        self.assertEqual(sims.clean_steps(days, "월요일 주말 3일 차 오전 운동 책을 읽는다"), [])

    def test_cases_have_their_own_answers(self):
        out, _ = self.write(BURN, {"kind": "cases", "title": "화상 응급 처치", "cases": CASES})
        self.assertEqual((out["kind"], len(out["cases"])), ("scenario", 3))
        self.assertEqual(out["cases"][0], {"answer": "흐르는 찬물에 식힌다", "when": "가벼운 화상", "scene": "냄비에 손끝이 살짝 닿아 붉어졌다.", "why": CASES[0]["rule"]})

    def test_cases_the_note_does_not_back_up_are_dropped(self):
        wrong = [
            {**CASES[1], "answer": CASES[0]["answer"]},  # the answer of another case
            {**CASES[1], "answer": "병원 문제 해결"},  # not in its own sentence
            {**CASES[1], "rule": "감기에 걸리면 따뜻한 차를 마신다."},  # not in the note
            {**CASES[2], "scene": "바로 119에 신고한다고 말했다."},  # told by the scene
            {**CASES[1], "when": "어느 경우든"},  # right in every case
        ]
        for case in wrong:
            self.assertEqual([c["answer"] for c in sims.clean_cases([CASES[0], case], BURN)], [CASES[0]["answer"]], case)

    def test_an_answer_inside_another_is_dropped(self):
        note = "주소가 바뀌면 301을 쓴다. 급하면 301을 두 번 쓴다."
        cases = [{"rule": "주소가 바뀌면 301을 쓴다.", "when": "주소가 바뀌면", "answer": "301", "scene": "가게가 이사했다."},
                 {"rule": "급하면 301을 두 번 쓴다.", "when": "급하면", "answer": "301을 두 번", "scene": "시간이 없다."}]
        self.assertEqual([c["answer"] for c in sims.clean_cases(cases, note)], ["301을 두 번"])

    def test_too_few_are_asked_about_once_more(self):
        out, calls = self.write(BURN, {"kind": "cases", "cases": CASES[:2]}, {"kind": "cases", "title": "", "cases": CASES})
        self.assertEqual((out["title"], calls), ("노트", 2))
        self.assertEqual(self.write(PAGE_FAULT, *[{"kind": "steps", "steps": STEPS[:2]}] * 2), (None, 2))

    def test_a_personal_note_gets_none_whatever_the_kind(self):
        self.assertEqual(self.write(PAGE_FAULT, {"note": "personal", "kind": "steps", "steps": STEPS}), (None, 0))


class CleanTests(unittest.TestCase):
    def names(self, *extra):
        return [p["name"] for p in sims.clean_parts([*PARTS, *extra], CELL)]

    def test_drops_what_the_note_does_not_name(self):
        self.assertNotIn("골지체", self.names({"name": "골지체", "place": "물질을 포장하는 곳", "why": "포장한다."}))

    def test_drops_doubles_and_empty_ones(self):
        self.assertEqual(len(self.names(PARTS[0], {"name": "세포", "place": "유전 정보를 보관하는 곳", "why": "x"}, {"name": "세포", "place": "", "why": "x"}, None, "핵")), 4)

    def test_drops_places_that_give_a_name_away(self):
        parts = [{**PARTS[0], "place": "핵이 있는 곳"}, *PARTS[1:3], {**PARTS[3], "place": "리보솜을 감싸는 경계"}]
        self.assertEqual([p["name"] for p in sims.clean_parts(parts, CELL)], ["미토콘드리아", "리보솜"])

    def test_short_place_takes_the_fuller_reason(self):
        # What gemma-4-e2b really sent: this RAM place would fit the SSD too.
        note = "CPU는 계산한다. RAM은 실행 중인 데이터를 잠시 저장한다. SSD는 파일을 보관한다."
        ram = {"name": "RAM", "place": "프로그램과 데이터 저장", "why": "실행 중인 프로그램과 데이터를 잠시 저장하며 전원이 꺼지면 내용이 사라진다."}
        self.assertEqual(sims.clean_parts([ram], note)[0]["place"], ram["why"].rstrip("."))
        named = {**ram, "why": "RAM은 실행 중인 프로그램과 데이터를 잠시 저장하는 부품이다."}
        self.assertEqual(sims.clean_parts([named], note)[0]["place"], ram["place"])

    def test_the_whole_is_not_a_part(self):
        whole = {"name": "세포", "place": "생물을 이루는 가장 작은 단위", "why": "모든 생물이 가진다."}
        self.assertNotIn("세포", [p["name"] for p in sims.clean_parts([whole, *PARTS], CELL, "세포의 구조")])
        self.assertIn("세포", [p["name"] for p in sims.clean_parts([whole, *PARTS[:3]], CELL, "세포의 구조")])

    def test_not_a_list(self):
        self.assertEqual(sims.clean_parts("핵", CELL), [])

    def test_formula_needs_its_quantities(self):
        self.assertTrue(sims.formula_fits("ohm", OHM))
        self.assertTrue(sims.formula_fits("kinetic", "운동 에너지는 속력의 제곱에 비례한다."))
        self.assertFalse(sims.formula_fits("ohm", "전류가 흐른다."))
        self.assertFalse(sims.formula_fits("none", OHM))
        self.assertFalse(sims.formula_fits("made-up", OHM))


class RecordTests(unittest.TestCase):
    def setUp(self):
        self.row = {"id": "r1", "title": "세포", "summary": "", "content": f"<p>{CELL}</p>", "spec": None, "key": None, "language": "ko", "moonId": "m1"}
        self.session = MagicMock()
        self.session.run.side_effect = self.run_query
        client = patch.object(sims, "neo4j_client").start()
        client.get_session.return_value.__enter__.return_value = self.session
        self.addCleanup(patch.stopall)

    def run_query(self, query, **params):
        if "SET r.simSpec" in query:
            self.row.update(spec=params["spec"], key=params["key"])
        return MagicMock(single=lambda: self.row)

    def test_made_once_per_version_of_the_note(self):
        with patch.object(sims, "_json_reply", return_value=REPLY) as reply:
            first = sims.for_record("prof", "r1")
            self.assertEqual(sims.for_record("prof", "r1"), first)
            self.assertEqual(reply.call_count, 2)
            sims.for_record("prof", "r1", fresh=True)
            self.assertEqual(reply.call_count, 4)
            self.row["content"] += "<p>새 내용</p>"
            sims.for_record("prof", "r1")
            self.assertEqual(reply.call_count, 6)

    def test_none_is_remembered(self):
        with patch.object(sims, "_json_reply", return_value={"note": "personal", "kind": "parts"}) as reply:
            self.assertIsNone(sims.for_record("prof", "r1")["simulation"])
            self.assertIsNone(sims.for_record("prof", "r1")["simulation"])
            self.assertEqual(reply.call_count, 1)

    def test_failed_ai_leaves_the_saved_one(self):
        self.row.update(spec=json.dumps({"kind": "formula", "formula": "ohm"}), key="old")
        with patch.object(sims, "_json_reply", side_effect=AIServiceError("꺼짐")), self.assertRaises(AIServiceError):
            sims.for_record("prof", "r1")
        self.assertEqual(self.row["key"], "old")

    def test_missing_note_is_404(self):
        self.row = None
        with self.assertRaises(HTTPException) as caught:
            api.from_record(api.FromRecord(recordId="x"), "prof")
        self.assertEqual(caught.exception.status_code, 404)


class CatalogTests(unittest.TestCase):
    def test_formulas_match_the_screen(self):
        source = (Path(__file__).parents[2] / "frontend/src/utils/simFormula.ts").read_text(encoding="utf-8")
        self.assertEqual(set(re.findall(r"^    id: '([a-z]+)', title:", source, re.MULTILINE)), set(sims.FORMULAS))


if __name__ == "__main__":
    unittest.main()
