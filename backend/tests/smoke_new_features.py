"""Opt-in end-to-end check of the newer features against the running backend, Neo4j and LM Studio:
achievements, time capsules, real-world problems, space radio, alien memory, the training robot, planet alignment, tables in notes and
concept extraction. Prints what the AI made (steps, sentences, questions) so its quality can be read
from the log. Everything lives in a temporary profile that is deleted at the end.

Run from backend/ with the backend up:  .venv\\Scripts\\python -u tests\\smoke_new_features.py
(test-new-features.bat at the project root does this and writes logs\\feature-test.log)
"""
import json
import os
import sys
import time
import traceback
import uuid

import requests

BASE = os.environ.get("PKPS_API_URL", "http://127.0.0.1:8001/api").rstrip("/")
results: list[tuple[str, bool, str]] = []


def call(method, path, payload=None, profile_id=None, ok=(200, 201, 204), timeout=180):
    headers = {"X-Profile-Id": profile_id} if profile_id else {}
    started = time.time()
    response = requests.request(method, BASE + path, json=payload, headers=headers, timeout=timeout)
    took = time.time() - started
    try:
        body = response.json() if response.content else None
    except ValueError:
        body = response.text[:300]
    if response.status_code not in ok:
        raise AssertionError(f"{method} {path}: HTTP {response.status_code} ({took:.1f}s): {body}")
    print(f"  {method} {path} -> {response.status_code} ({took:.1f}s)", flush=True)
    return body


def scenario(name):
    def wrap(fn):
        def run(*args):
            print(f"\n== {name}", flush=True)
            try:
                note = fn(*args) or ""
                results.append((name, True, note))
                print(f"PASS {name} {note}", flush=True)
            except Exception as error:  # keep going: one broken feature must not hide the rest
                results.append((name, False, str(error)[:300]))
                print(f"FAIL {name}: {error}", flush=True)
                traceback.print_exc(limit=2)
        return run
    return wrap


def show(label, value):
    print(f"  [{label}] " + json.dumps(value, ensure_ascii=False, indent=1)[:2500], flush=True)


PLANET = {"difficulty": 2, "orbitRadius": 100, "orbitSpeed": 0.5, "initialAngle": 0, "color": "#123abc"}
MOON = {"difficulty": 2, "orbitRadius": 30, "orbitSpeed": 1, "initialAngle": 0, "color": "#abcdef"}

BACKPROP = ("<p>역전파는 신경망의 가중치를 학습하는 방법이다.</p>"
            "<p>먼저 입력을 넣어 <b>순전파</b>로 출력을 계산한다. 그다음 출력과 정답을 비교해 <b>손실</b>을 구한다. "
            "출력층에서 손실의 기울기를 구하고, <b>체인 룰</b>로 기울기를 한 층씩 앞쪽으로 전달한다. "
            "마지막으로 <b>경사하강법</b>으로 각 가중치를 기울기 반대 방향으로 조금씩 고친다.</p>"
            "<p>층이 깊으면 기울기가 점점 작아지는 기울기 소실 문제가 생길 수 있다.</p>")
REGULAR = ("<p>규제는 과적합을 막기 위해 손실에 벌점을 더하는 방법이다.</p>"
           "<table><thead><tr><th>규제</th><th>벌점</th><th>효과</th></tr></thead>"
           "<tbody><tr><td>L1</td><td>가중치 절댓값의 합</td><td>일부 가중치를 0으로 만들어 희소하게</td></tr>"
           "<tr><td>L2</td><td>가중치 제곱의 합</td><td>가중치를 고르게 작게</td></tr></tbody></table>"
           "<p>람다가 클수록 규제가 세진다.</p>")
VARIANCE = ("<p>분산은 데이터가 평균에서 얼마나 퍼져 있는지 나타낸다. 각 값에서 평균을 뺀 차이를 제곱해 평균 낸다.</p>"
            "<p>표본 분산은 n-1로 나눈다.</p>")


