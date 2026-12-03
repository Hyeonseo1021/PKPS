"""Opt-in end-to-end AI check against a running backend, Neo4j, and LM Studio.

Run from backend/: python -u tests/smoke_live_ai.py
Creates synthetic study data in a temporary profile and removes it afterward.
"""

import os
import uuid

import requests


BASE = os.environ.get("PKPS_API_URL", "http://localhost:8001/api").rstrip("/")


def request(method, path, payload=None, profile_id=None):
    headers = {"X-Profile-Id": profile_id} if profile_id else {}
    response = requests.request(method, BASE + path, json=payload, headers=headers, timeout=75)
    try:
        body = response.json() if response.content else None
    except ValueError:
        body = response.text[:300]
    if not response.ok:
        raise AssertionError(f"{method} {path}: HTTP {response.status_code}: {body}")
    print(f"PASS {method} {path} -> {response.status_code}", flush=True)
    return body


def main():
    profile = request("POST", "/profiles/", {"name": "PKPS AI smoke " + uuid.uuid4().hex[:8]})
    profile_id = profile["id"]
    try:
        planet = request("POST", "/planets/", {
            "name": "Water cycle", "difficulty": 2, "orbitRadius": 100,
            "orbitSpeed": 0.5, "initialAngle": 0, "color": "#123abc",
        }, profile_id)
        moon = request("POST", f"/moons/{planet['id']}", {
            "name": "Evaporation and condensation", "difficulty": 2, "orbitRadius": 30,
            "orbitSpeed": 1, "initialAngle": 0, "color": "#abcdef",
        }, profile_id)
        record = request("POST", "/records/", {
            "moonId": moon["id"], "title": "The water cycle",
            "summary": "Evaporation makes water vapor; cooling condenses it into clouds.",
            "content": "Sunlight evaporates liquid water into vapor. Cooling condenses vapor into cloud droplets. Rain returns water to the surface.",
            "tags": ["smoke"], "understandingLevel": 50,
        }, profile_id)
        other_record = request("POST", "/records/", {
            "moonId": moon["id"], "title": "Rainfall",
            "summary": "Rain falls when cloud droplets become heavy.",
            "content": "Cloud droplets combine and fall as rain when they become too heavy to stay aloft.",
            "tags": ["smoke"], "understandingLevel": 30,
        }, profile_id)

        mission = request("GET", f"/missions/daily?moon_id={moon['id']}&record_id={record['id']}", profile_id=profile_id)
        assert mission["record_id"] == record["id"]
        question = mission["question"]
        assert isinstance(question, str) and question.rstrip().endswith(("?", "？")), question
        print("PASS generated complete question", flush=True)

        result = request("POST", "/missions/evaluate", {
            "moonId": moon["id"], "recordId": record["id"], "question": question,
            "userAnswer": "Sunlight turns liquid water into vapor. Cooling makes the vapor condense into cloud droplets, and rain brings it back to the ground.",
        }, profile_id)
        assert 1 <= result["masteryScore"] <= 5 and result["aiFeedback"].strip()
        updated_records = request("GET", "/records/", profile_id=profile_id)
        updated = next(item for item in updated_records if item["id"] == record["id"])
        untouched = next(item for item in updated_records if item["id"] == other_record["id"])
        assert updated["nextReviewDate"] and updated["reviewStage"] >= 0
        assert untouched["nextReviewDate"] is None and untouched["reviewStage"] == 0
        print("PASS evaluation updated only the requested record", flush=True)

        blank_sheet = request("GET", f"/missions/blank-sheet/moon/{moon['id']}", profile_id=profile_id)
        assert blank_sheet["moon_id"] == moon["id"]
        recall = request("POST", "/missions/blank-sheet/evaluate", {
            "moonId": moon["id"],
            "userAnswer": "Sunlight evaporates water into vapor; cooling turns vapor into clouds.",
        }, profile_id)
        assert isinstance(recall["remembered"], list) and isinstance(recall["missed"], list)
        print("PASS blank-sheet evaluation", flush=True)
    finally:
        request("DELETE", f"/profiles/{profile_id}")
    print("All live AI smoke scenarios passed", flush=True)


if __name__ == "__main__":
    main()
