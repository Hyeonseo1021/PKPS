import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from app.services import asset_cleanup

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16


def fake_session(contents):
    session = MagicMock()
    session.run.return_value = [{"content": c} for c in contents]
    client = MagicMock()
    client.get_session.return_value.__enter__.return_value = session
    return client


class AssetCleanupTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        patcher = patch.object(asset_cleanup.settings, "ASSETS_DIR", self.folder.name)
        patcher.start()
        self.addCleanup(patcher.stop)

    def make(self, name, age_hours=48):
        path = Path(self.folder.name) / name
        path.write_bytes(PNG)
        old = time.time() - age_hours * 3600
        os.utime(path, (old, old))
        return path

    def test_names_from_stored_paths_and_full_addresses(self):
        html = '<img src="/assets/a1.png"><img src="http://127.0.0.1:8001/assets/b-2.jpg"><img src="/assets/../x.png">'
        self.assertEqual(asset_cleanup.asset_names(html), {"a1.png", "b-2.jpg"})
        self.assertEqual(asset_cleanup.asset_names(None), set())

    def test_sweep_keeps_used_new_and_other_files(self):
        used, unused, fresh = self.make("used.png"), self.make("unused.png"), self.make("fresh.png", age_hours=1)
        other = Path(self.folder.name) / "notes.txt"
        other.write_text("x")
        with patch.object(asset_cleanup, "neo4j_client", fake_session(['<img src="/assets/used.png">'])):
            removed = asset_cleanup.remove_unused_assets()
        self.assertEqual(removed, ["unused.png"])
        self.assertTrue(used.exists() and fresh.exists() and other.exists())
        self.assertFalse(unused.exists())

    def test_deleted_record_images_go_now_unless_shared(self):
        mine, shared, stranger = self.make("mine.png", 0), self.make("shared.png", 0), self.make("stranger.png")
        client = fake_session(['<img src="/assets/shared.png">'])
        with patch.object(asset_cleanup, "neo4j_client", client):
            removed = asset_cleanup.remove_record_assets('<img src="/assets/mine.png"><img src="/assets/shared.png">')
        self.assertEqual(removed, ["mine.png"])
        self.assertFalse(mine.exists())
        self.assertTrue(shared.exists() and stranger.exists())

    def test_images_taken_out_of_a_note_go_when_saved(self):
        kept, dropped, shared = self.make("kept.png", 0), self.make("dropped.png", 0), self.make("shared.png", 0)
        client = fake_session(['<img src="/assets/kept.png">', '<img src="/assets/shared.png">'])
        with patch.object(asset_cleanup, "neo4j_client", client):
            removed = asset_cleanup.remove_dropped_assets(
                '<img src="/assets/kept.png"><img src="/assets/dropped.png"><img src="/assets/shared.png">',
                '<img class="img-s" src="/assets/kept.png">',
            )
        self.assertEqual(removed, ["dropped.png"])
        self.assertTrue(kept.exists() and shared.exists())
        self.assertFalse(dropped.exists())

    def test_edit_without_dropped_images_does_not_touch_the_database(self):
        client = MagicMock()
        with patch.object(asset_cleanup, "neo4j_client", client):
            self.assertEqual(asset_cleanup.remove_dropped_assets('<img src="/assets/a.png">', '<p>글</p><img src="/assets/a.png">'), [])
        client.get_session.assert_not_called()

    def test_record_without_images_does_not_touch_the_database(self):
        client = fake_session([])
        with patch.object(asset_cleanup, "neo4j_client", client):
            self.assertEqual(asset_cleanup.remove_record_assets("<p>글만</p>"), [])
        client.get_session.assert_not_called()

    def test_database_failure_removes_nothing(self):
        self.make("a.png")
        client = MagicMock()
        client.get_session.side_effect = RuntimeError("down")
        with patch.object(asset_cleanup, "neo4j_client", client):
            with self.assertRaises(RuntimeError):
                asset_cleanup.remove_unused_assets()
            self.assertEqual(asset_cleanup.remove_record_assets('<img src="/assets/a.png">'), [])
        self.assertTrue((Path(self.folder.name) / "a.png").exists())


if __name__ == "__main__":
    unittest.main()
