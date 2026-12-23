import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import MagicMock, patch

from app.services import backup_service
from app.services.backup_service import BackupError

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16
DATA = {
    "format": "pkps-backup", "version": 1,
    "Profile": [{"id": "p1", "name": "나", "createdAt": "2026-12-01"}],
    "Planet": [{"id": "pl1", "name": "물리", "_parent": "p1"}],
    "Moon": [{"id": "m1", "name": "역학", "_parent": "pl1"}],
    "KnowledgeRecord": [{"id": "r1", "moonId": "m1", "title": "뉴턴", "tags": ["a", "b"], "_parent": "m1"}],
    "EncounterLog": [{"id": "e1", "moonId": "m1", "_parent": "m1"}],
    "StudyDay": [{"date": "2026-12-08", "items": 3, "_parent": "p1"}],
}


def zipped(data, extra: dict[str, bytes] | None = None) -> io.BytesIO:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr(backup_service.JSON_NAME, json.dumps(data, ensure_ascii=False))
        for name, content in (extra or {}).items():
            archive.writestr(name, content)
    buffer.seek(0)
    return buffer


class BackupFileTests(unittest.TestCase):
    def test_zip_holds_data_and_images(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(backup_service.settings, "ASSETS_DIR", folder):
            (Path(folder) / "abc.png").write_bytes(PNG)
            (Path(folder) / "notes.txt").write_text("x")
            content = backup_service.build_zip(DATA)
            data, assets = backup_service.read_zip(io.BytesIO(content))
        self.assertEqual(data["KnowledgeRecord"][0]["tags"], ["a", "b"])
        self.assertEqual(list(assets), ["abc.png"])

    def test_paths_outside_the_assets_folder_are_ignored(self):
        _, assets = backup_service.read_zip(zipped(DATA, {"assets/../evil.png": PNG, "assets/sub/x.png": PNG, "assets/ok.png": PNG}))
        self.assertEqual(list(assets), ["ok.png"])

    def test_other_files_are_refused(self):
        for bad in (io.BytesIO(b"not a zip"), zipped({"format": "other"}), zipped({**DATA, "Planet": [{"id": {"nested": 1}}]})):
            with self.assertRaises(BackupError):
                backup_service.read_zip(bad)

    def test_newer_backup_versions_are_refused(self):
        with self.assertRaises(BackupError):
            backup_service.read_zip(zipped({**DATA, "version": 99}))

    def test_a_backup_with_a_meaningless_version_is_refused(self):
        for version in ("x", None, 1.5, True):
            with self.subTest(version=version), self.assertRaises(BackupError):
                backup_service.read_zip(zipped({**DATA, "version": version}))

    def test_a_backup_claiming_a_huge_library_is_refused_before_unpacking(self):
        with patch.object(backup_service.settings, "MAX_BACKUP_BYTES", 10):
            with self.assertRaises(BackupError):
                backup_service.read_zip(zipped(DATA))

    def test_old_backups_are_pruned_per_kind_and_the_new_one_always_stays(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(backup_service.settings, "BACKUP_DIR", folder):
            for name in ("auto-20261201-000000", "auto-20261202-000000", "auto-20261203-000000", "manual-20261201-000000"):
                (Path(folder) / f"pkps-{name}.zip").write_bytes(b"x")
            with patch.object(backup_service.settings, "BACKUP_KEEP", 2):
                backup_service._prune("auto")
            left = sorted(p.name for p in Path(folder).iterdir())
            self.assertEqual(left, ["pkps-auto-20261202-000000.zip", "pkps-auto-20261203-000000.zip", "pkps-manual-20261201-000000.zip"])
            with patch.object(backup_service.settings, "BACKUP_KEEP", 0):
                backup_service._prune("manual")
            self.assertTrue((Path(folder) / "pkps-manual-20261201-000000.zip").exists())

    def test_an_empty_library_is_not_backed_up_automatically(self):
        # A lost or new database must not fill the kept set with empty backups.
        with tempfile.TemporaryDirectory() as folder, patch.object(backup_service.settings, "BACKUP_DIR", folder), \
             patch.object(backup_service, "export_data", return_value={**DATA, "Profile": []}):
            with self.assertRaises(backup_service.EmptyLibrary):
                backup_service.write_backup()
            self.assertEqual(list(Path(folder).iterdir()), [])
            # Asked for by hand (or before a restore), it is still written.
            self.assertTrue(backup_service.write_backup("manual").exists())

    def test_a_backup_leaves_no_partial_file(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(backup_service.settings, "BACKUP_DIR", folder), \
             patch.object(backup_service.settings, "ASSETS_DIR", folder), patch.object(backup_service, "export_data", return_value=DATA):
            path = backup_service.write_backup()
            self.assertEqual([p.name for p in Path(folder).iterdir()], [path.name])
            self.assertEqual(backup_service.read_zip(path)[0]["Profile"], DATA["Profile"])

    def test_counts(self):
        self.assertEqual(backup_service.counts(DATA), {"profiles": 1, "planets": 1, "moons": 1, "records": 1, "terms": 0})


class RestoreTests(unittest.TestCase):
    def test_restore_replaces_profiles_and_links_children_to_parents(self):
        tx = MagicMock()
        session = MagicMock()
        session.begin_transaction.return_value.__enter__.return_value = tx
        with tempfile.TemporaryDirectory() as folder, patch.object(backup_service.settings, "ASSETS_DIR", folder), \
             patch.object(backup_service.neo4j_client, "get_session") as get_session:
            get_session.return_value.__enter__.return_value = session
            (Path(folder) / "old.png").write_bytes(b"keep")
            backup_service.restore(DATA, {"new.png": PNG, "old.png": PNG})
            self.assertEqual((Path(folder) / "old.png").read_bytes(), b"keep")
            self.assertEqual((Path(folder) / "new.png").read_bytes(), PNG)
        calls = [(c.args[0], c.kwargs) for c in tx.run.call_args_list]
        self.assertIn("DETACH DELETE", calls[0][0])
        self.assertEqual(calls[0][1]["ids"], ["p1"])
        log = next(kw for q, kw in calls if ":HAS_ENCOUNTER_LOG]" in q)
        # The parent id stays out of the node, but the log's own moonId is kept.
        self.assertEqual(log["rows"], [{"parentId": "m1", "props": {"id": "e1", "moonId": "m1"}}])
        tx.commit.assert_called_once()


if __name__ == "__main__":
    unittest.main()
