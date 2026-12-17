import unittest
from unittest.mock import MagicMock, patch

from pydantic import ValidationError

from app.api import planets
from app.models.schemas import Planet, PlanetCreate, PlanetUpdate
from app.services import neo4j_service as ns

BASE = dict(name="물리", difficulty=2, orbitRadius=5, orbitSpeed=0.03, initialAngle=1, color="#7fb2ff")


class PlanetKindTests(unittest.TestCase):
    def test_kinds_are_checked(self):
        self.assertEqual(PlanetCreate(**BASE, surfaceKind="lava").surfaceKind, "lava")
        self.assertIsNone(PlanetCreate(**BASE).surfaceKind)
        with self.assertRaises(ValidationError):
            PlanetCreate(**BASE, surfaceKind="auto")
        self.assertEqual(PlanetUpdate(name="x", difficulty=1, surfaceKind="auto").surfaceKind, "auto")
        with self.assertRaises(ValidationError):
            PlanetUpdate(name="x", difficulty=1, surfaceKind="moon")
        self.assertEqual(Planet(**BASE, id="p", surfaceKind="ice").surfaceKind, "ice")

    def test_update_passes_the_kind_and_keeps_it_when_left_out(self):
        with patch.object(planets.neo4j_service, "update_planet", return_value={**BASE, "id": "p", "moons": []}) as update:
            planets.update_planet("p", PlanetUpdate(name="x", difficulty=1, surfaceKind="ocean"), x_profile_id="pr")
            planets.update_planet("p", PlanetUpdate(name="x", difficulty=1), x_profile_id="pr")
        self.assertEqual(update.call_args_list[0].args[-1], "ocean")
        self.assertIsNone(update.call_args_list[1].args[-1])

    def test_query_clears_on_auto(self):
        session = MagicMock()
        session.run.return_value.single.return_value = {"p": {**BASE, "id": "p"}, "moons": []}
        client = MagicMock()
        client.get_session.return_value.__enter__.return_value = session
        with patch.object(ns, "neo4j_client", client):
            ns.neo4j_service.update_planet("pr", "p", "x", 1, None, "auto")
        query, kwargs = session.run.call_args.args[0], session.run.call_args.kwargs
        self.assertIn("WHEN $surfaceKind = 'auto' THEN null", query)
        self.assertEqual(kwargs["surfaceKind"], "auto")


if __name__ == "__main__":
    unittest.main()
