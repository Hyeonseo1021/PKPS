"""Opt-in integration smoke test against a running backend and Neo4j.

Run from backend/: python tests/smoke_live_api.py
All data created by this script belongs to a temporary profile, which is
deleted in the finally block.
"""

import json
import os
import urllib.error
import urllib.request
import uuid


BASE = os.environ.get("PKPS_API_URL", "http://localhost:8001/api").rstrip("/")


def request(method, path, payload=None, profile_id=None):
    headers = {"Content-Type": "application/json"}
    if profile_id:
        headers["X-Profile-Id"] = profile_id
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as response:
            body = response.read()
            return response.status, json.loads(body) if body else None
    except urllib.error.HTTPError as error:
        body = error.read()
        return error.code, json.loads(body) if body else None


def expect(method, path, status, payload=None, profile_id=None):
    actual, body = request(method, path, payload, profile_id)
    if actual != status:
        raise AssertionError(f"{method} {path}: expected {status}, got {actual}: {body}")
    print(f"PASS {method} {path} -> {status}")
    return body


def main():
    profile = expect("POST", "/profiles/", 201, {"name": "PKPS smoke " + uuid.uuid4().hex[:8]})
    profile_id = profile["id"]
    try:
        planet_input = {
            "name": "Test planet", "difficulty": 2, "orbitRadius": 100,
            "orbitSpeed": 0.5, "initialAngle": 0, "color": "#123abc",
        }
        moon_input = {
            "name": "Test moon", "difficulty": 3, "orbitRadius": 30,
            "orbitSpeed": 1, "initialAngle": 0, "color": "#abcdef",
        }
        expect("GET", "/planets/", 422)
        expect("POST", "/planets/", 422, {**planet_input, "name": "  "}, profile_id)
        expect("POST", "/planets/", 404, planet_input, "missing-profile")
        planet = expect("POST", "/planets/", 200, planet_input, profile_id)
        planet_id = planet["id"]
        assert len(expect("GET", "/planets/", 200, profile_id=profile_id)) == 1
        assert all(p["id"] != planet_id for p in expect("GET", "/planets/", 200, profile_id="missing-profile"))
        expect("PUT", f"/planets/{planet_id}", 404, {"name": "Wrong profile", "difficulty": 2}, "missing-profile")
        expect("PUT", f"/planets/{planet_id}", 200, {"name": "Renamed planet", "difficulty": 4}, profile_id)
        expect("POST", "/moons/missing-planet", 404, moon_input, profile_id)
        moon = expect("POST", f"/moons/{planet_id}", 200, moon_input, profile_id)
        moon_id = moon["id"]
        expect("PUT", f"/moons/{planet_id}/{moon_id}", 200, {"name": "Renamed moon", "difficulty": 4}, profile_id)
        record_input = {
            "moonId": moon_id, "title": "Test record", "summary": "Summary",
            "content": "Content", "tags": ["smoke"], "understandingLevel": 25,
        }
        record = expect("POST", "/records/", 200, record_input, profile_id)
        record_id = record["id"]
        expect("PUT", f"/records/{record_id}", 422, {"title": "  "}, profile_id)
        expect("PUT", f"/records/{record_id}", 422, {"title": None}, profile_id)
        expect("PUT", f"/records/{record_id}", 422, {"understandingLevel": 101}, profile_id)
        expect("PUT", f"/records/{record_id}", 422, {}, profile_id)
        assert len(expect("GET", "/records/", 200, profile_id=profile_id)) == 1
        assert expect("GET", "/records/", 200, profile_id="missing-profile") == []
        expect("PUT", f"/records/{record_id}", 404, {"title": "Wrong profile"}, "missing-profile")
        expect("PUT", f"/records/{record_id}", 200, {"title": "Updated record"}, profile_id)
        expect("DELETE", f"/records/{record_id}", 200, profile_id=profile_id)
        expect("DELETE", f"/records/{record_id}", 404, profile_id=profile_id)
        expect("DELETE", f"/moons/{planet_id}/{moon_id}", 200, profile_id=profile_id)
        expect("DELETE", f"/moons/{planet_id}/{moon_id}", 404, profile_id=profile_id)
        expect("DELETE", f"/planets/{planet_id}", 200, profile_id=profile_id)
        expect("DELETE", f"/planets/{planet_id}", 404, profile_id=profile_id)
        assert expect("GET", "/planets/", 200, profile_id=profile_id) == []
    finally:
        expect("DELETE", f"/profiles/{profile_id}", 204)
    print("All live API smoke scenarios passed")


if __name__ == "__main__":
    main()
