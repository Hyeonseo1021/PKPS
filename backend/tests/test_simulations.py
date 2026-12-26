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
REPLY = {"kind": "parts", "formula": "none", "title": "세포의 구조", "parts": PARTS}
OHM = "옴의 법칙에 따르면 전류는 전압에 비례하고 저항에 반비례한다."


class WriteTests(unittest.TestCase):
    @patch.object(sims, "_json_reply", return_value=REPLY)
    def test_parts_from_the_note(self, _reply):
        out = sims.write_simulation("세포", CELL, "ko")
        self.assertEqual((out["kind"], out["title"], len(out["parts"])), ("place", "세포의 구조", 4))

    @patch.object(sims, "_json_reply", return_value={**REPLY, "kind": "formula", "formula": "ohm", "parts": []})
    def test_formula_the_note_is_about(self, _reply):
        self.assertEqual(sims.write_simulation("옴의 법칙", OHM, "ko"), {"kind": "formula", "formula": "ohm"})

    @patch.object(sims, "_json_reply", return_value={**REPLY, "kind": "formula", "formula": "ohm"})
    def test_formula_the_note_never_mentions_is_ignored(self, _reply):
        self.assertEqual(sims.write_simulation("세포", CELL, "ko")["kind"], "place")

    @patch.object(sims, "_json_reply", return_value={"kind": "none", "formula": "none", "title": "", "parts": []})
    def test_only_formulas_the_note_backs_up_are_offered(self, reply):
        sims.write_simulation("옴의 법칙", OHM, "ko")
        sims.write_simulation("세포", CELL, "ko")
        (ohm, cell) = [(c.args[0][1]["content"], c.args[3]["properties"]) for c in reply.call_args_list]
        self.assertIn("옴의 법칙: 전류", ohm[0])
        self.assertNotIn("kinetic", ohm[0])
        self.assertIn("ohm", ohm[1]["formula"]["enum"])
        self.assertEqual((cell[1]["kind"]["enum"], cell[1]["formula"]["enum"]), (["parts", "none"], ["none"]))

    @patch.object(sims, "_json_reply", return_value={**REPLY, "kind": "none"})
    def test_parts_sent_with_none_are_ignored(self, reply):
        self.assertIsNone(sims.write_simulation("일기", CELL, "ko"))
        self.assertEqual(reply.call_count, 1)

    @patch.object(sims, "_json_reply", side_effect=[{**REPLY, "parts": PARTS[:2]}, REPLY])
    def test_asks_again_when_too_few_parts_pass(self, reply):
        self.assertEqual(len(sims.write_simulation("세포", CELL, "ko")["parts"]), 4)
        self.assertEqual(reply.call_count, 2)

    @patch.object(sims, "_json_reply", return_value={**REPLY, "parts": PARTS[:3]})
    def test_no_simulation_after_the_second_try(self, reply):
        self.assertIsNone(sims.write_simulation("세포", CELL, "ko"))
        self.assertEqual(reply.call_count, 2)

    @patch.object(sims, "_json_reply", return_value={"kind": "none", "formula": "none", "title": "", "parts": []})
    def test_a_note_that_suits_none_is_asked_about_once(self, reply):
        self.assertIsNone(sims.write_simulation("일기", "오늘은 비가 왔다.", "ko"))
        self.assertEqual(reply.call_count, 1)

    @patch.object(sims, "_json_reply", return_value={**REPLY, "parts": [{**p, "name": n} for p, n in zip(PARTS, ("기상 시간", "점심 식사", "학습 활동", "저녁 휴식"))]})
    def test_made_up_parts_are_not_asked_about_again(self, reply):
        self.assertIsNone(sims.write_simulation("일기", "아침에 일어나 학교에 갔다.", "ko"))
        self.assertEqual(reply.call_count, 1)

    @patch.object(sims, "_json_reply", return_value=["x"])
    def test_wrong_shape(self, _reply):
        with self.assertRaises(AIFormatError):
            sims.write_simulation("세포", CELL, "ko")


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
            self.assertEqual(reply.call_count, 1)
            sims.for_record("prof", "r1", fresh=True)
            self.assertEqual(reply.call_count, 2)
            self.row["content"] += "<p>새 내용</p>"
            sims.for_record("prof", "r1")
            self.assertEqual(reply.call_count, 3)

    def test_none_is_remembered(self):
        with patch.object(sims, "_json_reply", return_value={"kind": "none", "formula": "none", "title": "", "parts": []}) as reply:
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
