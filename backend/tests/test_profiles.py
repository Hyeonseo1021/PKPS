import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app.api import profiles
from app.models.schemas import ProfileCreate


class ProfileSettingsTests(unittest.TestCase):
    def test_reset_reports_what_was_deleted(self):
        counts = {'planets': 2, 'moons': 5, 'records': 9}
        with patch.object(profiles.neo4j_service, 'reset_universe', return_value=counts) as reset:
            self.assertEqual(profiles.reset_universe('p1'), {'deleted': counts})
        reset.assert_called_once_with('p1')

    def test_reset_of_unknown_profile_is_404(self):
        with patch.object(profiles.neo4j_service, 'reset_universe', return_value=None):
            with self.assertRaises(HTTPException) as raised:
                profiles.reset_universe('missing')
        self.assertEqual(raised.exception.status_code, 404)

    def test_rename_trims_and_saves_the_name(self):
        payload = ProfileCreate(name='  새 태양  ')
        with patch.object(profiles.neo4j_service, 'rename_profile', return_value={'id': 'p1', 'name': '새 태양', 'createdAt': 'x'}) as rename:
            profiles.rename_profile('p1', payload)
        rename.assert_called_once_with('p1', '새 태양')


if __name__ == '__main__':
    unittest.main()
