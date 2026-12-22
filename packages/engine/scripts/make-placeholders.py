#!/usr/bin/env python3
"""Compose and synthesise the five BrewBeatz placeholder songs. Needs numpy, scipy and ffmpeg.

Everything is generated here from notes and waveforms; no recorded or downloaded sound is used.
  python3 make-placeholders.py [--songs-dir DIR] [--wav-dir DIR]

Melody notation, one string per bar: "degree/beats", r = rest. Degree 1 is the key note, 8 is an
octave above, 0 and below continue downwards. Chords are degrees too: "2" a plain triad, "2+" with
its seventh, "5M" with a raised third.
"""
import argparse
import tempfile
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

from songslib import DEFAULT_SONGS_DIR, STEMS, install_song

SR = 44100
MAJOR, MINOR = [0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10]

# Each section: chords (one per bar), melody (one string per bar), drums and energy 0..1.
SONGS = [
    dict(
        id="porchlight-hours", title="Porchlight Hours", bpm=72, moods=["romantic", "calm"],
        key=50, scale=MAJOR, swing=0.12, comp="keys", bass="long", kit="brush", lead_octave=1,
        sections=[
            dict(chords="1+ 6+ 2+ 5", energy=0.45, drums="light", melody=[
                "5/1.5 3/.5 2/1 3/1", "3/.5 5/.5 6/2 r/1", "6/1 5/.5 4/.5 2/1 4/1", "5/3 r/1"]),
            dict(chords="1+ 6+ 2+ 5", energy=0.7, drums="main", melody=[
                "5/1.5 3/.5 2/1 3/1", "3/.5 5/.5 8/2 r/1", "6/1 5/.5 4/.5 2/1 1/1", "2/3 r/1"]),
            dict(chords="4+ 5 3+ 6+", energy=0.9, drums="main", melody=[
                "6/1 8/1 6/1 5/1", "7/1.5 5/.5 5/1 r/1", "5/1 7/1 5/1 3/1", "6/3 r/1"]),
            dict(chords="2+ 5 1+ 1+", energy=0.55, drums="light", melody=[
                "4/1 6/1 5/.5 4/.5 2/1", "5/1.5 4/.5 3/.5 2/.5 r/1", "3/1 2/1 1/2", "1/4"]),
        ]),
    dict(
        id="paper-kites-at-noon", title="Paper Kites at Noon", bpm=116, moods=["happy", "energetic"],
        key=55, scale=MAJOR, swing=0.0, comp="strum", bass="bounce", kit="pop", lead_octave=0,
        sections=[
            dict(chords="1 5 6 4", energy=0.6, drums="light", melody=[
                "5/.5 5/.5 6/.5 5/.5 3/1 r/1", "2/.5 3/.5 5/1 2/1 r/1",
                "3/.5 3/.5 5/.5 6/.5 8/1 6/1", "6/1.5 5/.5 4/1 r/1"]),
            dict(chords="1 5 6 4", energy=0.8, drums="main", melody=[
                "5/.5 5/.5 6/.5 5/.5 3/1 r/1", "2/.5 3/.5 5/1 2/1 r/1",
                "3/.5 5/.5 6/.5 8/.5 10/1 8/1", "8/1.5 6/.5 8/1 r/1"]),
            dict(chords="4 1 2 5", energy=0.9, drums="main", melody=[
                "8/1 6/.5 8/.5 9/1 8/1", "5/1.5 6/.5 5/1 3/1", "4/.5 5/.5 6/1 4/1 2/1", "5/2 2/1 r/1"]),
            dict(chords="4 1 2 5", energy=1.0, drums="busy", melody=[
                "8/1 6/.5 8/.5 9/1 8/1", "10/1.5 9/.5 8/1 5/1", "6/.5 6/.5 8/1 6/1 4/1", "7/1 5/1 9/1 r/1"]),
            dict(chords="1 5 6 4", energy=1.0, drums="busy", melody=[
                "8/.5 8/.5 9/.5 8/.5 5/1 r/1", "7/.5 8/.5 9/1 5/1 r/1",
                "8/.5 8/.5 9/.5 10/.5 8/1 6/1", "6/1.5 5/.5 4/1 r/1"]),
            dict(chords="1 5 4 1", energy=0.75, drums="main", melody=[
                "5/.5 5/.5 6/.5 5/.5 3/1 r/1", "2/.5 3/.5 5/1 7/1 r/1", "6/.5 6/.5 5/.5 4/.5 6/1 4/1", "8/4"]),
        ]),
    dict(
        id="last-tram-home", title="Last Tram Home", bpm=78, moods=["sad", "calm"],
        key=57, scale=MINOR, swing=0.0, comp="arp", bass="long", kit="soft", lead_octave=0,
        sections=[
            dict(chords="1 6 3 7", energy=0.45, drums="light", melody=[
                "5/1.5 4/.5 3/1 1/1", "3/2 1/1 r/1", "5/1 5/.5 7/.5 5/1 3/1", "4/2 2/1 r/1"]),
            dict(chords="1 6 3 7", energy=0.65, drums="main", melody=[
                "5/1.5 4/.5 3/1 1/1", "3/1 4/1 6/1 r/1", "7/1 5/.5 3/.5 5/2", "4/1.5 3/.5 2/1 r/1"]),
            dict(chords="4 1 6 5M", energy=0.9, drums="main", melody=[
                "6/1 8/1 6/1 4/1", "5/2 3/1 r/1", "6/1 5/.5 3/.5 1/1 3/1", "2/3 r/1"]),
            dict(chords="6+ 7 1 1", energy=0.5, drums="light", melody=[
                "3/1 4/.5 3/.5 1/2", "2/1 4/1 2/1 r/1", "1/1.5 3/.5 1/2", "1/4"]),
        ]),
    dict(
        id="copper-circuits", title="Copper Circuits", bpm=128, moods=["energetic", "focused"],
        key=52, scale=MINOR, swing=0.0, comp="pulse", bass="drive", kit="electro", lead_octave=1,
        sections=[
            dict(chords="1 1 6 7", energy=0.6, drums="light", melody=[
                "1/.5 1/.5 3/.5 4/.5 5/1 r/1", "5/.5 7/.5 5/.5 4/.5 3/1 r/1",
                "3/.5 3/.5 4/.5 5/.5 6/1 5/1", "4/1.5 2/.5 2/1 r/1"]),
            dict(chords="1 3 6 7", energy=0.8, drums="main", melody=[
                "1/.5 1/.5 3/.5 4/.5 5/1 r/1", "5/.5 7/.5 8/.5 7/.5 5/1 r/1",
                "8/.5 8/.5 7/.5 5/.5 6/1 5/1", "7/1.5 5/.5 4/1 r/1"]),
            dict(chords="6 7 1 3", energy=0.7, drums="light", melody=[
                "8/2 7/1 5/1", "9/1.5 7/.5 7/1 r/1", "8/1 7/.5 5/.5 4/.5 3/.5 1/1", "5/3 r/1"]),
            dict(chords="6 7 1 3", energy=0.95, drums="busy", melody=[
                "10/1 9/.5 8/.5 8/1 6/1", "9/1 7/1 4/1 r/1", "5/.5 7/.5 8/1 10/1 8/1", "7/3 r/1"]),
            dict(chords="1 3 6 7", energy=1.0, drums="busy", melody=[
                "8/.5 8/.5 7/.5 8/.5 10/1 r/1", "5/.5 7/.5 8/.5 7/.5 5/1 r/1",
                "8/.5 8/.5 7/.5 5/.5 6/1 5/1", "7/1.5 5/.5 4/1 r/1"]),
            dict(chords="1 6 7 1", energy=0.75, drums="main", melody=[
                "1/.5 1/.5 3/.5 4/.5 5/1 r/1", "3/.5 3/.5 4/.5 5/.5 6/1 5/1", "4/1.5 2/.5 4/1 2/1", "1/4"]),
        ]),
    dict(
        id="quiet-margins", title="Quiet Margins", bpm=90, moods=["focused", "calm"],
        key=53, scale=MAJOR, swing=0.16, comp="lofi", bass="walk", kit="lofi", lead_octave=0,
        sections=[
            dict(chords="1+ 3+ 4+ 4+", energy=0.5, drums="light", melody=[
                "3/2 5/1 r/1", "7/2 5/1 r/1", "6/1.5 5/.5 3/1 r/1", "r/1 1/1 3/2"]),
            dict(chords="1+ 3+ 4+ 5", energy=0.65, drums="main", melody=[
                "3/2 5/1 r/1", "7/1.5 8/.5 7/1 r/1", "6/1 8/1 6/1 r/1", "5/1 4/1 2/1 r/1"]),
            dict(chords="6+ 3+ 4+ 5", energy=0.8, drums="main", melody=[
                "8/2 7/.5 5/.5 r/1", "7/1.5 5/.5 3/1 r/1", "6/1 5/1 3/1 1/1", "2/3 r/1"]),
            dict(chords="6+ 3+ 2+ 5", energy=0.85, drums="busy", melody=[
                "8/1 10/1 8/1 r/1", "7/1.5 5/.5 7/1 r/1", "6/1 4/1 5/.5 4/.5 2/1", "2/2 5/1 r/1"]),
            dict(chords="4+ 5 1+ 1+", energy=0.5, drums="light", melody=[
                "6/2 5/1 3/1", "2/2 5/1 r/1", "3/1 2/1 1/2", "1/4"]),
        ]),
]

