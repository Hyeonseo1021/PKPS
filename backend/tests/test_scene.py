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
REPLY = {"act": "sell", "items": [{"thing": "coffee", "count": 1}], "reply": "Here you go."}


def answer(**reply):
    with patch.object(scene, "_json_reply", return_value={**REPLY, **reply}):
        return scene.answer(**SCENE)


def correct(said, before="Hi! What can I get for you?", **reply):
    with patch.object(scene, "_json_reply", return_value={"natural": False, "why": "까닭", **reply}):
        return scene.correct(before, said)


class SceneTests(unittest.TestCase):
    def test_a_sale(self):
        self.assertEqual(answer(), REPLY)

    def test_only_listed_acts_and_things_count(self):
        self.assertEqual(answer(act="explode")["act"], "none")
        self.assertEqual(answer(items=[{"thing": "gold", "count": 1}]), {"act": "none", "items": [], "reply": "Here you go."})
        self.assertEqual((answer(act="cut", items=[])["act"], answer(act="none")["items"]), ("cut", []))
        self.assertEqual(answer(items="coffee")["act"], "none")

    def test_counts_are_kept_sane(self):
        self.assertEqual([answer(items=[{"thing": "coffee", "count": c}])["items"][0]["count"] for c in (0, 500, "two", True)], [1, 9, 1, 1])
        self.assertEqual(answer(items=[{"thing": "coffee", "count": 1}] * 2)["items"], [{"thing": "coffee", "count": 2}])

    def test_the_model_sees_the_scene(self):
        with patch.object(scene, "_json_reply", return_value=REPLY) as call:
            scene.answer(**SCENE)
        system, user = (m["content"] for m in call.call_args.args[0])
        for part in ("Mia", "coffee: $3", "sell: the visitor asks", "coffee: hot coffee"):
            self.assertIn(part, system)
        self.assertIn("Mia: Hi!\n\nVisitor: I want coffee", user)

    def test_an_empty_answer_is_tried_again_and_then_reported(self):
        for empty in (" ", "..."):
            with patch.object(scene, "_json_reply", return_value={**REPLY, "reply": empty}) as call, self.assertRaises(AIFormatError):
                scene.answer(**SCENE)
            self.assertEqual(call.call_count, 2)

    def test_a_correction(self):
        self.assertEqual(correct("I want coffee", better="Can I have a coffee, please?"), {"better": "Can I have a coffee, please?", "why": "까닭"})

    def test_what_is_no_correction_is_dropped(self):
        fine = {"better": "", "why": ""}
        self.assertEqual(correct("I want coffee", better="i want coffee."), fine)
        self.assertEqual(correct("How much is the cake?", better="It is five dollars."), fine)
        self.assertEqual(correct("What can I get", better="Hi! What can I get for you?"), fine)
        self.assertEqual(correct("A tea, please", natural=True, better="Can I have a tea, please?"), fine)
        self.assertEqual(correct("He go to station", better="I went to the station."), fine)
        with patch.object(scene, "_json_reply") as call:
            self.assertEqual(scene.correct("Hi!", "커피 주세요"), fine)
        call.assert_not_called()

    def test_route(self):
        with patch.object(api.scene_service, "answer", return_value=REPLY):
            self.assertEqual(api.speak(api.Speech(**SCENE), "p1"), REPLY)
        with patch.object(api.scene_service, "answer", side_effect=AIServiceError("x", 503)), self.assertRaises(HTTPException):
            api.speak(api.Speech(**SCENE), "p1")
        with self.assertRaises(ValidationError):
            api.Speech(**{**SCENE, "said": "  "})
        with patch.object(api.scene_service, "correct", return_value={"better": "", "why": ""}) as call:
            api.correct(api.Sentence(said=" Hi there "), "p1")
        call.assert_called_once_with("", "Hi there")


if __name__ == "__main__":
    unittest.main()
