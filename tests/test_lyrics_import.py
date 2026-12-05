"""Offline tests for LRCLIB lyric import and lyric set reordering.

Run from the repo root:
    python tests/test_lyrics_import.py
"""

from __future__ import annotations

import io
import json
import os
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

TMP = tempfile.mkdtemp(prefix="spectrum-lrc-test-")
import db  # noqa: E402

db.DB_DIR = os.path.join(TMP, "data")
db.DB_PATH = os.path.join(db.DB_DIR, "music.db")
db.COVERS_DIR = os.path.join(TMP, "storage", "covers")
db.LYRICS_DIR = os.path.join(TMP, "storage", "lyrics")
os.makedirs(db.DB_DIR, exist_ok=True)

import app as appmod  # noqa: E402

appmod.BASE_DIR = TMP
appmod.SONGS_DIR = os.path.join(TMP, "storage", "songs")
appmod.LYRICS_DIR = os.path.join(TMP, "storage", "lyrics")
appmod.COVERS_DIR = os.path.join(TMP, "storage", "covers")
appmod.ARTISTS_DIR = os.path.join(TMP, "storage", "artists")


class _FakeResponse:
    def __init__(self, payload: dict):
        self._buf = io.BytesIO(json.dumps(payload).encode("utf-8"))

    def read(self):
        return self._buf.read()

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class LyricsImportAndOrderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ["SPECTRUM_API_TOKEN"] = ""
        cls.client = appmod.create_app().test_client()

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(TMP, ignore_errors=True)

    def test_import_lrclib_rejects_invalid_url(self):
        resp = self.client.post("/lyrics/import-lrclib", json={"url": "https://example.com/nope"})
        self.assertEqual(resp.status_code, 400)

    @patch("urllib.request.urlopen")
    def test_import_lrclib_extracts_track_id_and_returns_synced_lyrics(self, mock_open):
        mock_open.return_value = _FakeResponse({
            "id": 23186228,
            "trackName": "Demo Song",
            "artistName": "Demo Artist",
            "albumName": "Demo Album",
            "duration": 180,
            "instrumental": False,
            "syncedLyrics": "[00:05.00]Line one\n[00:10.50]Line two",
            "plainLyrics": "Line one\nLine two",
        })
        resp = self.client.post(
            "/lyrics/import-lrclib",
            json={"url": "https://lrclib.net/tracks/23186228"},
        )
        self.assertEqual(resp.status_code, 200, resp.get_json())
        body = resp.get_json()
        self.assertTrue(body["has_synced"])
        self.assertEqual(body["lyrics"], "[00:05.00]Line one\n[00:10.50]Line two")
        req_arg = mock_open.call_args[0][0]
        self.assertEqual(req_arg.full_url, "https://lrclib.net/api/get/23186228")

    def test_auto_sync_from_romanized_and_reorder_original_first(self):
        created = self.client.post("/songs/blank", data={"title": "Test Track", "artist": "Tester"})
        self.assertEqual(created.status_code, 201)
        song_id = created.get_json()["id"]

        # 1. Create Romanized first with synced timestamps (as imported from LRCLIB)
        rom = self.client.post(
            f"/lyrics/{song_id}",
            json={"label": "Romanized", "lyrics": "[00:05.00]Rom line 1\n[00:10.50]Rom line 2"},
        )
        self.assertEqual(rom.status_code, 201)
        rom_id = rom.get_json()["id"]

        # 2. Create Original auto-synced from Romanized
        orig = self.client.post(
            f"/lyrics/{song_id}",
            json={
                "label": "Original",
                "lyrics": "Orig line 1\nOrig line 2",
                "auto_sync_from": rom_id,
            },
        )
        self.assertEqual(orig.status_code, 201)
        orig_id = orig.get_json()["id"]

        orig_text = self.client.get(f"/lyrics/{song_id}/{orig_id}").get_json()["lyrics"]
        self.assertIn("[00:05.00]Orig line 1", orig_text)
        self.assertIn("[00:10.50]Orig line 2", orig_text)

        # 3. Reorder Original to be first (position 0)
        reordered = self.client.put(f"/lyrics/{song_id}/order", json={"set_ids": [orig_id, rom_id]})
        self.assertEqual(reordered.status_code, 200)

        sets = self.client.get(f"/lyrics/{song_id}").get_json()["sets"]
        self.assertEqual([s["id"] for s in sets], [orig_id, rom_id])
        self.assertEqual([s["label"] for s in sets], ["Original", "Romanized"])


if __name__ == "__main__":
    unittest.main()