# Drum patterns: 16 steps to the bar, digits are loudness, dots are silence.
PATTERNS = {
    "brush": dict(kick="7.........5.....", snare="....4.......5...", hat="3.2.4.2.3.2.4.2."),
    "pop": dict(kick="9.....6.8.......", snare="....8.......9...", hat="6.4.6.4.6.4.6.4."),
    "soft": dict(kick="7.......6.....3.", snare="........6.......", hat="3...3...3...3.2."),
    "electro": dict(kick="9...9...9...9...", snare="....8.......8...", hat="..7...7...7...7."),
    "lofi": dict(kick="8......5..6.....", snare="....7.......7...", hat="4.3.4.3.4.3.4.35"),
}


def hz(midi):
    return 440.0 * 2 ** ((midi - 69) / 12)


def pitch(song, degree):
    octave, step = divmod(degree - 1, 7)
    return song["key"] + 12 * octave + song["scale"][step]


def chord_notes(song, name):
    root = int(name.rstrip("+M"))
    notes = [pitch(song, root + k) for k in ((0, 2, 4, 6) if "+" in name else (0, 2, 4))]
    if "M" in name:
        notes[1] += 1
    return notes


def band(x, low=None, high=None, order=2):
    if low and high:
        sos = butter(order, [low, high], "bandpass", fs=SR, output="sos")
    else:
        sos = butter(order, low or high, "highpass" if low else "lowpass", fs=SR, output="sos")
    return sosfilt(sos, x, axis=0)


