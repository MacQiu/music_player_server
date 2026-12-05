"""Offline tests for URL audio import (/import/preview, /import/url, /songs/<id>/audio/url).

Run from the repo root:
    python tests/test_url_import.py
"""

from __future__ import annotations

import os
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

TMP = tempfile.mkdtemp(prefix="spectrum-yt-test-")
import db  # noqa: E402

db.DB_DIR = os.path.join(TMP, "data")
db.DB_PATH = os.path.join(db.DB_DIR, "music.db")
db.COVERS_DIR = os.path.join(TMP, "storage", "covers")
db.LYRICS_DIR = os.path.join(TMP, "storage", "lyrics")
os.makedirs(db.DB_DIR, exist_ok=True)

import app as appmod  # noqa: E402
import yt_import  # noqa: E402

appmod.BASE_DIR = TMP
appmod.SONGS_DIR = os.path.join(TMP, "storage", "songs")
appmod.LYRICS_DIR = os.path.join(TMP, "storage", "lyrics")
appmod.COVERS_DIR = os.path.join(TMP, "storage", "covers")
appmod.ARTISTS_DIR = os.path.join(TMP, "storage", "artists")

MINIMAL_MP3 = b"\xff\xe3\x18\xc4" + b"\x00" * 413
MINIMAL_PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32


def _fake_download(url: str, staging_parent: str, preferred_codec: str = "mp3", quality: str = "320"):
    yt_import.validate_url(url)
    tmp_dir = tempfile.mkdtemp(prefix="_yt_fake_", dir=staging_parent)
    out = os.path.join(tmp_dir, "audio.mp3")
    with open(out, "wb") as fh:
        fh.write(MINIMAL_MP3)
    return {
        "title": "Demo Track",
        "artist": "Demo Artist",
        "album": "Demo Album",
        "duration": 185.0,
        "thumbnail_url": "https://example.com/thumb.png",
        "webpage_url": url,
        "filepath": out,
        "ext": ".mp3",
        "tmp_dir": tmp_dir,
    }


class UrlImportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ["SPECTRUM_API_TOKEN"] = ""
        cls.client = appmod.create_app().test_client()

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(TMP, ignore_errors=True)

    def test_validate_url_rejects_bad_schemes(self):
        resp = self.client.post("/import/preview", json={"url": "file:///etc/passwd"})
        self.assertEqual(resp.status_code, 400)

        resp2 = self.client.post("/import/url", json={"url": ""})
        self.assertEqual(resp2.status_code, 400)

    @patch("yt_import.preview_url")
    def test_preview_url_returns_metadata(self, mock_preview):
        mock_preview.return_value = {
            "title": "Sample Song",
            "artist": "Sample Artist",
            "album": None,
            "duration": 210.0,
            "thumbnail_url": "https://example.com/cover.jpg",
            "webpage_url": "https://example.com/watch?v=123",
        }
        resp = self.client.post("/import/preview", json={"url": "https://example.com/watch?v=123"})
        self.assertEqual(resp.status_code, 200)
        body = resp.get_json()
        self.assertEqual(body["title"], "Sample Song")
        self.assertEqual(body["artist"], "Sample Artist")

    @patch("yt_import.download_thumbnail_bytes", return_value=(MINIMAL_PNG, ".png"))
    @patch("yt_import.download_audio_from_url", side_effect=_fake_download)
    def test_import_url_creates_song_and_cover(self, _mock_dl, _mock_thumb):
        resp = self.client.post(
            "/import/url",
            data={"url": "https://example.com/watch?v=abc", "title": "Custom Title"},
        )
        self.assertEqual(resp.status_code, 201, resp.get_json())
        body = resp.get_json()
        self.assertEqual(body["title"], "Custom Title")
        self.assertEqual(body["artist"], "Demo Artist")
        self.assertEqual(body["album"], "Demo Album")
        self.assertTrue(body["file_path"].endswith(".mp3"))
        self.assertIsNotNone(body["cover_url"])

        # Audio file is playable via /download/<id> and cover via /covers/<id>
        dl = self.client.get(f"/download/{body['id']}")
        self.assertEqual(dl.status_code, 200)
        self.assertEqual(dl.data, MINIMAL_MP3)
        dl.close()

        cov = self.client.get(body["cover_url"])
        self.assertEqual(cov.status_code, 200)
        self.assertEqual(cov.data, MINIMAL_PNG)
        cov.close()

    @patch("yt_import.download_audio_from_url", side_effect=_fake_download)
    def test_attach_audio_from_url_populates_blank_song(self, _mock_dl):
        created = self.client.post("/songs/blank", data={"title": "Placeholder Song", "artist": "Tester"})
        self.assertEqual(created.status_code, 201)
        song_id = created.get_json()["id"]

        attached = self.client.post(
            f"/songs/{song_id}/audio/url",
            json={"url": "https://example.com/watch?v=xyz"},
        )
        self.assertEqual(attached.status_code, 200, attached.get_json())
        body = attached.get_json()
        self.assertEqual(body["is_blank"], 0)
        self.assertTrue(body["file_path"].endswith(".mp3"))

        dl = self.client.get(f"/download/{song_id}")
        self.assertEqual(dl.status_code, 200)
        dl.close()


if __name__ == "__main__":
    unittest.main()
