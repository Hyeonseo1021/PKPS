import asyncio
import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException, UploadFile

from app.api import assets

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32


class AssetTests(unittest.TestCase):
    def test_type_comes_from_content_not_filename(self):
        self.assertEqual(assets.detect_extension(PNG), "png")
        self.assertEqual(assets.detect_extension(b"RIFF\x00\x00\x00\x00WEBPVP8 "), "webp")
        self.assertIsNone(assets.detect_extension(b"<svg onload=alert(1)>"))

    def test_upload_saves_file_and_returns_its_address(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(assets.settings, "ASSETS_DIR", folder):
            result = asyncio.run(assets.upload_image(UploadFile(io.BytesIO(PNG), filename="evil.svg")))
            name = result["url"].rsplit("/", 1)[1]
            self.assertTrue(name.endswith(".png"))
            self.assertEqual((Path(folder) / name).read_bytes(), PNG)

    def test_non_images_and_oversized_files_are_refused(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(assets.settings, "ASSETS_DIR", folder):
            with self.assertRaises(HTTPException) as raised:
                asyncio.run(assets.upload_image(UploadFile(io.BytesIO(b"hello"), filename="a.png")))
            self.assertEqual(raised.exception.status_code, 400)
            with patch.object(assets.settings, "MAX_IMAGE_BYTES", 10):
                with self.assertRaises(HTTPException) as raised:
                    asyncio.run(assets.upload_image(UploadFile(io.BytesIO(PNG), filename="a.png")))
            self.assertEqual(raised.exception.status_code, 413)

    def test_app_page_may_read_a_saved_image(self):
        """The drawing pad fetches a saved sketch to draw on it again: the image must carry CORS headers."""
        import httpx
        from app.main import app

        saved = next((p for p in assets.assets_dir().iterdir() if p.is_file() and not p.name.startswith(".")), None)
        if saved is None:
            self.skipTest("no saved image to read")
        origin = assets.settings.cors_origins[-1]

        async def fetch():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                return await client.get(f"/assets/{saved.name}", headers={"Origin": origin})

        response = asyncio.run(fetch())
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers.get("access-control-allow-origin"), origin)


if __name__ == "__main__":
    unittest.main()