def main():
    profile = call("POST", "/profiles/", {"name": "PKPS feature smoke " + uuid.uuid4().hex[:6]})
    pid = profile["id"]
    print(f"temporary profile {pid}", flush=True)
    try:
        ml = call("POST", "/planets/", {**PLANET, "name": "머신러닝"}, pid)
        stat = call("POST", "/planets/", {**PLANET, "name": "통계"}, pid)
        nn = call("POST", f"/moons/{ml['id']}", {**MOON, "name": "신경망"}, pid)
        reg = call("POST", f"/moons/{ml['id']}", {**MOON, "name": "규제"}, pid)
        var = call("POST", f"/moons/{stat['id']}", {**MOON, "name": "분산"}, pid)
        r_bp = call("POST", "/records/", {"moonId": nn["id"], "title": "역전파 정리", "summary": "출력에서 입력 쪽으로 기울기를 전달해 가중치를 고친다",
                                          "content": BACKPROP, "tags": ["smoke"], "understandingLevel": 40}, pid)
        r_reg = call("POST", "/records/", {"moonId": reg["id"], "title": "L1과 L2 규제 비교", "summary": "벌점을 더해 과적합을 막는다",
                                           "content": REGULAR, "tags": ["smoke"], "understandingLevel": 50}, pid)
        call("POST", "/records/", {"moonId": var["id"], "title": "분산", "summary": "퍼진 정도",
                                           "content": VARIANCE, "tags": ["smoke"], "understandingLevel": 60}, pid)

        @scenario("표가 저장·읽기에서 살아남음")
        def tables():
            saved = next(r for r in call("GET", "/records/", profile_id=pid) if r["id"] == r_reg["id"])
            assert "<table>" in saved["content"] and "<td>L1</td>" in saved["content"], saved["content"][:200]
            return "(표 태그 그대로)"
        tables()

        @scenario("훈장 기록(프로필)")
        def achievements():
            call("POST", "/achievements/count", {"key": "voyages"}, pid)
            call("POST", "/achievements/confidence", {"sure": {"n": 3, "correct": 2}}, pid)
            call("POST", "/achievements/badges", {"earned": {"first-landing": "2026-12-23T00:00:00Z"}}, pid)
            now = call("POST", "/achievements/import", {"voyages": 5, "crewPoints": 7, "badges": {"first-landing": "2027-01-01T00:00:00Z"}}, pid)
            assert (now["voyages"], now["crewPoints"]) == (5, 7), now
            assert now["confidence"]["sure"] == {"n": 3, "correct": 2}, now
            assert now["badges"]["first-landing"].startswith("2026-12-23"), now
            return "(횟수·확신도·훈장·옮기기)"
        achievements()

        @scenario("시간 캡슐")
        def capsules():
            c = call("POST", "/capsules/", {"recordId": r_bp["id"], "question": "체인 룰이 없으면?", "answerThen": "계산이 폭발", "days": 14}, pid)
            assert "answerThen" not in c, "봉인된 답이 응답에 보임"
            listed = call("GET", "/capsules/", profile_id=pid)
            assert len(listed) == 1 and not listed[0]["due"]
            call("POST", f"/capsules/{c['id']}/open", {"answerNow": "x"}, pid, ok=(409,))
            call("POST", f"/capsules/{c['id']}/rate", {"rating": "same"}, pid, ok=(404,))
            call("DELETE", f"/capsules/{c['id']}", profile_id=pid)
            return "(묻기·봉인·도착 전 409·버리기)"
        capsules()

        @scenario("실전 문제 (AI)")
        def repair():
            c = call("POST", "/repair/call", {"recordId": r_bp["id"]}, pid)
            show("실전 문제", {"report": c["report"], "ask": c["ask"], "concept(힌트)": c["concept"]})
            assert c["report"] and c["ask"] and "answer" not in c
            g = call("POST", "/repair/grade", {"callId": c["callId"], "answer": "출력과 정답의 오차로 손실을 구하고, 체인 룰로 기울기를 뒤쪽 층으로 전달해 각 가중치를 기울기 반대 방향으로 고친다.", "hinted": False}, pid)
            show("채점", {k: g[k] for k in ("verdict", "reason", "answer", "why", "repairs")})
            assert g["verdict"] in ("good", "partly", "no")
            call("POST", "/repair/grade", {"callId": c["callId"], "answer": "x"}, pid, ok=(404,))
            return f"(채점 {g['verdict']}, 누적 {g['repairs']})"
        repair()

        @scenario("훈련 로봇 교정 (AI)")
        def crew():
            lesson = call("POST", "/crew/lesson", {"recordId": r_bp["id"]}, pid)
            show("로봇 설명", lesson["sentences"])
            assert 4 <= len(lesson["sentences"]) <= 7 and 1 <= lesson["errors"] <= 2
            graded = call("POST", "/crew/grade", {"lessonId": lesson["lessonId"], "marks": [{"index": 0, "fix": "모르겠음"}]}, pid)
            show("정답(오작동)", [{"문장": s["text"], "고친 문장": s["fix"], "이유": s["why"]} for s in graded["sentences"] if s["wrong"]])
            assert all(s["fix"] and s["fix"] != s["text"] for s in graded["sentences"] if s["wrong"]), "오작동 문장이 바른 문장과 같음"
            assert graded["crewPoints"] is not None, "로봇 점수가 프로필에 저장되지 않음"
            return f"(오작동 {lesson['errors']}개, 점수 {graded['points']}, 누적 {graded['crewPoints']})"
        crew()

        @scenario("우주 라디오 (AI)")
        def radio():
            seg = call("POST", "/radio/segment", {"recordId": r_bp["id"]}, pid)
            show("라디오 원고", {"recap": seg["recap"], "question": seg["question"], "answer": seg["answer"]})
            assert seg["recap"] and seg["question"] and seg["answer"]
            again = call("POST", "/radio/segment", {"recordId": r_bp["id"]}, pid, timeout=10)
            assert again["question"] == seg["question"], "두 번째 원고가 저장분이 아님"
            return "(두 번째는 저장분)"
        radio()

        @scenario("외계인 성격·기억 (AI)")
        def alien():
            q = call("GET", f"/missions/daily?moon_id={nn['id']}&record_id={r_bp['id']}", None, pid)
            show("외계인 질문", {"persona": q.get("persona"), "question": q["question"], "memory": q.get("memory")})
            assert q.get("persona") and q["persona"].get("name"), "외계인 성격이 없음"
            graded = call("POST", "/missions/evaluate", {"moonId": nn["id"], "recordId": r_bp["id"], "question": q["question"], "userAnswer": "잘 모르겠어요.", "followUps": []}, pid)
            again = call("GET", f"/missions/daily?moon_id={nn['id']}&record_id={r_bp['id']}", None, pid)
            show("다음 통화(기억)", {"score": graded.get("masteryScore"), "question": again["question"], "memory": again.get("memory")})
            if graded.get("masteryScore", 5) <= 3:
                assert again.get("memory"), "낮은 점수 뒤에 기억이 없음"
            return f"({q['persona']['name']}, 점수 {graded.get('masteryScore')}, 기억 {'있음' if again.get('memory') else '없음'})"
        alien()

        @scenario("개념 뽑기 (AI)")
        def concepts():
            proposal = call("POST", "/concepts/propose", {"source": "record", "sourceId": r_reg["id"]}, pid)
            show("개념 후보", proposal)
            return ""
        concepts()

        @scenario("행성 직렬 (AI)")
        def alignment():
            q = call("POST", "/alignment/question", {"planetA": stat["id"], "planetB": ml["id"],
                                                    "conceptA": {"name": "분산", "description": "퍼진 정도"},
                                                    "conceptB": {"name": "과적합", "description": ""}, "kind": "related"}, pid)
            show("직렬 질문", {"question": q["question"], "answer": q["answer"], "hint": q["hint"]})
            g = call("POST", "/alignment/grade", {"question": q["question"], "expected": q["answer"],
                                                 "given": "모델이 데이터에 따라 많이 흔들리는 것, 즉 예측의 분산이 크다는 뜻이다."}, pid)
            show("채점", g)
            return f"(채점 {g.get('verdict') or ('맞음' if g.get('correct') else '틀림')})"
        alignment()
    finally:
        try:
            call("DELETE", f"/profiles/{pid}")
            print("\ntemporary profile deleted", flush=True)
        except Exception as error:
            print(f"\n!! could not delete the temporary profile {pid}: {error}", flush=True)

    print("\n==== 결과", flush=True)
    for name, ok, note in results:
        print(f"{'PASS' if ok else 'FAIL'}  {name}  {note}", flush=True)
    failed = sum(1 for _, ok, _ in results if not ok)
    print(f"FEATURE_TEST_FAILED={failed}", flush=True)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
