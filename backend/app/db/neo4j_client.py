from neo4j import GraphDatabase
from app.core.config import settings

class Neo4jClient:
    def __init__(self):
        self.uri = settings.NEO4J_URI
        self.user = settings.NEO4J_USER
        self.password = settings.NEO4J_PASSWORD
        self.driver = None

    def connect(self):
        try:
            self.driver = GraphDatabase.driver(self.uri, auth=(self.user, self.password))
            self.driver.verify_connectivity()
            self._ensure_schema()
            print("Connected to Neo4j successfully!")
        except Exception as e:
            print(f"Failed to connect to Neo4j: {e}")

    def _ensure_schema(self):
        """Create the lookup constraints and indexes used by the API exactly once."""
        statements = (
            "CREATE CONSTRAINT planet_id_unique IF NOT EXISTS FOR (p:Planet) REQUIRE p.id IS UNIQUE",
            "CREATE CONSTRAINT profile_id_unique IF NOT EXISTS FOR (p:Profile) REQUIRE p.id IS UNIQUE",
            "CREATE CONSTRAINT moon_id_unique IF NOT EXISTS FOR (m:Moon) REQUIRE m.id IS UNIQUE",
            "CREATE CONSTRAINT record_id_unique IF NOT EXISTS FOR (r:KnowledgeRecord) REQUIRE r.id IS UNIQUE",
            "CREATE CONSTRAINT encounter_log_id_unique IF NOT EXISTS FOR (e:EncounterLog) REQUIRE e.id IS UNIQUE",
            "CREATE INDEX record_moon_id IF NOT EXISTS FOR (r:KnowledgeRecord) ON (r.moonId)",
            "CREATE INDEX encounter_log_moon_id IF NOT EXISTS FOR (e:EncounterLog) ON (e.moonId)",
        )
        with self.driver.session() as session:
            for statement in statements:
                session.run(statement).consume()

    def close(self):
        if self.driver:
            self.driver.close()

    def get_session(self):
        if not self.driver:
            self.connect()
        return self.driver.session()

# Singleton instance
neo4j_client = Neo4jClient()
