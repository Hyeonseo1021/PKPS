import logging
import threading

from neo4j import GraphDatabase
from app.core.config import settings


# Neo4j reports a property that no node has yet (examDate before any exam is set, missCount
# before anything was missed) as a WARNING on every query. That is expected here, and it
# buried real errors in backend.log.
logging.getLogger("neo4j.notifications").setLevel(logging.ERROR)


class DatabaseUnavailable(Exception):
    """Neo4j could not be reached (usually Docker Desktop is not running)."""

class Neo4jClient:
    def __init__(self):
        self.uri = settings.NEO4J_URI
        self.user = settings.NEO4J_USER
        self.password = settings.NEO4J_PASSWORD
        self.driver = None
        # The app's first screen fires several requests at once; without this they all
        # connected and created the schema in parallel, which Neo4j aborts as a deadlock.
        self._connect_lock = threading.Lock()

    def connect(self):
        driver = GraphDatabase.driver(self.uri, auth=(self.user, self.password))
        try:
            driver.verify_connectivity()
        except Exception as exc:
            driver.close()
            print(f"Failed to connect to Neo4j: {exc}")
            raise DatabaseUnavailable(
                "데이터베이스(Neo4j)에 연결할 수 없습니다. Docker Desktop이 켜져 있는지 확인한 뒤 다시 시도해 주세요."
            ) from exc
        self._ensure_schema(driver)
        self.driver = driver  # published only once the schema is in place
        print("Connected to Neo4j successfully!")

    @staticmethod
    def _ensure_schema(driver):
        """Create the lookup constraints and indexes used by the API exactly once."""
        statements = (
            "CREATE CONSTRAINT planet_id_unique IF NOT EXISTS FOR (p:Planet) REQUIRE p.id IS UNIQUE",
            "CREATE CONSTRAINT profile_id_unique IF NOT EXISTS FOR (p:Profile) REQUIRE p.id IS UNIQUE",
            "CREATE CONSTRAINT moon_id_unique IF NOT EXISTS FOR (m:Moon) REQUIRE m.id IS UNIQUE",
            "CREATE CONSTRAINT record_id_unique IF NOT EXISTS FOR (r:KnowledgeRecord) REQUIRE r.id IS UNIQUE",
            "CREATE CONSTRAINT encounter_log_id_unique IF NOT EXISTS FOR (e:EncounterLog) REQUIRE e.id IS UNIQUE",
            "CREATE CONSTRAINT term_id_unique IF NOT EXISTS FOR (t:Term) REQUIRE t.id IS UNIQUE",
            "CREATE CONSTRAINT question_id_unique IF NOT EXISTS FOR (q:Question) REQUIRE q.id IS UNIQUE",
            "CREATE CONSTRAINT concept_id_unique IF NOT EXISTS FOR (c:Concept) REQUIRE c.id IS UNIQUE",
            "CREATE CONSTRAINT capsule_id_unique IF NOT EXISTS FOR (c:Capsule) REQUIRE c.id IS UNIQUE",
            "CREATE INDEX record_moon_id IF NOT EXISTS FOR (r:KnowledgeRecord) ON (r.moonId)",
            "CREATE INDEX encounter_log_moon_id IF NOT EXISTS FOR (e:EncounterLog) ON (e.moonId)",
            "CREATE CONSTRAINT record_embedding_unique IF NOT EXISTS FOR (e:RecordEmbedding) REQUIRE e.recordId IS UNIQUE",
            # The CJK analyzer splits Korean/Japanese/Chinese into bigrams, so part of a word still matches.
            "CREATE FULLTEXT INDEX record_text IF NOT EXISTS FOR (r:KnowledgeRecord) ON EACH [r.title, r.summary, r.content]"
            " OPTIONS {indexConfig: {`fulltext.analyzer`: 'cjk'}}",
            "CREATE FULLTEXT INDEX term_text IF NOT EXISTS FOR (t:Term) ON EACH [t.term, t.definition, t.example]"
            " OPTIONS {indexConfig: {`fulltext.analyzer`: 'cjk'}}",
        )
        with driver.session() as session:
            for statement in statements:
                session.run(statement).consume()
            # Docking was removed (12/24): drop the steps it kept on notes. Cheap once nothing is left.
            session.run("MATCH (r:KnowledgeRecord) WHERE r.dockingSteps IS NOT NULL OR r.dockingKey IS NOT NULL "
                        "OR r.dockingProcess IS NOT NULL REMOVE r.dockingSteps, r.dockingKey, r.dockingProcess").consume()

    def close(self):
        if self.driver:
            self.driver.close()

    def get_session(self):
        # Connect lazily and retry on every request until Neo4j is up; the driver
        # itself reconnects if Neo4j restarts later.
        if not self.driver:
            with self._connect_lock:
                if not self.driver:
                    self.connect()
        return self.driver.session()

# Singleton instance
neo4j_client = Neo4jClient()