def envelope(n, attack, release, decay=None):
    """n samples: smooth rise, optional exponential decay (time constant, s), smooth fall at the end."""
    t = np.arange(n) / SR
    env = np.minimum(1, t / attack) * np.minimum(1, (n / SR - t) / release)
    env = np.sin(np.clip(env, 0, 1) * np.pi / 2) ** 2
    return env * np.exp(-t / decay) if decay else env


class Track:
    """One stereo stem of a song."""

    def __init__(self, length):
        self.audio = np.zeros((length, 2))

    def add(self, at, sound, gain=1.0, pan=0.0):
        start = max(0, int(round(at * SR)))
        n = min(len(sound), len(self.audio) - start)
        if n <= 0:
            return
        angle = (pan + 1) * np.pi / 4
        self.audio[start:start + n, 0] += sound[:n] * gain * np.cos(angle) * 1.414
        self.audio[start:start + n, 1] += sound[:n] * gain * np.sin(angle) * 1.414

    def echo(self, seconds, feedback, amount):
        """Ping-pong echo, darker at each repeat."""
        d = int(seconds * SR)
        tap = self.audio.copy()
        for _ in range(4):
            tap = band(np.vstack([np.zeros((d, 2)), tap[:-d]])[:, ::-1], high=3500, order=1) * feedback
            self.audio += tap * (amount / feedback)


