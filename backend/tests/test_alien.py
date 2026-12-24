import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from app.api import missions as api
from app.services import alien_service as al

NOW = datetime(2026, 12, 24, 3, 0, tzinfo=timezone.utc)


def log(days_ago, score, record="r1", question="역전파가 왜 필요한가요?"):
    return {"recordId": record, "date": (NOW - timedelta(days=days_ago)).isoformat(), "question": question,
            "feedback": "체인 룰 설명이 빠졌어요.", "score": score}


class PersonaTests(unittest.TestCase):
    def test_same_planet_same_alien(self):
        self.assertEqual(al.persona_for("planet-a"), al.persona_for("planet-a"))
        self.assertIn(al.persona_for(None), al.PERSONAS)

    def test_planets_get_different_aliens(self):
        names = {al.persona_for(f"planet-{i}")["id"] for i in range(40)}
        self.assertGreaterEqual(len(names), 4)

    def test_public_hides_the_prompt(self):
        self.assertEqual(set(al.public(al.PERSONAS[0])), {"id", "name", "title"})


class MemoryTests(unittest.TestCase):
    def test_a_recent_bad_call_is_remembered(self):
        memory = al.memory_from([log(3, 2)], NOW)
        self.assertEqual((memory["score"], memory["question"]), (2, "역전파가 왜 필요한가요?"))

    def test_a_good_call_after_it_clears_the_memory(self):
        self.assertIsNone(al.memory_from([log(1, 5), log(3, 2)], NOW))

    def test_old_or_unscored_calls_are_forgotten(self):
        self.assertIsNone(al.memory_from([log(al.MEMORY_DAYS + 1, 1)], NOW))
        self.assertIsNone(al.memory_from([{"date": "x", "score": 2}], NOW))
        self.assertIsNone(al.memory_from([], NOW))

    def test_records_to_revisit_take_each_notes_last_call(self):
        logs = [log(1, 5, "r1"), log(2, 2, "r2"), log(3, 1, "r1"), log(4, 3, "r3"), log(200, 1, "r4")]
        self.assertEqual(al.records_to_revisit(logs, NOW), ["r2", "r3"])


RECORD = {"id": "r2", "title": "역전파", "content": "체인 룰로 기울기를 뒤로 전달한다.", "planetLanguage": "ko"}


class MissionTests(unittest.TestCase):
    @patch.object(api.alien_service, "planet_of_moon", return_value="planet-a")
    @patch.object(api.alien_service, "memory_for_record", return_value={"date": NOW.isoformat(), "question": "q?", "feedback": "f", "score": 2})
    @patch.object(api.neo4j_service, "get_record_for_moon", return_value=RECORD)
    @patch.object(api, "generate_feynman_question", return_value="체인 룰은 왜 필요할까요?")
    def test_daily_mission_brings_persona_and_memory(self, gen, _rec, _mem, _planet):
        out = api.get_daily_mission(moon_id="m", record_id="r2", x_profile_id="p")
        self.assertEqual(out["persona"], al.public(al.persona_for("planet-a")))
        self.assertEqual(out["memory"]["question"], "q?")
        kwargs = gen.call_args.kwargs
        self.assertEqual(kwargs["persona"], al.persona_for("planet-a")["style"])
        self.assertEqual(kwargs["memory"]["score"], 2)
        self.assertIsNone(gen.call_args.args[3])  # a remembered gap comes before a concept-map link

    @patch.object(api.alien_service, "planet_of_moon", return_value="planet-a")
    @patch.object(api.alien_service, "revisit_in_moon", return_value=["r2"])
    @patch.object(api.alien_service, "memory_for_record", return_value=None)
    @patch.object(api.neo4j_service, "get_record_for_moon", return_value=RECORD)
    @patch.object(api.neo4j_service, "get_record_by_moon_id")
    @patch.object(api, "generate_feynman_question", return_value="질문?")
    @patch.object(api.random, "random", return_value=0.1)
    def test_a_moon_call_often_goes_back_to_a_weak_note(self, _rand, _gen, by_moon, for_moon, _mem, _revisit, _planet):
        out = api.get_daily_mission(moon_id="m", record_id=None, x_profile_id="p")
        for_moon.assert_called_once_with("p", "m", "r2")
        by_moon.assert_not_called()
        self.assertEqual(out["record_id"], "r2")


if __name__ == "__main__":
    unittest.main()
