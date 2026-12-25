"""Run: python -m unittest discover packages/engine/scripts   (no network needed)"""
import importlib.util
import json
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("fetch_songs", HERE / "fetch-songs.py")
fetch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fetch)

SONG = {"id": "romance", "title": "Romance", "licence": "CC-BY-SA-3.0", "sourceUrl": "https://www.jamendo.com/track/1121459"}


def track(ccurl="http://creativecommons.org/licenses/by-sa/3.0/", allowed=True, url="https://example.org/a.mp3"):
    return {"id": "1121459", "license_ccurl": ccurl, "audiodownload_allowed": allowed, "audiodownload": url}


class FetchSongsTest(unittest.TestCase):
    def test_reads_licences(self):
        self.assertEqual(fetch.licence_from_url("http://creativecommons.org/licenses/by-sa/3.0/"), "CC-BY-SA-3.0")
        self.assertEqual(fetch.licence_from_url("https://creativecommons.org/licenses/by/2.5/"), "CC-BY-2.5")
        self.assertEqual(fetch.licence_from_url("https://creativecommons.org/licenses/by-nc-nd/3.0/"), "CC-BY-NC-ND-3.0")
        self.assertIsNone(fetch.licence_from_url("https://example.org/all-rights-reserved"))
        self.assertIsNone(fetch.licence_from_url(None))

    def test_reads_track_ids(self):
        self.assertEqual(fetch.track_id("https://www.jamendo.com/track/1121459"), "1121459")
        self.assertIsNone(fetch.track_id("https://example.org/track/1"))

    def test_allows_a_matching_licence(self):
        self.assertIsNone(fetch.problem(SONG, track()))

    def test_refuses_changed_or_closed_licences(self):
        for ccurl, word in [("http://creativecommons.org/licenses/by-nd/3.0/", "changes"),
                            ("http://creativecommons.org/licenses/by-nc-sa/3.0/", "commercial"),
                            ("http://creativecommons.org/licenses/by/3.0/", "not CC-BY-SA-3.0"),
                            ("", "no Creative Commons")]:
            self.assertIn(word, fetch.problem(SONG, track(ccurl)))

    def test_refuses_missing_or_undownloadable_tracks(self):
        self.assertIn("not on Jamendo", fetch.problem(SONG, None))
        self.assertIn("downloading", fetch.problem(SONG, track(allowed=False)))
        self.assertIn("downloading", fetch.problem(SONG, track(url="")))

    def test_spots_mp3_files(self):
        self.assertTrue(fetch.looks_like_mp3(b"ID3\x04"))
        self.assertTrue(fetch.looks_like_mp3(b"\xff\xfb\x90\x00"))
        self.assertFalse(fetch.looks_like_mp3(b"<htm"))

    def test_every_listed_song_allows_remixing(self):
        songs = json.loads((HERE / "real-songs.json").read_text(encoding="utf-8"))
        for s in songs:
            parts = s["licence"].split("-")
            self.assertNotIn("ND", parts, s["id"])
            self.assertNotIn("NC", parts, s["id"])
            self.assertIsNotNone(fetch.track_id(s["sourceUrl"]), s["id"])


if __name__ == "__main__":
    unittest.main()