# Formant frequency, bandwidth and level: what makes a tone sound like "ah", "oo" and so on.
VOWELS = {
    "ah": [(730, 110, 1.0), (1150, 130, 0.55), (2600, 200, 0.16), (3400, 260, 0.08)],
    "oh": [(480, 90, 1.0), (880, 110, 0.45), (2500, 200, 0.09), (3300, 260, 0.05)],
    "oo": [(340, 80, 1.0), (760, 110, 0.25), (2300, 200, 0.05), (3200, 260, 0.03)],
    "eh": [(540, 95, 1.0), (1750, 150, 0.40), (2500, 200, 0.20), (3400, 260, 0.09)],
}
VOWEL_ORDER = ["ah", "oh", "eh", "oo", "ah", "oo", "oh"]


def sing(notes, length, rng, energy_at):
    """Synthesised lead voice. notes = [(start, seconds, midi)]. One gliding pitch line whose
    harmonics are weighted by vowel formants, with late vibrato and a little breath."""
    hop = 64
    frames = length // hop + 2
    ft = np.arange(frames) * hop / SR
    midi, level, vibrato = np.zeros(frames), np.zeros(frames), np.zeros(frames)
    shape = np.zeros((frames, 12))
    midi[:] = notes[0][2]
    previous_end, glide_from = -9, notes[0][2]
    for i, (start, seconds, note) in enumerate(notes):
        a, b = np.searchsorted(ft, [start, start + seconds])
        t = ft[a:b] - start
        joined = start - previous_end < 0.03
        origin = glide_from if joined else note - 0.7  # scoop up into a new phrase
        midi[a:] = note
        midi[a:b] = note + (origin - note) * np.exp(-t / 0.035)
        next_joined = i + 1 < len(notes) and notes[i + 1][0] - (start + seconds) < 0.03
        rise = np.clip(t / (0.03 if joined else 0.07), 0, 1)
        fall = np.clip((seconds - t) / (0.04 if next_joined else 0.16), 0, 1)
        low = 0.55 if joined else 0
        end = 0.55 if next_joined else 0
        swell = 0.85 + 0.15 * np.sin(np.pi * np.clip(t / seconds, 0, 1))
        level[a:b] = np.minimum(low + (1 - low) * rise, end + (1 - end) * fall) * swell * energy_at(start)
        vibrato[a:b] = 0.28 * np.clip((t - 0.25) / 0.35, 0, 1)
        shape[a:] = np.array(VOWELS[VOWEL_ORDER[i % len(VOWEL_ORDER)]]).ravel()
        previous_end, glide_from = start + seconds, note
    k = np.ones(9) / 9
    level = np.convolve(level, k, "same")
    smooth = np.ones(41) / 41
    shape = np.stack([np.convolve(np.pad(c, 20, "edge"), smooth, "valid") for c in shape.T], 1)
    drift = np.interp(ft, np.arange(0, ft[-1] + 1, 0.4), rng.normal(0, 0.04, len(np.arange(0, ft[-1] + 1, 0.4))))
    f0 = hz(midi + vibrato * np.sin(2 * np.pi * 5.3 * ft) + drift)
    t = np.arange(length) / SR
    phase = 2 * np.pi * np.cumsum(np.interp(t, ft, f0)) / SR

    def formant_gain(f):
        total = np.zeros(frames)
        for j in range(4):
            centre, width, gain = shape[:, 3 * j], shape[:, 3 * j + 1], shape[:, 3 * j + 2]
            total += gain / (1 + ((f - centre) / width) ** 2)
        return total + 0.03

    out = np.zeros(length)
    for h in range(1, 33):
        f = f0 * h
        amp = formant_gain(f) * h ** -0.75 * level * np.clip((9000 - f) / 2000, 0, 1)
        if h == 1:
            amp += 0.25 * level
        if amp.max() > 1e-5:
            out += np.interp(t, ft, amp) * np.sin(h * phase + 0.3 * h * h)
    breath = band(rng.normal(0, 1, length), 1800, 7000) * np.interp(t, ft, level)
    return out + 0.03 * breath


def electric_piano(midi, seconds, bright=1.0):
    n = int((seconds + 0.25) * SR)
    t = np.arange(n) / SR
    f = hz(midi)
    mod = np.sin(2 * np.pi * f * t) * 1.1 * bright * np.exp(-t / 0.5)
    tine = np.sin(2 * np.pi * f * 7 * t) * 0.05 * bright * np.exp(-t / 0.12)
    return (np.sin(2 * np.pi * f * t + mod) + tine) * envelope(n, 0.004, 0.22, 1.4)


