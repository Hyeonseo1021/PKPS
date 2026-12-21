import unittest
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from app.api import concepts as api
from app.services import backup_service
from app.services import concept_service as cs
from app.services.backup_service import BackupError


def session_returning(*results):
    """A session whose run() answers in order; each answer works both as rows and as .single()."""
    session = MagicMock()
    answers = []
    for r in results:
        a = MagicMock()
        a.__iter__.return_value = iter(r if isinstance(r, list) else [r])
        a.single.return_value = r if not isinstance(r, list) else (r[0] if r else None)
        answers.append(a)
    session.run.side_effect = answers
    client = MagicMock()
    client.get_session.return_value.__enter__.return_value = session
    return client, session


class KeyTests(unittest.TestCase):
    def test_spacing_case_and_marks_do_not_matter(self):
        self.assertEqual(cs.concept_key("L2 정규화"), cs.concept_key("l2정규화"))
        self.assertEqual(cs.concept_key("Bias-Variance (trade-off)"), "biasvariancetradeoff")


class ProposalTests(unittest.TestCase):
    def test_concepts_reuse_existing_names_and_drop_repeats(self):
        data = {"concepts": [
            {"name": "regularisation", "aliases": ["정규화", "정규화", "regularisation"], "description": "복잡도에 벌점"},
            {"name": "과적합", "aliases": []},
            {"name": "과 적합", "aliases": []},
            {"name": "", "aliases": []},
            "junk",
        ], "relations": [
            {"from": "과적합", "to": "regularisation", "kind": "related"},
            {"from": "경사하강법", "to": "과적합", "kind": "prerequisite"},
            {"from": "과적합", "to": "과적합", "kind": "related"},
            {"from": "과적합", "to": "모르는 개념", "kind": "related"},
            {"from": "과적합", "to": "정규화", "kind": "something"},
            {"from": "정규화", "to": "과적합", "kind": "contrasts"},
            {"from": "과적합", "to": "정규화", "kind": "contrasts"},
        ]}
        cleaned = cs.clean_proposal(data, ["정규화", "경사하강법"])
        self.assertEqual([(c["name"], c["existing"]) for c in cleaned["concepts"]], [("정규화", True), ("과적합", False)])
        self.assertEqual(cleaned["concepts"][0]["aliases"], ["regularisation"])
        self.assertEqual(cleaned["relations"], [
            {"from": "과적합", "to": "정규화", "kind": "related"},
            {"from": "경사하강법", "to": "과적합", "kind": "prerequisite"},
            {"from": "정규화", "to": "과적합", "kind": "contrasts"},
        ])

    def test_at_most_six_concepts(self):
        data = {"concepts": [{"name": f"개념{i}"} for i in range(10)], "relations": []}
        self.assertEqual(len(cs.clean_proposal(data, [])["concepts"]), cs.MAX_CONCEPTS)

    def test_propose_asks_with_what_exists(self):
        row = {"title": "정규화", "text": "<p>L2는 가중치 제곱</p>", "planetId": "p", "planet": "머신러닝", "language": "ko"}
        client, _ = session_returning(row, [{"name": "과적합"}])
        reply = {"concepts": [{"name": "L2 정규화", "aliases": ["ridge"], "description": "d"}], "relations": [{"from": "L2 정규화", "to": "과적합", "kind": "related"}]}
        with patch.object(cs, "neo4j_client", client), patch.object(cs, "_json_reply", return_value=reply) as call:
            result = cs.propose("me", "record", "r1")
        prompt = call.call_args.args[0][1]["content"]
        self.assertIn("과적합", prompt)
        self.assertIn("L2는 가중치 제곱", prompt)
        self.assertEqual(result["relations"], [{"from": "L2 정규화", "to": "과적합", "kind": "related"}])

    def test_unknown_note_is_404(self):
        with patch.object(cs, "propose", return_value=None):
            with self.assertRaises(HTTPException):
                api.propose(api.ProposeRequest(source="record", sourceId="x"), "me")


class EditTests(unittest.TestCase):
    def test_merge_needs_two_different_concepts_of_this_profile(self):
        self.assertFalse(cs.merge("me", "a", "a"))
        client, _ = session_returning({"n": 1})
        with patch.object(cs, "neo4j_client", client):
            self.assertFalse(cs.merge("me", "a", "b"))

    def test_links_only_of_known_kinds(self):
        self.assertFalse(cs.add_link("me", "a", "b", "loves"))
        self.assertFalse(cs.add_link("me", "a", "a", "related"))

    def test_api_relation_uses_from(self):
        payload = api.ApplyRequest(source="record", sourceId="r", concepts=[{"name": "a"}], relations=[{"from": "a", "to": "b", "kind": "is_a"}])
        with patch.object(cs, "apply", return_value=[]) as apply:
            api.apply(payload, "me")
        self.assertEqual(apply.call_args.args[4], [{"from": "a", "to": "b", "kind": "is_a"}])


