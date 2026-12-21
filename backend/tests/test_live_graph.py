"""Runs the concept map, probe and expression queries against the real Neo4j, when it is up
(start-dev runs the tests after starting Docker). Everything happens under a throwaway
profile that is deleted at the end, so the library itself is not touched.
Skipped where no database answers (as on a machine without Docker)."""
import time
import unittest
import uuid

from app.db.neo4j_client import DatabaseUnavailable, neo4j_client
from app.models.schemas import KnowledgeRecordCreate, MoonCreate, PlanetCreate
from app.services import concept_service as cs
from app.services import exploration_service as ex
from app.services import expression_service
from app.services.neo4j_service import neo4j_service


def database_up() -> bool:
    for _ in range(5):
        try:
            with neo4j_client.get_session() as session:
                session.run("RETURN 1").consume()
            return True
        except (DatabaseUnavailable, Exception):
            time.sleep(2)
    return False


class LiveGraphTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            up = database_up()
        except Exception:
            up = False
        if not up:
            raise unittest.SkipTest("Neo4j is not running")
        cls.profile = f"__pkps_test_{uuid.uuid4().hex[:8]}"
        with neo4j_client.get_session() as session:
            session.run("CREATE (:Profile {id: $id, name: 'test', createdAt: '2026-01-01'})", id=cls.profile).consume()
        planet = neo4j_service.create_planet(cls.profile, PlanetCreate(name="머신러닝", difficulty=3, orbitRadius=10, orbitSpeed=0.1, initialAngle=0.0, color="#7fb2ff"))
        cls.planet = planet["id"]
        moon = neo4j_service.create_moon(cls.profile, cls.planet, MoonCreate(name="규제", difficulty=2, orbitRadius=1.5, orbitSpeed=0.1, initialAngle=0.0, color="#7fb2ff"))
        cls.moon = moon["id"]
        record = neo4j_service.create_record(cls.profile, KnowledgeRecordCreate(
            moonId=cls.moon, title="정규화", summary="", content="<p>L2</p>", tags=[], understandingLevel=40))
        cls.record = record["id"]

    @classmethod
    def tearDownClass(cls):
        neo4j_service.delete_profile(cls.profile)

    def test_concept_map_round_trip(self):
        saved = cs.apply(self.profile, "record", self.record,
                         [{"name": "L2 정규화", "aliases": ["ridge"], "description": "제곱 벌점"}, {"name": "과적합", "aliases": ["overfitting"]}],
                         [{"from": "L2 정규화", "to": "과적합", "kind": "related"}, {"from": "과적합", "to": "L2 정규화", "kind": "contrasts"}])
        self.assertEqual(len(saved), 2)
        # The same idea under another name is the same concept.
        again = cs.apply(self.profile, "record", self.record, [{"name": "Ridge", "aliases": []}], [])
        l2 = next(s["id"] for s in saved if s["name"] == "L2 정규화")
        self.assertEqual(again[0]["id"], l2)

        graph = cs.graph(self.profile)
        self.assertEqual({c["name"] for c in graph["concepts"]}, {"L2 정규화", "과적합"})
        self.assertEqual(next(c for c in graph["concepts"] if c["name"] == "과적합")["mastery"], 40)
        self.assertEqual(sorted(l["kind"] for l in graph["links"]), ["contrasts", "related"])
        self.assertEqual([c["name"] for c in cs.concepts_of(self.profile, "record", self.record)], ["L2 정규화", "과적합"])

        detail = cs.detail(self.profile, l2)
        self.assertEqual(detail["records"][0]["title"], "정규화")
        self.assertEqual({l["kind"] for l in detail["links"]}, {"related", "contrasts"})

        self.assertEqual(len(graph["about"]), 2)
        self.assertEqual(len(cs.relations_of_record(self.profile, self.record)), 2)
        self.assertEqual(cs.weak_prerequisites(self.profile, "record", self.record), [])
        self.assertEqual(cs.planet_gaps(self.profile, self.planet), [])

        self.assertTrue(cs.rename(self.profile, l2, "릿지 정규화"))
        over = next(s["id"] for s in saved if s["name"] == "과적합")
        extra = cs.apply(self.profile, "record", self.record, [{"name": "경사하강법"}], [{"from": "경사하강법", "to": "과적합", "kind": "prerequisite"}])
        # 경사하강법 now must come before 과적합 and is only 40% known through this note: a weak root.
        self.assertEqual([r["name"] for r in cs.weak_prerequisites(self.profile, "record", self.record)], ["경사하강법"])
        self.assertTrue(cs.add_link(self.profile, extra[0]["id"], l2, "is_a"))
        self.assertTrue(cs.delete_link(self.profile, extra[0]["id"], l2, "is_a"))
        self.assertTrue(cs.merge(self.profile, extra[0]["id"], over))
        merged = cs.detail(self.profile, over)
        self.assertIn("경사하강법", merged["aliases"])
        self.assertTrue(cs.unlink_source(self.profile, "record", self.record, l2))
        self.assertEqual(cs.remove_orphans(self.profile), 1)
        self.assertTrue(cs.delete(self.profile, over))

    def test_probe_and_expression_queries(self):
        self.assertEqual(ex.planet_context(self.profile, self.planet)["moons"][0]["name"], "규제")
        self.assertEqual(ex.moon_context(self.profile, self.moon)["moon"], "규제")
        added = ex.add_supplies(self.profile, self.moon, [{"kind": "blog", "title": "t", "url": "https://a.example/x"}])
        self.assertEqual(len(added), 1)
        self.assertEqual(ex.add_supplies(self.profile, self.moon, [{"kind": "blog", "title": "t", "url": "https://A.example/x"}]), [])
        self.assertTrue(ex.set_supply_done(self.profile, added[0]["id"], True)["done"])
        self.assertEqual(len(ex.list_supplies(self.profile, self.moon)), 1)
        self.assertTrue(ex.delete_supply(self.profile, added[0]["id"]))
        planet, _, found = ex.weak_material(self.profile, self.planet, [{"kind": "record", "id": self.record, "reasons": []}])
        self.assertEqual((planet, found[0]["title"]), ("머신러닝", "정규화"))
        self.assertEqual(expression_service.expressions(self.profile, self.planet), [])


if __name__ == "__main__":
    unittest.main()
