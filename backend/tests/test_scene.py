import unittest
from unittest.mock import patch

from fastapi import HTTPException
from pydantic import ValidationError

from app.api import simulations as api
from app.services import scene_service as scene
from app.services.ai_service import AIFormatError, AIServiceError

SCENE = {
    "name": "Mia", "role": "You are a barista.", "facts": ["coffee: $3"],
    "acts": [{"id": "sell", "when": "the visitor asks for something", "needsThing": True}, {"id": "cut", "when": "a discount", "needsThing": False}],
    "things": [{"id": "coffee", "name": "hot coffee"}], "history": [{"who": "them", "text": "Hi!"}], "said": "I want coffee",
}
REPLY = {"reply": "Here you go.", "act": "sell", "thing": "coffee", "count": 1, "better": "Can I have a coffee, please?", "why": "부탁하는 말이에요."}


def answer(**reply):
    with patch.object(scene, "_json_reply", return_value={**REPLY, **reply}):
        return scene.answer(**SCENE)


class SceneTests(unittest.TestCase):
    def test_a_sale(self):
        self.assertEqual(answer(), REPLY)

    def test_only_listed_acts_and_things_count(self):
        self.assertEqual(answer(act="explode")["act"], "none")
        self.assertEqual((answer(thing="gold")["act"], answer(thing="gold")["thing"]), ("none", "none"))
        self.assertEqual((answer(act="cut", thing="none")["act"], answer(act="none")["thing"]), ("cut", "none"))

    def test_count_is_kept_sane(self):
        self.assertEqual([answer(count=c)["count"] for c in (0, 500, "two", True)], [1, 9, 1, 1])

    def test_a_correction_that_only_changes_marks_is_dropped(self):
        out = answer(better="i want coffee.")
        self.assertEqual((out["better"], out["why"]), ("", ""))

    def test_the_model_sees_the_scene(self):
        with patch.object(scene, "_json_reply", return_value=REPLY) as call:
            scene.answer(**SCENE)
        system, user = (m["content"] for m in call.call_args.args[0])
        for part in ("Mia", "coffee: $3", "sell: the visitor asks", "coffee: hot coffee"):
            self.assertIn(part, system)
        self.assertIn("Mia: Hi!\n\nVisitor: I want coffee", user)

    def test_an_empty_answer_is_tried_again_and_then_reported(self):
        with patch.object(scene, "_json_reply", return_value={**REPLY, "reply": " "}) as call, self.assertRaises(AIFormatError):
            scene.answer(**SCENE)
        self.assertEqual(call.call_count, 2)

    def test_route(self):
        with patch.object(api.scene_service, "answer", return_value=REPLY):
            self.assertEqual(api.speak(api.Speech(**SCENE), "p1"), REPLY)
        with patch.object(api.scene_service, "answer", side_effect=AIServiceError("x", 503)), self.assertRaises(HTTPException):
            api.speak(api.Speech(**SCENE), "p1")
        with self.assertRaises(ValidationError):
            api.Speech(**{**SCENE, "said": "  "})


if __name__ == "__main__":
    unittest.main()