def pluck(midi, seconds, rng):
    """Plucked string: harmonics that die faster the higher they are."""
    n = int((seconds + 0.2) * SR)
    t = np.arange(n) / SR
    f = hz(midi) * (1 + rng.normal(0, 0.0006))
    tone = sum(np.sin(2 * np.pi * f * h * (1 + 0.0003 * h * h) * t) * h ** -1.2 * np.exp(-t * (1.6 + 1.1 * h))
               for h in range(1, 14) if f * h < 10000)
    return tone * envelope(n, 0.002, 0.15)


def pad(notes, seconds, cutoff):
    n = int((seconds + 0.5) * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for i, note in enumerate(notes):
        for detune in (-0.06, 0.05):
            f = hz(note + detune)
            for h in range(1, 12):
                out += np.sin(2 * np.pi * f * h * t + i + h * 1.7 + detune * 40) / h / (1 + (f * h / cutoff) ** 2)
    return out * envelope(n, min(0.35, seconds / 4), 0.5) / len(notes)


def bass_note(midi, seconds, grit, decay):
    n = int((seconds + 0.04) * SR)
    t = np.arange(n) / SR
    f = hz(midi)
    tone = np.sin(2 * np.pi * f * t)
    for h in range(2, 9):
        tone += grit * np.sin(2 * np.pi * f * h * t) / h * np.exp(-t * h * 1.2)
    return np.tanh(tone * 0.9) * envelope(n, 0.006, 0.05, decay)


def drum_kit(kit, rng):
    def noise(seconds, low, high, decay):
        n = int(seconds * SR)
        t = np.arange(n) / SR
        return band(rng.normal(0, 1, n), low, high) * np.exp(-t / decay) * np.minimum(1, (seconds - t) / 0.01)

    def kick(drop, base, decay):
        t = np.arange(int(0.45 * SR)) / SR
        phase = 2 * np.pi * np.cumsum(base + drop * np.exp(-t / 0.025)) / SR
        return np.sin(phase) * np.exp(-t / decay) * np.minimum(1, (0.45 - t) / 0.05) * np.minimum(1, t / 0.001)

    def tone(f, decay, seconds=0.2):
        t = np.arange(int(seconds * SR)) / SR
        return np.sin(2 * np.pi * f * t) * np.exp(-t / decay)

    def snare(body, wires, f, decay):
        out = noise(0.35, 900, 9000, decay) * wires
        hit = tone(f, 0.05)
        out[:len(hit)] += hit * body
        return out

    kits = {
        "brush": (kick(60, 52, 0.12), noise(0.4, 1500, 7000, 0.11) * 0.8, noise(0.12, 6000, 12000, 0.03)),
        "pop": (kick(110, 54, 0.13), snare(0.8, 0.9, 200, 0.08), noise(0.1, 7000, 15000, 0.025)),
        "soft": (kick(50, 48, 0.16), snare(0.5, 0.5, 180, 0.13), noise(0.12, 6000, 11000, 0.03)),
        "electro": (kick(170, 50, 0.15), snare(0.4, 1.0, 230, 0.07), noise(0.1, 8000, 16000, 0.035)),
        "lofi": (kick(80, 50, 0.12), snare(0.9, 0.6, 210, 0.06), noise(0.08, 5000, 9000, 0.022)),
    }
    k, s, h = kits[kit]
    norm = lambda x: x / np.max(np.abs(x))
    return dict(kick=norm(k), snare=norm(s) * 0.7, hat=norm(h) * 0.28, open=norm(noise(0.4, 6000, 14000, 0.12)) * 0.25)


def compose(song):
    rng = np.random.default_rng(sum(map(ord, song["id"])))
    beat = 60 / song["bpm"]
    bars = [(sec, i, i == len(sec["melody"]) - 1) for sec in song["sections"] for i in range(len(sec["melody"]))]
    length = int(round((len(bars) * 4 * beat + 1.5) * SR))
    tracks = {s: Track(length) for s in STEMS}
    kit = drum_kit(song["kit"], rng)
    base = PATTERNS[song["kit"]]
    lead = []

    def swung(b):
        """Delay the off-beat eighths."""
        return b + (song["swing"] if abs(b % 1 - 0.5) < 1e-6 else 0)

    for number, (sec, i, last) in enumerate(bars):
        start = number * 4 * beat
        final = number == len(bars) - 1
        energy = sec["energy"]
        chord = chord_notes(song, sec["chords"].split()[i])
        root = chord[0]
        while root > 45:
            root -= 12
        while root < 33:
            root += 12
        voiced = sorted(n + 12 * ((57 - n + 11) // 12) for n in chord)  # close voicing just above A3
        hold = 4 * beat + (1.0 if final else 0)

        # Lead
        at = 0.0
        for token in sec["melody"][i].split():
            degree, beats = token.split("/")
            beats = float(beats)
            if degree != "r":
                begin = swung(at)
                note = pitch(song, int(degree)) + 12 * song["lead_octave"]
                lead.append((start + begin * beat, (swung(at + beats) - begin) * beat, note))
            at += beats
        assert at == 4, (song["id"], sec["melody"][i])

        # Chords
        other = tracks["other"]
        touch = 0.6 + 0.4 * energy
        if song["comp"] in ("keys", "lofi"):
            hits = [(0, 4)] if final else [(0, 2.4), (2.5, 1.4)] if song["comp"] == "keys" else [(0, 1.4), (1.5, 1), (3, 0.9)]
            for b, beats in hits:
                for j, n in enumerate(voiced):
                    other.add(start + swung(b) * beat + j * 0.012, electric_piano(n, beats * beat, 0.5 + energy * 0.6),
                              0.30 * touch, -0.35 + 0.25 * j)
            other.add(start, pad([n for n in voiced], hold, 900), 0.10 + 0.10 * energy)
        elif song["comp"] == "strum":
            hits = [(0, 1)] if final else [(0, 1), (1, .5), (1.5, 1), (2.5, .5), (3, .5), (3.5, .5)]
            for q, (b, beats) in enumerate(hits):
                order = voiced + [voiced[0] + 12]
                for j, n in enumerate(order if q % 2 == 0 else order[::-1]):
                    other.add(start + b * beat + j * 0.011, pluck(n, 4 * beat if final else beats * beat + 0.2, rng),
                              (0.34 if b % 2 == 0 else 0.25) * touch, 0.35 if q % 2 else -0.2)
            if energy > 0.85:
                other.add(start, pad([n + 12 for n in voiced], hold, 1800), 0.14)
        elif song["comp"] == "arp":
            run = voiced + [voiced[0] + 12]
            order = [0, 1, 2, 3, 2, 1, 2, 1] if len(run) < 5 else [0, 1, 2, 3, 4, 3, 2, 1]
            for q in range(1 if final else 8):
                other.add(start + q * 0.5 * beat, pluck(run[order[q]], 1.6 * beat, rng), 0.42 * touch, [-0.4, 0.4][q % 2])
            other.add(start, pad(voiced, hold, 1000), 0.18 + 0.12 * energy)
        else:  # pulse
            for q in range(1 if final else 16):
                n = (voiced + [voiced[0] + 12])[[0, 2, 1, 3][q % 4] % (len(voiced) + 1)]
                accent = 1 if q % 4 == 0 else 0.6
                other.add(start + q * 0.25 * beat, pluck(n + (12 if energy > 0.9 and q % 8 > 3 else 0), 0.3 * beat, rng),
                          0.36 * touch * accent, 0.5 * np.sin(q * 0.8))
            for b in ([0] if final else [0, 1, 2, 3]):  # pad ducks on each beat, like a pumping synth
                swell = pad(voiced, hold if final else 0.72 * beat, 700 + 1500 * energy)
                other.add(start + (b + (0 if final else 0.22)) * beat, swell, 0.30 * touch)

        # Bass
        fifth = root + 7 if root + 7 <= 48 else root - 5
        lines = {
            "long": [(0, 2.4, root), (2.5, 0.5, root), (3, 1, fifth)],
            "bounce": [(0, .7, root), (1, .4, root + 12), (1.5, .5, root), (2, .7, fifth), (3, .4, root + 12), (3.5, .4, fifth)],
            "drive": [(b / 2, .4, root + (12 if b in (3, 6) and energy > 0.7 else 0)) for b in range(8)],
            "walk": [(0, 1.4, root), (1.5, .5, root), (2, 1, fifth), (3.5, .4, root + 12 if energy > 0.6 else root)],
        }
        grit = {"long": 0.35, "bounce": 0.6, "drive": 1.0, "walk": 0.4}[song["bass"]]
        for b, beats, n in [(0, 4, root)] if final else lines[song["bass"]]:
            seconds = beats * beat + (1.0 if final else 0)
            tracks["bass"].add(start + swung(b) * beat, bass_note(n, seconds, grit, 2.5), 0.5 * touch)

        # Drums
        drums = tracks["drums"]
        if final:
            drums.add(0 + start, kit["kick"], 0.8)
            drums.add(0 + start, kit["open"], 0.8, 0.3)
            continue
        for name, pan in (("kick", 0), ("snare", 0.05), ("hat", 0.3)):
            for step, mark in enumerate(base[name]):
                if mark == ".":
                    continue
                if sec["drums"] == "light" and (name == "snare" and song["kit"] != "electro" and step < 8 or name == "hat" and step % 4 == 2):
                    continue
                loud = int(mark) / 9 * (0.65 + 0.35 * energy) * rng.uniform(0.9, 1.0)
                drums.add(start + swung(step / 4) * beat + rng.uniform(0, 0.004), kit[name], loud, pan)
        if sec["drums"] == "busy":
            for step in (2, 6, 10, 14):
                drums.add(start + (step + 1) / 4 * beat, kit["hat"], 0.4 * rng.uniform(0.7, 1), -0.35)
            drums.add(start + 3.5 * beat, kit["open"], 0.6, 0.3)
        if last:  # fill into the next section
            for step, loud in ((13, 0.35), (14, 0.5), (15, 0.7)):
                drums.add(start + step / 4 * beat, kit["snare"], loud * energy, -0.2 + 0.15 * (step - 13))

    section_starts = np.cumsum([0] + [len(s["melody"]) * 4 * beat for s in song["sections"]])
    energy_at = lambda t: 0.75 + 0.25 * song["sections"][
        min(len(song["sections"]) - 1, int(np.searchsorted(section_starts, t + 1e-6, "right")) - 1)]["energy"]
    tracks["vocals"].add(0, sing(lead, length, rng, energy_at))
    tracks["vocals"].echo(0.75 * beat, 0.4, 0.16)
    if song["comp"] in ("arp", "pulse", "keys"):
        tracks["other"].echo(0.75 * beat, 0.4, 0.18)
    return {s: t.audio for s, t in tracks.items()}


# Loudness of each stem (rms, dB) before the song is scaled to its peak.
BALANCE = {"vocals": -19, "drums": -21, "bass": -21, "other": -21}


def finish(stems):
    fade = np.ones(len(stems["vocals"]))
    n = int(0.9 * SR)
    fade[-n:] = np.cos(np.linspace(0, np.pi / 2, n)) ** 2
    out = {}
    for s, audio in stems.items():
        audio = band(audio, low=30) * fade[:, None]
        out[s] = audio * 10 ** (BALANCE[s] / 20) / np.sqrt(np.mean(audio ** 2))
    scale = 0.8 / np.max(np.abs(sum(out.values())))
    scale = min(scale, *(0.9 / np.max(np.abs(a)) for a in out.values()))
    return {s: (a * scale).astype(np.float32) for s, a in out.items()}


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--songs-dir", type=Path, default=DEFAULT_SONGS_DIR)
    p.add_argument("--wav-dir", type=Path, help="also keep the uncompressed stems here")
    args = p.parse_args()
    for song in SONGS:
        with tempfile.TemporaryDirectory(prefix="brewbeatz-") as tmp:
            folder = Path(args.wav_dir or tmp) / song["id"]
            folder.mkdir(parents=True, exist_ok=True)
            files = {}
            for stem, audio in finish(compose(song)).items():
                files[stem] = folder / f"{stem}.wav"
                wavfile.write(files[stem], SR, audio)
            done = install_song(args.songs_dir, {
                "id": song["id"], "title": song["title"], "artist": "BrewBeatz placeholder", "licence": "CC0-1.0",
                "sourceUrl": "", "bpm": song["bpm"], "durationSec": 0, "moods": song["moods"], "stems": {},
            }, files)
        print(f"{done['title']}: {done['durationSec']} s, {done['bpm']} bpm, {', '.join(done['moods'])}")


if __name__ == "__main__":
    main()
