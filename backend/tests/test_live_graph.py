"""Runs the concept map, probe and expression queries against the real Neo4j, when it is up
(start-dev runs the tests after starting Docker). Everything happens under a throwaway
profile that is deleted at the end, so the library itself is not touched.
Skipped where no database answers (as on a machine without Docker)."""
import time
import unittest
import uuid

from app.db.neo4j_client import DatabaseUnavailable, neo4j_client
from app.models.schemas import KnowledgeRecordCreate, KnowledgeRecordUpdate, MoonCreate, PlanetCreate
from app.services import concept_service as cs
from app.services import exam_service
from app.services import exploration_service as ex
from app.services import expression_service
from app.services.neo4j_service import neo4j_service


_UP: list[bool] = []


def database_up() -> bool:
    """Asked once per run: every live test class shares the answer (and the wait)."""
    if not _UP:
        _UP.append(_probe())
    return _UP[0]


def _probe() -> bool:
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


class LiveDeleteTests(unittest.TestCase):
    """Deleting a subject, resetting and deleting a profile remove everything underneath, each in one quick query."""

    @classmethod
    def setUpClass(cls):
        if not database_up():
            raise unittest.SkipTest("Neo4j is not running")

    def setUp(self):
        self.profile = f"__pkps_test_{uuid.uuid4().hex[:8]}"
        with neo4j_client.get_session() as session:
            session.run("CREATE (:Profile {id: $id, name: 'test', createdAt: '2026-01-01'})", id=self.profile).consume()
        self.addCleanup(neo4j_service.delete_profile, self.profile)

    def fill(self, notes: int = 6) -> str:
        """A subject with two topics, notes with cached questions and call logs, glossary cards,
        plus days, progress, a talk, concepts and a capsule on the profile. Returns the planet id."""
        planet = neo4j_service.create_planet(self.profile, PlanetCreate(name="삭제 시험", difficulty=3, orbitRadius=10, orbitSpeed=0.1, initialAngle=0.0, color="#7fb2ff"))["id"]
        with neo4j_client.get_session() as session:
            for m in range(2):
                moon = neo4j_service.create_moon(self.profile, planet, MoonCreate(name=f"주제 {m}", difficulty=2, orbitRadius=1.5, orbitSpeed=0.1, initialAngle=0.0, color="#7fb2ff"))["id"]
                for n in range(notes):
                    record = neo4j_service.create_record(self.profile, KnowledgeRecordCreate(
                        moonId=moon, title=f"기록 {n}", summary="", content="<p>x</p>", tags=[], understandingLevel=40))["id"]
                    session.run("MATCH (r:KnowledgeRecord {id: $id}) UNWIND range(1, 4) AS i "
                                "CREATE (r)-[:HAS_QUESTION]->(:Question {id: $id + '-q' + toString(i), pkpsTest: $p})", id=record, p=self.profile).consume()
                session.run("MATCH (m:Moon {id: $id}) UNWIND range(1, 8) AS i "
                            "CREATE (m)-[:HAS_ENCOUNTER_LOG]->(:EncounterLog {id: $id + '-l' + toString(i), moonId: $id, pkpsTest: $p}) "
                            "CREATE (m)-[:HAS_SUPPLY]->(:Supply {id: $id + '-s' + toString(i), pkpsTest: $p})", id=moon, p=self.profile).consume()
            session.run("MATCH (pl:Planet {id: $planet}) UNWIND range(1, 30) AS i "
                        "CREATE (pl)-[:HAS_TERM]->(:Term {id: $planet + '-t' + toString(i), term: 't', definition: 'd', pkpsTest: $p})", planet=planet, p=self.profile).consume()
            session.run("MATCH (pr:Profile {id: $p}) UNWIND range(1, 40) AS i "
                        "CREATE (pr)-[:HAS_DAY]->(:StudyDay {date: 'd' + toString(i), pkpsTest: $p}) "
                        "CREATE (pr)-[:HAS_PROGRESS]->(:ProgressDay {date: 'd' + toString(i), planetId: $planet, pkpsTest: $p}) "
                        "CREATE (pr)-[:HAS_CONCEPT]->(:Concept {id: $p + '-c' + toString(i), pkpsTest: $p}) "
                        "CREATE (pr)-[:HAS_CAPSULE]->(:Capsule {id: $p + '-k' + toString(i), pkpsTest: $p}) "
                        "CREATE (pr)-[:HAS_TALK]->(:TalkLog {id: $p + '-g' + toString(i), pkpsTest: $p})", p=self.profile, planet=planet).consume()
        return planet

    def left(self) -> dict:
        """Labels still in the database from this test's profile (the planets, moons and notes carry no mark, so by reach too)."""
        with neo4j_client.get_session() as session:
            marked = session.run("MATCH (n {pkpsTest: $p}) RETURN labels(n)[0] AS label, count(*) AS c", p=self.profile)
            counts = {row["label"]: row["c"] for row in marked}
            reach = session.run("MATCH (:Profile {id: $p})-[*1..4]->(n) WHERE n:Planet OR n:Moon OR n:KnowledgeRecord "
                                "RETURN labels(n)[0] AS label, count(DISTINCT n) AS c", p=self.profile)
            counts.update({row["label"]: row["c"] for row in reach})
        return counts

    def test_what_hung_on_a_deleted_note_or_topic_is_let_go_and_a_cleared_exam_puts_reviews_back(self):
        planet = neo4j_service.create_planet(self.profile, PlanetCreate(name="흔적 시험", difficulty=3, orbitRadius=10, orbitSpeed=0.1, initialAngle=0.0, color="#7fb2ff"))["id"]
        moons = [neo4j_service.create_moon(self.profile, planet, MoonCreate(name=f"주제 {i}", difficulty=2, orbitRadius=1.5, orbitSpeed=0.1, initialAngle=0.0, color="#7fb2ff"))["id"] for i in range(2)]
        notes = [neo4j_service.create_record(self.profile, KnowledgeRecordCreate(moonId=moon, title="기록", summary="", content="<p>x</p>", tags=[], understandingLevel=40))["id"] for moon in moons]

        def run(query, **params):
            with neo4j_client.get_session() as session:
                return session.run(query, **params).data()

        run("MATCH (pl:Planet {id: $planet}) UNWIND range(0, 1) AS i "
            "CREATE (pl)-[:HAS_TERM]->(:Term {id: $planet + '-t' + toString(i), term: 't', definition: 'd', moonId: $moons[i], sourceRecordId: $notes[i], nextReviewDate: '2099-03-01'})",
            planet=planet, moons=moons, notes=notes)
        run("MATCH (r:KnowledgeRecord) WHERE r.id IN $notes SET r.nextReviewDate = '2099-02-01' "
            "CREATE (r)-[:HAS_QUESTION]->(:Question {id: r.id + '-q'})", notes=notes)
        cards = lambda: {row["id"][-1]: (row["moonId"], row["source"]) for row in run(
            "MATCH (:Planet {id: $planet})-[:HAS_TERM]->(t) RETURN t.id AS id, t.moonId AS moonId, t.sourceRecordId AS source", planet=planet)}
        questions = lambda: run("MATCH (r:KnowledgeRecord {id: $id})-[:HAS_QUESTION]->(q) RETURN count(q) AS c", id=notes[0])[0]["c"]

        # Saving the same text again keeps the quiz; changed text drops it.
        neo4j_service.update_record(self.profile, notes[0], KnowledgeRecordUpdate(title="기록", summary="", content="<p>x</p>", understandingLevel=60))
        self.assertEqual(questions(), 1)
        neo4j_service.update_record(self.profile, notes[0], KnowledgeRecordUpdate(content="<p>y</p>"))
        self.assertEqual(questions(), 0)

        # An exam pulls reviews forward; clearing it puts them back, except one done meanwhile.
        dates = lambda: {row["id"]: row["d"] for row in run(
            "MATCH (:Planet {id: $planet})-[:HAS_MOON|HAS_RECORD|HAS_TERM*1..2]->(x) WHERE x:KnowledgeRecord OR x:Term RETURN x.id AS id, x.nextReviewDate AS d", planet=planet)}
        self.assertEqual(exam_service.set_exam(self.profile, planet, "2099-01-10", "기말", today="2099-01-01")["moved"], 4)
        self.assertTrue(all(d < "2099-01-10" for d in dates().values()))
        exam_service.set_exam(self.profile, planet, "2099-01-20", "기말", today="2099-01-01")  # only the date changes
        run("MATCH (r:KnowledgeRecord {id: $id}) SET r.nextReviewDate = '2099-01-05x'", id=notes[1])  # reviewed since
        exam_service.set_exam(self.profile, planet, None, None, today="2099-01-01")
        after = dates()
        self.assertEqual(after[notes[0]], "2099-02-01")
        self.assertEqual(after[notes[1]], "2099-01-05x")
        self.assertEqual(after[planet + "-t0"], "2099-03-01")

        self.assertTrue(neo4j_service.delete_record(self.profile, notes[0]))
        self.assertEqual(cards(), {"0": (moons[0], None), "1": (moons[1], notes[1])})
        self.assertTrue(neo4j_service.delete_moon(self.profile, planet, moons[1]))
        self.assertEqual(cards(), {"0": (moons[0], None), "1": (None, None)})

    def test_deleting_a_subject_takes_its_topics_notes_cards_and_progress(self):
        planet = self.fill()
        started = time.time()
        self.assertTrue(neo4j_service.delete_planet(self.profile, planet))
        self.assertLess(time.time() - started, 10)
        self.assertEqual(self.left(), {"StudyDay": 40, "Concept": 40, "Capsule": 40, "TalkLog": 40})

    def test_reset_keeps_the_profile_and_its_study_days(self):
        self.fill()
        started = time.time()
        self.assertEqual(neo4j_service.reset_universe(self.profile), {"planets": 1, "moons": 2, "records": 12})
        self.assertLess(time.time() - started, 10)
        self.assertEqual(self.left(), {"StudyDay": 40, "TalkLog": 40})
        self.assertTrue(any(p["id"] == self.profile for p in neo4j_service.get_profiles()))
        self.assertIsNone(neo4j_service.reset_universe("no-such-profile"))

    def test_deleting_a_profile_leaves_nothing(self):
        self.fill()
        started = time.time()
        self.assertTrue(neo4j_service.delete_profile(self.profile))
        self.assertLess(time.time() - started, 10)
        self.assertEqual(self.left(), {})
        self.assertFalse(neo4j_service.delete_profile(self.profile))


