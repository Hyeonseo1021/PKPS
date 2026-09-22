import uuid
from datetime import datetime
from app.db.neo4j_client import neo4j_client
from app.models.schemas import PlanetCreate, MoonCreate, KnowledgeRecordCreate

class Neo4jService:
    def __init__(self):
        pass

    # --- PLANETS ---
    def get_all_planets(self):
        query = """
        MATCH (p:Planet)
        OPTIONAL MATCH (p)-[:HAS_MOON]->(m:Moon)
        RETURN p, collect(m) as moons
        """
        with neo4j_client.get_session() as session:
            result = session.run(query)
            planets = []
            for record in result:
                p_data = dict(record["p"])
                moons_data = [dict(m) for m in record["moons"]] if record["moons"] else []
                p_data["moons"] = moons_data
                planets.append(p_data)
            return planets

    def create_planet(self, planet: PlanetCreate):
        planet_id = str(uuid.uuid4())
        query = """
        CREATE (p:Planet {
            id: $id, 
            name: $name, 
            difficulty: $difficulty,
            orbitRadius: $orbitRadius,
            orbitSpeed: $orbitSpeed,
            initialAngle: $initialAngle,
            color: $color
        })
        RETURN p
        """
        with neo4j_client.get_session() as session:
            result = session.run(query, id=planet_id, **planet.model_dump())
            record = result.single()
            if record:
                p_data = dict(record["p"])
                p_data["moons"] = []
                return p_data
            return None

    def delete_planet(self, planet_id: str):
        query = """
        MATCH (p:Planet {id: $id})
        OPTIONAL MATCH (p)-[:HAS_MOON]->(m:Moon)
        OPTIONAL MATCH (m)-[:HAS_RECORD]->(r:KnowledgeRecord)
        DETACH DELETE p, m, r
        """
        with neo4j_client.get_session() as session:
            session.run(query, id=planet_id)
        return {"status": "success"}

    # --- MOONS ---
    def create_moon(self, planet_id: str, moon: MoonCreate):
        moon_id = str(uuid.uuid4())
        query = """
        MATCH (p:Planet {id: $planet_id})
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
            result = session.run(query, planet_id=planet_id, id=moon_id, **moon.model_dump())
            record = result.single()
            return dict(record["m"]) if record else None

    # --- KNOWLEDGE RECORDS ---
    def get_all_records(self):
        query = "MATCH (r:KnowledgeRecord) RETURN r"
        with neo4j_client.get_session() as session:
            result = session.run(query)
            return [dict(record["r"]) for record in result]

    def create_record(self, record: KnowledgeRecordCreate):
        record_id = str(uuid.uuid4())
        created_at = datetime.utcnow().isoformat() + "Z"
        query = """
        MATCH (m:Moon {id: $moonId})
        CREATE (r:KnowledgeRecord {
            id: $id,
            moonId: $moonId,
            title: $title,
            summary: $summary,
            content: $content,
            tags: $tags,
            understandingLevel: $understandingLevel,
            reviewStage: $reviewStage,
            createdAt: $createdAt,
            updatedAt: $createdAt
        })
        CREATE (m)-[:HAS_RECORD]->(r)
        RETURN r
        """
        with neo4j_client.get_session() as session:
            result = session.run(
                query, 
                id=record_id, 
                createdAt=created_at, 
                **record.model_dump()
            )
            res = result.single()
            return dict(res["r"]) if res else None

neo4j_service = Neo4jService()
