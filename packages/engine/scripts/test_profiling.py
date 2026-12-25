"""Run: python -m unittest discover packages/engine/scripts   (needs numpy; not ffmpeg)"""
import unittest

import numpy as np

from profiling import SR, likely_bpm, measure, settle_tempo, tempo_agrees

rng = np.random.default_rng(1)
SECONDS = 12


def silence():
    return np.zeros(SR * SECONDS)


def tone(hz, amp=0.3):
    t = np.arange(SR * SECONDS) / SR
    return amp * np.sin(2 * np.pi * hz * t)


def clicks(bpm, per_beat=1, amp=0.6):
    """Short decaying noise bursts, per_beat of them each beat."""
    out = silence()
    burst = rng.standard_normal(int(0.03 * SR)) * np.exp(-np.linspace(0, 8, int(0.03 * SR))) * amp
    step = 60 / bpm / per_beat
    for t in np.arange(0, SECONDS - 0.05, step):
        i = int(t * SR)
        out[i:i + len(burst)] += burst
    return out


def song(vocals=None, drums=None, bass=None, other=None):
    return measure({"vocals": silence() if vocals is None else vocals, "drums": silence() if drums is None else drums,
                    "bass": silence() if bass is None else bass, "other": tone(330, 0.2) if other is None else other})


class ProfileTest(unittest.TestCase):
    def test_tempo(self):
        for bpm in (80, 100, 128, 150):
            measured = song(drums=clicks(bpm))["tempo"]
            self.assertTrue(tempo_agrees(measured, bpm, 0.03), f"{bpm}: {measured}")
        self.assertIsNone(song()["tempo"])

    def test_drum_hits(self):
        self.assertAlmostEqual(song(drums=clicks(120, 2))["drums"], 4, delta=0.3)
        self.assertAlmostEqual(song(drums=clicks(90))["drums"], 1.5, delta=0.2)
        self.assertEqual(song()["drums"], 0)

    def test_loudness(self):
        self.assertAlmostEqual(song(other=tone(330, 0.5))["loudness"], -9.0, delta=0.2)
        self.assertLess(song(other=tone(330, 0.05))["loudness"], -25)

    def test_brightness(self):
        self.assertAlmostEqual(song(other=tone(3000))["brightness"], 3000, delta=60)
        self.assertGreater(song(other=tone(3000))["brightness"], 4 * song(other=tone(300))["brightness"])

    def test_vocals(self):
        half = tone(440)
        half[len(half) // 2:] = 0
        self.assertAlmostEqual(song(vocals=half)["vocals"], 0.5, delta=0.03)
        self.assertEqual(song()["vocals"], 0)
        self.assertEqual(song(vocals=tone(440))["vocals"], 1)
        self.assertLess(song(vocals=tone(440, 0.001), other=tone(330, 0.5))["vocals"], 0.1)  # buried under the rest

    def test_profile_shape(self):
        p = song(vocals=tone(440), drums=clicks(100), bass=tone(55))
        self.assertEqual(set(p), {"version", "tempo", "loudness", "brightness", "vocals", "drums"})
        self.assertEqual(p["version"], 1)

    def test_tempo_agrees(self):
        self.assertTrue(tempo_agrees(118, 116))
        self.assertTrue(tempo_agrees(58, 116))
        self.assertTrue(tempo_agrees(None, 116))
        self.assertFalse(tempo_agrees(90, 116))

    def test_settle_tempo(self):
        self.assertEqual(settle_tempo(64.2, 128), 128.4)
        self.assertEqual(settle_tempo(232, 116), 116)
        self.assertEqual(settle_tempo(117, 116), 117)
        self.assertEqual(settle_tempo(90, 116), 90)
        self.assertIsNone(settle_tempo(None, 116))
        self.assertEqual(settle_tempo(64, None), 64)

    def test_likely_bpm(self):
        for measured, bpm in ((64.2, 128), (71.9, 72), (116.7, 117), (180, 90), (139.6, 140), (30, 120)):
            self.assertEqual(likely_bpm(measured), bpm)


if __name__ == "__main__":
    unittest.main()