if __name__ == "__main__":
    unittest.main()


class LiveCapsuleTests(unittest.TestCase):
    """Time capsules against the real database, in their own throwaway profile."""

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
        planet = neo4j_service.create_planet(cls.profile, PlanetCreate(name="통계", difficulty=2, orbitRadius=10, orbitSpeed=0.1, initialAngle=0.0, color="#7fb2ff"))
        moon = neo4j_service.create_moon(cls.profile, planet["id"], MoonCreate(name="분산", difficulty=2, orbitRadius=1.5, orbitSpeed=0.1, initialAngle=0.0, color="#7fb2ff"))
        cls.record = neo4j_service.create_record(cls.profile, KnowledgeRecordCreate(
            moonId=moon["id"], title="분산", summary="퍼진 정도", content="<p>평균에서 떨어진 거리의 제곱 평균</p>", tags=[], understandingLevel=50))["id"]

    @classmethod
    def tearDownClass(cls):
        neo4j_service.delete_profile(cls.profile)
        with neo4j_client.get_session() as session:
            left = session.run("MATCH (c:Capsule) WHERE c.recordId = $id RETURN count(c) AS n", id=cls.record).single()["n"]
        assert left == 0, "deleting the profile must delete its capsules"

    def test_bury_wait_open(self):
        from datetime import timedelta
        from app.services import capsule_service as caps
        buried = caps.bury(self.profile, self.record, "왜 제곱하지?", "부호를 없애려고", 14)
        self.assertNotIn("answerThen", buried)
        listed = caps.list_capsules(self.profile)
        self.assertEqual([c["question"] for c in listed], ["왜 제곱하지?"])
        self.assertFalse(listed[0]["due"])
        self.assertEqual(caps.open_capsule(self.profile, buried["id"], "x"), "early")
        self.assertIsNone(caps.rate(self.profile, buried["id"], "same"))
        later = caps._now() + timedelta(days=15)
        self.assertTrue(caps.list_capsules(self.profile, later)[0]["due"])
        opened = caps.open_capsule(self.profile, buried["id"], "음수를 없애고 큰 차이를 키우려고", later)
        self.assertEqual(opened["answerThen"], "부호를 없애려고")
        self.assertIn("퍼진 정도", opened["noteThen"])
        self.assertIn("제곱 평균", opened["noteNow"])
        self.assertEqual(caps.rate(self.profile, buried["id"], "better")["rating"], "better")
        self.assertEqual(caps.list_capsules(self.profile, later)[0]["answerNow"], "음수를 없애고 큰 차이를 키우려고")
        self.assertIsNone(caps.bury(self.profile, "no-such-record", "q", "", 14))
        self.assertTrue(caps.delete(self.profile, buried["id"]))
        self.assertEqual(caps.list_capsules(self.profile), [])

    def test_old_docking_count_becomes_repairs(self):
        from app.db.neo4j_client import neo4j_client
        from app.services import achievement_service as ach
        with neo4j_client.get_session() as session:
            session.run("MATCH (p:Profile {id: $id}) SET p.dockings = 3, p.badgesJson = $b", id=self.profile,
                        b='{"docking-1": "2026-12-22T00:00:00Z"}').consume()
        now = ach.get(self.profile)
        self.assertEqual(now["repairs"], 3)
        self.assertIn("repair-1", now["badges"])
        self.assertEqual(ach.count(self.profile, "repairs")["repairs"], 4)
        ach.add_badges(self.profile, {"first-landing": "2026-12-24T00:00:00Z"})
        self.assertEqual(ach.get(self.profile)["repairs"], 4)
        with neo4j_client.get_session() as session:
            props = session.run("MATCH (p:Profile {id: $id}) RETURN properties(p) AS p", id=self.profile).single()["p"]
        self.assertNotIn("dockings", props)
        self.assertNotIn("docking-1", props["badgesJson"])

    def test_defense_and_races_live_on_the_profile(self):
        from app.services import achievement_service as ach
        run = {"at": "2026-12-24T01:00:00Z", "total": 2, "correct": 1, "seconds": 20, "answers": [[8, True], [20, False]]}
        self.assertIsNone(ach.get_race(self.profile, "moon.m.mixed"))
        self.assertTrue(ach.save_race(self.profile, "moon.m.mixed", run))
        self.assertEqual(ach.get_race(self.profile, "moon.m.mixed")["answers"], [[8.0, True], [20.0, False]])
        ach.set_defense(self.profile, "planet-x", 1200)
        self.assertEqual(ach.set_defense(self.profile, "planet-x", 800)["defense"], {"planet-x": 1200})
        with self.assertRaises(LookupError):
            ach.get_race("no-such-profile", "k")

    def test_achievements_live_on_the_profile(self):
        from app.services import achievement_service as ach
        self.assertEqual(ach.get(self.profile)["voyages"], 0)
        ach.count(self.profile, "voyages", 2)
        ach.count(self.profile, "crewPoints", 5)
        ach.add_confidence(self.profile, {"sure": {"n": 3, "correct": 2}})
        ach.add_badges(self.profile, {"first-landing": "2026-12-23T00:00:00Z"})
        now = ach.import_local(self.profile, {"voyages": 1, "crewPoints": 9, "badges": {"first-landing": "2026-12-24T00:00:00Z"}})
        self.assertEqual((now["voyages"], now["crewPoints"]), (2, 9))
        self.assertEqual(now["confidence"]["sure"], {"n": 3, "correct": 2})
        self.assertEqual(ach.get(self.profile)["badges"], {"first-landing": "2026-12-23T00:00:00Z"})
        self.assertIsNone(ach.get("__no_such_profile__"))
