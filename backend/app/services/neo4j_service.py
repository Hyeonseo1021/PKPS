import uuid
from datetime import datetime, timezone
from app.core.languages import normalize_language
from app.services.srs import blend_understanding, schedule_after_review
from app.db.neo4j_client import neo4j_client
from app.models.schemas import PlanetCreate, MoonCreate, KnowledgeRecordCreate, KnowledgeRecordUpdate

class Neo4jService:
    def __init__(self):
        pass

    # --- LOCAL PROFILES (save slots) ---
    def get_profiles(self):
        query = "MATCH (profile:Profile) RETURN profile ORDER BY profile.createdAt ASC"
        with neo4j_client.get_session() as session:
            return [dict(row["profile"]) for row in session.run(query)]

    def create_profile(self, name: str):
        profile_id = str(uuid.uuid4())
        created_at = datetime.now(timezone.utc).isoformat()
        query = "CREATE (profile:Profile {id: $id, name: $name, createdAt: $createdAt}) RETURN profile"
        with neo4j_client.get_session() as session:
            record = session.run(query, id=profile_id, name=name, createdAt=created_at).single()
            return dict(record["profile"])

    def delete_profile(self, profile_id: str):
        query = """
        MATCH (profile:Profile {id: $id})
        OPTIONAL MATCH (profile)-[:OWNS]->(planet:Planet)
        OPTIONAL MATCH (planet)-[:HAS_MOON]->(moon:Moon)
        OPTIONAL MATCH (moon)-[:HAS_RECORD]->(record:KnowledgeRecord)
        OPTIONAL MATCH (record)-[:HAS_QUESTION]->(question:Question)
        OPTIONAL MATCH (moon)-[:HAS_ENCOUNTER_LOG]->(log:EncounterLog)
        OPTIONAL MATCH (moon)-[:HAS_SUPPLY]->(supply:Supply)
        OPTIONAL MATCH (planet)-[:HAS_TERM]->(term:Term)
        OPTIONAL MATCH (profile)-[:HAS_DAY]->(day:StudyDay)
        OPTIONAL MATCH (profile)-[:HAS_TALK]->(talk:TalkLog)
        OPTIONAL MATCH (profile)-[:HAS_PROGRESS]->(progress:ProgressDay)
        OPTIONAL MATCH (profile)-[:HAS_CONCEPT]->(concept:Concept)
        OPTIONAL MATCH (profile)-[:HAS_CAPSULE]->(capsule:Capsule)
        WITH profile, collect(DISTINCT planet) + collect(DISTINCT moon) + collect(DISTINCT record) + collect(DISTINCT log)
             + collect(DISTINCT question) + collect(DISTINCT term) + collect(DISTINCT day) + collect(DISTINCT talk)
             + collect(DISTINCT progress) + collect(DISTINCT supply) + collect(DISTINCT concept) + collect(DISTINCT capsule) AS nodes
        FOREACH (node IN nodes | DETACH DELETE node)
        DETACH DELETE profile
        RETURN count(profile) AS deleted
        """
        with neo4j_client.get_session() as session:
            return session.run(query, id=profile_id).single()["deleted"] > 0

    def rename_profile(self, profile_id: str, name: str):
        query = "MATCH (profile:Profile {id: $id}) SET profile.name = $name RETURN profile"
        with neo4j_client.get_session() as session:
            record = session.run(query, id=profile_id, name=name).single()
            return dict(record["profile"]) if record else None

    def reset_universe(self, profile_id: str):
        """Deletes every planet, moon, record and review log of a profile, keeping the profile itself."""
        query = """
        MATCH (profile:Profile {id: $id})
        OPTIONAL MATCH (profile)-[:OWNS]->(planet:Planet)
        OPTIONAL MATCH (planet)-[:HAS_MOON]->(moon:Moon)
        OPTIONAL MATCH (moon)-[:HAS_RECORD]->(record:KnowledgeRecord)
        OPTIONAL MATCH (record)-[:HAS_QUESTION]->(question:Question)
        OPTIONAL MATCH (moon)-[:HAS_ENCOUNTER_LOG]->(log:EncounterLog)
        OPTIONAL MATCH (moon)-[:HAS_SUPPLY]->(supply:Supply)
        OPTIONAL MATCH (planet)-[:HAS_TERM]->(term:Term)
        OPTIONAL MATCH (profile)-[:HAS_PROGRESS]->(progress:ProgressDay)
        OPTIONAL MATCH (profile)-[:HAS_CONCEPT]->(concept:Concept)
        OPTIONAL MATCH (profile)-[:HAS_CAPSULE]->(capsule:Capsule)
        WITH profile,
             collect(DISTINCT planet) AS planets, collect(DISTINCT moon) AS moons,
             collect(DISTINCT record) AS records, collect(DISTINCT log) AS logs,
             collect(DISTINCT question) AS questions, collect(DISTINCT term) AS terms,
             collect(DISTINCT progress) AS progress, collect(DISTINCT supply) AS supplies, collect(DISTINCT concept) AS concepts,
             collect(DISTINCT capsule) AS capsules
        FOREACH (node IN planets + moons + records + logs + questions + terms + progress + supplies + concepts + capsules | DETACH DELETE node)
        RETURN size(planets) AS planets, size(moons) AS moons, size(records) AS records
        """
        with neo4j_client.get_session() as session:
            record = session.run(query, id=profile_id).single()
            return dict(record) if record else None

    # --- PLANETS ---
    def get_all_planets(self, profile_id: str):
        query = """
        MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet)
        OPTIONAL MATCH (p)-[:HAS_MOON]->(m:Moon)
        RETURN p, collect(m) as moons
        """
        with neo4j_client.get_session() as session:
            result = session.run(query, profileId=profile_id)
            planets = []
            for record in result:
                p_data = dict(record["p"])
                moons_data = [dict(m) for m in record["moons"]] if record["moons"] else []
                p_data["moons"] = moons_data
                planets.append(p_data)
            return planets

    def create_planet(self, profile_id: str, planet: PlanetCreate):
        planet_id = str(uuid.uuid4())
        query = """
        MATCH (profile:Profile {id: $profileId})
        CREATE (p:Planet {
            id: $id, 
            name: $name, 
            difficulty: $difficulty,
            orbitRadius: $orbitRadius,
            orbitSpeed: $orbitSpeed,
            initialAngle: $initialAngle,
            color: $color,
            language: $language,
            surfaceKind: $surfaceKind
        })
        CREATE (profile)-[:OWNS]->(p)
        RETURN p
        """
        with neo4j_client.get_session() as session:
            result = session.run(query, profileId=profile_id, id=planet_id, **planet.model_dump())
            record = result.single()
            if record:
                p_data = dict(record["p"])
                p_data["moons"] = []
                return p_data
            return None

    def delete_planet(self, profile_id: str, planet_id: str):
        query = """
        MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet {id: $id})
        OPTIONAL MATCH (p)-[:HAS_MOON]->(m:Moon)
        OPTIONAL MATCH (m)-[:HAS_RECORD]->(r:KnowledgeRecord)
        OPTIONAL MATCH (r)-[:HAS_QUESTION]->(q:Question)
        OPTIONAL MATCH (m)-[:HAS_ENCOUNTER_LOG]->(log:EncounterLog)
        OPTIONAL MATCH (m)-[:HAS_SUPPLY]->(s:Supply)
        OPTIONAL MATCH (p)-[:HAS_TERM]->(t:Term)
        WITH p, collect(DISTINCT m) + collect(DISTINCT r) + collect(DISTINCT log) + collect(DISTINCT q) + collect(DISTINCT t) + collect(DISTINCT s) AS children
        FOREACH (child IN children | DETACH DELETE child)
        DETACH DELETE p
        RETURN count(p) AS deleted
        """
        with neo4j_client.get_session() as session:
            return session.run(query, profileId=profile_id, id=planet_id).single()["deleted"] > 0

    def update_planet(self, profile_id: str, planet_id: str, name: str, difficulty: int, language: str | None = None,
                      surface_kind: str | None = None):
        query = """
        MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet {id: $id})
        SET p.name = $name, p.difficulty = $difficulty, p.language = coalesce($language, p.language),
            p.surfaceKind = CASE WHEN $surfaceKind IS NULL THEN p.surfaceKind WHEN $surfaceKind = 'auto' THEN null ELSE $surfaceKind END
        OPTIONAL MATCH (p)-[:HAS_MOON]->(m:Moon)
        RETURN p, collect(m) AS moons
        """
        with neo4j_client.get_session() as session:
            record = session.run(query, profileId=profile_id, id=planet_id, name=name, difficulty=difficulty, language=language,
                                 surfaceKind=surface_kind).single()
            if not record:
                return None
            planet = dict(record["p"])
            planet["moons"] = [dict(moon) for moon in record["moons"] if moon]
            return planet

    # --- MOONS ---
    def create_moon(self, profile_id: str, planet_id: str, moon: MoonCreate):
        moon_id = str(uuid.uuid4())
        query = """
        MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet {id: $planet_id})
        CREATE (m:Moon {
            id: $id, 
            name: $name, 
            difficulty: $difficulty,
            orbitRadius: $orbitRadius,
            orbitSpeed: $orbitSpeed,
            initialAngle: $initialAngle,
            color: $color
        })
        CREATE (p)-[:HAS_MOON]->(m)
        RETURN m
        """
        with neo4j_client.get_session() as session:
            result = session.run(query, profileId=profile_id, planet_id=planet_id, id=moon_id, **moon.model_dump())
            record = result.single()
            return dict(record["m"]) if record else None

    def update_moon(self, profile_id: str, planet_id: str, moon_id: str, name: str, difficulty: int):
        query = """
        MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet {id: $planet_id})-[:HAS_MOON]->(m:Moon {id: $id})
        SET m.name = $name, m.difficulty = $difficulty
        RETURN m
        """
        with neo4j_client.get_session() as session:
            result = session.run(query, profileId=profile_id, planet_id=planet_id, id=moon_id, name=name, difficulty=difficulty)
            record = result.single()
            return dict(record["m"]) if record else None

    def delete_moon(self, profile_id: str, planet_id: str, moon_id: str):
        query = """
        MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet {id: $planet_id})-[:HAS_MOON]->(m:Moon {id: $id})
        OPTIONAL MATCH (m)-[:HAS_RECORD]->(r:KnowledgeRecord)
        OPTIONAL MATCH (r)-[:HAS_QUESTION]->(q:Question)
        OPTIONAL MATCH (m)-[:HAS_ENCOUNTER_LOG]->(log:EncounterLog)
        OPTIONAL MATCH (m)-[:HAS_SUPPLY]->(s:Supply)
        WITH m, collect(DISTINCT r) + collect(DISTINCT log) + collect(DISTINCT q) + collect(DISTINCT s) AS children
        FOREACH (child IN children | DETACH DELETE child)
        DETACH DELETE m
        RETURN count(m) AS deleted
        """
        with neo4j_client.get_session() as session:
            return session.run(query, profileId=profile_id, planet_id=planet_id, id=moon_id).single()["deleted"] > 0


    # --- KNOWLEDGE RECORDS ---
    def moon_exists(self, profile_id: str, moon_id: str) -> bool:
        query = "MATCH (:Profile {id: $profileId})-[:OWNS]->(:Planet)-[:HAS_MOON]->(m:Moon {id: $moonId}) RETURN m.id AS id LIMIT 1"
        with neo4j_client.get_session() as session:
            return session.run(query, profileId=profile_id, moonId=moon_id).single() is not None

    def get_all_records(self, profile_id: str):
        query = "MATCH (:Profile {id: $profileId})-[:OWNS]->(:Planet)-[:HAS_MOON]->(:Moon)-[:HAS_RECORD]->(r:KnowledgeRecord) RETURN r"
        with neo4j_client.get_session() as session:
            result = session.run(query, profileId=profile_id)
            return [dict(record["r"]) for record in result]

    def get_record_by_moon_id(self, profile_id: str, moon_id: str):
        query = "MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet)-[:HAS_MOON]->(:Moon {id: $moonId})-[:HAS_RECORD]->(r:KnowledgeRecord) WHERE coalesce(r.sourceType, '') <> 'Memo' RETURN r, p.language AS language ORDER BY coalesce(r.nextReviewDate, '0000') ASC, r.understandingLevel ASC, r.createdAt DESC LIMIT 1"
        with neo4j_client.get_session() as session:
            result = session.run(query, profileId=profile_id, moonId=moon_id)
            res = result.single()
            return self._record_with_language(res)

    def get_record_for_moon(self, profile_id: str, moon_id: str, record_id: str):
        query = "MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet)-[:HAS_MOON]->(:Moon {id: $moonId})-[:HAS_RECORD]->(r:KnowledgeRecord {id: $recordId}) RETURN r, p.language AS language LIMIT 1"
        with neo4j_client.get_session() as session:
            record = session.run(query, profileId=profile_id, moonId=moon_id, recordId=record_id).single()
            return self._record_with_language(record)

    @staticmethod
    def _record_with_language(row):
        """Record properties plus its planet's study language (absent on older planets)."""
        if not row:
            return None
        record = dict(row["r"])
        record["planetLanguage"] = normalize_language(row["language"])
        return record

    def get_random_record_by_moon_id(self, profile_id: str, moon_id: str):
        query = "MATCH (:Profile {id: $profileId})-[:OWNS]->(:Planet)-[:HAS_MOON]->(:Moon {id: $moonId})-[:HAS_RECORD]->(r:KnowledgeRecord) WHERE coalesce(r.sourceType, '') <> 'Memo' RETURN r ORDER BY rand() LIMIT 1"
        with neo4j_client.get_session() as session:
            record = session.run(query, profileId=profile_id, moonId=moon_id).single()
            return dict(record["r"]) if record else None

    def get_record(self, record_id: str):
        query = "MATCH (r:KnowledgeRecord {id: $id}) RETURN r"
        with neo4j_client.get_session() as session:
            result = session.run(query, id=record_id)
            record = result.single()
            return dict(record["r"]) if record else None

    def create_record(self, profile_id: str, record: KnowledgeRecordCreate):
        record_id = str(uuid.uuid4())
        created_at = datetime.now(timezone.utc).replace(tzinfo=None).isoformat() + "Z"
        query = """
        MATCH (:Profile {id: $profileId})-[:OWNS]->(:Planet)-[:HAS_MOON]->(m:Moon {id: $moonId})
        CREATE (r:KnowledgeRecord {
            id: $id,
            moonId: $moonId,
            title: $title,
            summary: $summary,
            content: $content,
            tags: $tags,
            understandingLevel: $understandingLevel,
            reviewStage: $reviewStage,
            sourceType: $sourceType,
            sourceMetadata: $sourceMetadata,
            nextReviewDate: $nextReviewDate,
            interval: $interval,
            easeFactor: $easeFactor,
            createdAt: $createdAt,
            updatedAt: $createdAt
        })
        CREATE (m)-[:HAS_RECORD]->(r)
        RETURN r
        """
        with neo4j_client.get_session() as session:
            result = session.run(
                query, 
                profileId=profile_id, id=record_id,
                createdAt=created_at, 
                **record.model_dump()
            )
            res = result.single()
            return dict(res["r"]) if res else None

    def update_record(self, profile_id: str, record_id: str, updates: KnowledgeRecordUpdate):
        update_data = updates.model_dump(exclude_unset=True)
        if not update_data:
            return None

        set_clauses = ", ".join([f"r.{k} = ${k}" for k in update_data.keys()])
        query = f"""
        MATCH (:Profile {{id: $profileId}})-[:OWNS]->(:Planet)-[:HAS_MOON]->(:Moon)-[:HAS_RECORD]->(r:KnowledgeRecord {{id: $id}})
        SET {set_clauses}, r.updatedAt = toString(datetime())
        RETURN r
        """
        with neo4j_client.get_session() as session:
            result = session.run(query, profileId=profile_id, id=record_id, **update_data)
            r = result.single()
            if r and {"title", "summary", "content"} & update_data.keys():
                session.run("MATCH (:KnowledgeRecord {id: $id})-[:HAS_QUESTION]->(q:Question) DETACH DELETE q", id=record_id)
            return dict(r["r"]) if r else None

    def delete_record(self, profile_id: str, record_id: str):
        query = """
        MATCH (:Profile {id: $profileId})-[:OWNS]->(:Planet)-[:HAS_MOON]->(:Moon)-[:HAS_RECORD]->(r:KnowledgeRecord {id: $id})
        OPTIONAL MATCH (r)-[:HAS_QUESTION]->(q:Question)
        DETACH DELETE q
        WITH DISTINCT r
        DETACH DELETE r
        RETURN count(r) AS deleted
        """
        with neo4j_client.get_session() as session:
            return session.run(query, profileId=profile_id, id=record_id).single()["deleted"] > 0

    def exam_date_of_record(self, record_id: str) -> str | None:
        query = "MATCH (p:Planet)-[:HAS_MOON]->(:Moon)-[:HAS_RECORD]->(:KnowledgeRecord {id: $id}) RETURN p.examDate AS examDate"
        with neo4j_client.get_session() as session:
            row = session.run(query, id=record_id).single()
            return row["examDate"] if row else None

    def create_encounter_log_and_update_srs(
        self, record_id: str, moon_id: str, question: str, user_answer: str, feedback: str, score: int
    ):
        record = self.get_record(record_id)
        if not record:
            return None

        # An early call that goes well keeps the current schedule (see schedule_after_review).
        schedule = {**{k: record.get(k) for k in ("reviewStage", "interval", "easeFactor", "nextReviewDate")},
                    **schedule_after_review(record, score, exam_date=self.exam_date_of_record(record_id))}
        review_stage, interval, ease_factor = schedule["reviewStage"], schedule["interval"], schedule["easeFactor"]
        reviewed_at = datetime.fromisoformat(schedule["reviewedAt"])
        log_id = str(uuid.uuid4())
        log_data = {
            "id": log_id, "moonId": moon_id, "question": question, "userAnswer": user_answer,
            "aiFeedback": feedback, "masteryScore": score, "date": reviewed_at.isoformat(),
            "reviewStage": review_stage, "interval": interval, "easeFactor": ease_factor,
            "nextReviewDate": schedule["nextReviewDate"],
            "understandingLevel": blend_understanding(record.get("understandingLevel"), score),
        }
        query = """
        MATCH (m:Moon {id: $moonId})-[:HAS_RECORD]->(r:KnowledgeRecord {id: $recordId})
        SET r.reviewStage = $reviewStage, r.interval = $interval, r.easeFactor = $easeFactor,
            r.nextReviewDate = $nextReviewDate, r.understandingLevel = $understandingLevel, r.updatedAt = $date
        CREATE (log:EncounterLog {
            id: $id, moonId: $moonId, recordId: $recordId, question: $question, userAnswer: $userAnswer,
            aiFeedback: $aiFeedback, masteryScore: $masteryScore, date: $date
        })
        CREATE (m)-[:HAS_ENCOUNTER_LOG]->(log)
        RETURN log
        """
        with neo4j_client.get_session() as session:
            result = session.run(query, recordId=record_id, **log_data).single()
            return dict(result["log"]) if result else None

    def get_encounter_logs(self, profile_id: str, moon_id: str, limit: int = 30):
        """Past alien calls on a moon, newest first. Calls made before logs kept their record have no recordId."""
        query = """
        MATCH (:Profile {id: $profileId})-[:OWNS]->(:Planet)-[:HAS_MOON]->(m:Moon {id: $moonId})-[:HAS_ENCOUNTER_LOG]->(log:EncounterLog)
        RETURN log ORDER BY log.date DESC LIMIT $limit
        """
        with neo4j_client.get_session() as session:
            return [dict(row["log"]) for row in session.run(query, profileId=profile_id, moonId=moon_id, limit=limit)]

neo4j_service = Neo4jService()