class LearningUseTests(unittest.TestCase):
    def test_alien_asks_about_a_link_half_the_time(self):
        from app.api import missions
        record = {"id": "r1", "title": "과적합", "content": "c", "planetLanguage": "ko"}
        rel = [{"from": "과적합", "to": "과소적합", "kind": "contrasts"}]
        with patch.object(missions.neo4j_service, "get_record_by_moon_id", return_value=record), \
             patch.object(missions.concept_service, "relations_of_record", return_value=rel), \
             patch.object(missions.random, "random", return_value=0.1), \
             patch.object(missions, "generate_feynman_question", return_value="왜죠?") as generate:
            result = missions.get_daily_mission(moon_id="m", record_id=None, x_profile_id="me")
        self.assertIn("헷갈리기 쉽다", generate.call_args.args[3])
        self.assertTrue(result["aboutRelation"])
        with patch.object(missions.neo4j_service, "get_record_by_moon_id", return_value=record), \
             patch.object(missions.concept_service, "relations_of_record", return_value=rel), \
             patch.object(missions.random, "random", return_value=0.9), \
             patch.object(missions, "generate_feynman_question", return_value="왜죠?") as generate:
            self.assertFalse(missions.get_daily_mission(moon_id="m", record_id=None, x_profile_id="me")["aboutRelation"])
        self.assertIsNone(generate.call_args.args[3])

    def test_relation_question_goes_into_the_prompt(self):
        from app.services import ai_service
        with patch.object(ai_service, "_call_lm_studio", return_value="어떻게 다르죠?") as call:
            ai_service.generate_feynman_question("t", "c", "ko", "'A'와 'B'는 헷갈리기 쉽다")
        self.assertIn("헷갈리기 쉽다", call.call_args.args[0][1]["content"])

    def test_weak_roots_go_into_the_repair_note(self):
        from app.services import exploration_service as ex
        spot = {"kind": "record", "id": "r", "title": "역전파", "text": "t", "reasons": [], "roots": [{"name": "경사하강법", "mastery": 35.0}]}
        with patch.object(ex, "_json_reply", return_value={"gap": "g", "points": ["p"]}) as call:
            ex.reinforce(spot, "ML", "ko")
        self.assertIn("경사하강법(이해도 35%)", call.call_args.args[0][1]["content"])

    def test_gaps_go_into_the_unexplored_moon_search(self):
        from app.services import exploration_service as ex
        ctx = {"planet": "ML", "language": "ko", "moons": [], "gaps": ["앙상블"]}
        with patch.object(ex, "planet_context", return_value=ctx), \
             patch.object(ex, "_json_reply", return_value={"moons": [{"name": "앙상블", "why": "", "difficulty": 3}]}) as call:
            ex.scout_moons("me", "p")
        self.assertIn("아직 다룬 기록이 없는 개념: 앙상블", call.call_args.args[0][1]["content"])


class BackupLinkTests(unittest.TestCase):
    BASE = {"format": "pkps-backup", "version": 1, "Profile": [{"id": "p1"}]}

    def test_links_are_checked(self):
        backup_service._validate({**self.BASE, "_links": [{"type": "ABOUT", "from": "KnowledgeRecord", "to": "Concept", "start": "r", "end": "c", "props": {}}]})
        for bad in ([{"type": "OWNS", "from": "Profile", "to": "Planet", "start": "a", "end": "b"}],
                    [{"type": "ABOUT", "from": "KnowledgeRecord", "to": "Concept", "start": 1, "end": "c"}],
                    [{"type": "CONCEPT_LINK", "from": "Concept", "to": "Concept", "start": "a", "end": "b", "props": {"x": {"y": 1}}}],
                    "nope"):
            with self.assertRaises(BackupError):
                backup_service._validate({**self.BASE, "_links": bad})

    def test_restore_puts_links_back_after_the_nodes(self):
        data = {**self.BASE, "Concept": [{"id": "c1", "name": "과적합", "_parent": "p1"}],
                "_links": [{"type": "CONCEPT_LINK", "from": "Concept", "to": "Concept", "start": "c1", "end": "c2", "props": {"kind": "related"}}]}
        tx = MagicMock()
        session = MagicMock()
        session.begin_transaction.return_value.__enter__.return_value = tx
        client = MagicMock()
        client.get_session.return_value.__enter__.return_value = session
        with patch.object(backup_service, "neo4j_client", client), patch.object(backup_service, "_assets_dir"):
            backup_service.restore(data, {})
        queries = [c.args[0] for c in tx.run.call_args_list]
        self.assertIn("HAS_CONCEPT", queries[2])
        self.assertIn("CONCEPT_LINK", queries[-1])
        self.assertEqual(tx.run.call_args_list[-1].kwargs["links"], [{"start": "c1", "end": "c2", "props": {"kind": "related"}}])


if __name__ == "__main__":
    unittest.main()
