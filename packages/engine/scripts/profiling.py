"""Measures a song's stems once, so the Mixer knows what the song needs. Needs numpy (and ffmpeg to decode).

profile = { version, tempo (BPM or None without drums), loudness (dB RMS of the mix), brightness (Hz, spectral
centroid of the mix), vocals (share of the song with audible singing, 0..1), drums (drum hits per second) }
The measuring functions take numpy arrays and do no I/O, so they can be tested with made-up audio.
"""
import subprocess
from pathlib import Path

import numpy as np

PROFILE_VERSION = 1
SR = 22050
HOP = 512
SILENT = 1e-4      # RMS below this is silence
EPS = 1e-12


def _frames(x, size, hop):
    if len(x) < size:
        x = np.pad(x, (0, size - len(x)))
    n = 1 + (len(x) - size) // hop
    idx = np.arange(size)[None, :] + hop * np.arange(n)[:, None]
    return x[idx]


def frame_rms(x, size=2048, hop=HOP):
    return np.sqrt(np.mean(_frames(x, size, hop) ** 2, axis=1))


def _spectrum(x, size=2048, hop=HOP):
    return np.abs(np.fft.rfft(_frames(x, size, hop) * np.hanning(size), axis=1))


def loudness_db(mix):
    """Average level of the whole mix in dB (0 dB = a full-scale square wave)."""
    return float(20 * np.log10(np.sqrt(np.mean(mix ** 2)) + EPS))


def brightness_hz(mix, sr=SR):
    """Spectral centroid, averaged over frames weighted by their energy."""
    mag = _spectrum(mix)
    freqs = np.fft.rfftfreq(2048, 1 / sr)
    total = mag.sum(axis=1)
    centroid = (mag * freqs).sum(axis=1) / (total + EPS)
    weight = total ** 2
    return float((centroid * weight).sum() / (weight.sum() + EPS))


def onset_strength(x):
    """Spectral flux: how much new sound starts in each frame."""
    mag = np.log1p(100 * _spectrum(x, 1024, HOP))
    flux = np.maximum(0, np.diff(mag, axis=0)).sum(axis=1)
    return np.concatenate([[0], flux])


def tempo_bpm(drums, sr=SR, low=60, high=200):
    """Tempo from the autocorrelation of the drums' onsets, leaning towards 120 BPM between equal choices."""
    if np.sqrt(np.mean(drums ** 2)) < SILENT:
        return None
    env = onset_strength(drums)
    env = env - env.mean()
    fps = sr / HOP
    ac = np.correlate(env, env, mode="full")[len(env) - 1:]
    lags = np.arange(int(fps * 60 / high), int(fps * 60 / low) + 1)
    lags = lags[lags < len(ac) - 1]
    if len(lags) < 3 or ac[0] <= 0:
        return None
    bpms = 60 * fps / lags
    score = ac[lags] * np.exp(-0.5 * (np.log2(bpms / 120) / 1.0) ** 2)
    i = int(np.argmax(score))
    lag = float(lags[i])
    if 0 < i < len(lags) - 1:  # refine between frames
        a, b, c = ac[lags[i] - 1], ac[lags[i]], ac[lags[i] + 1]
        if a - 2 * b + c != 0:
            lag += 0.5 * (a - c) / (a - 2 * b + c)
    return float(60 * fps / lag)


def drum_hits_per_sec(drums, sr=SR):
    """Counts clear peaks in the drums' onsets, at most one every 50 ms."""
    seconds = len(drums) / sr
    if seconds <= 0 or np.sqrt(np.mean(drums ** 2)) < SILENT:
        return 0.0
    env = onset_strength(drums)
    gap = max(1, int(0.05 * sr / HOP))
    threshold = env.mean() + 0.5 * env.std()
    hits, last = 0, -gap
    for i in range(1, len(env) - 1):
        if env[i] > threshold and env[i] >= env[i - 1] and env[i] >= env[i + 1] and i - last >= gap:
            hits, last = hits + 1, i
    return hits / seconds


def vocal_presence(vocals, mix):
    """Share of the song's sounding frames in which the vocals are audible above the rest."""
    v, m = frame_rms(vocals), frame_rms(mix)
    sounding = m > SILENT
    if not sounding.any():
        return 0.0
    audible = (v > SILENT * 3) & (v > 0.1 * m)  # within 20 dB of the mix
    return float(audible[sounding].mean())


def measure(stems, sr=SR):
    """stems = { vocals, drums, bass, other } as mono float arrays at sr. Returns the profile."""
    n = max(len(a) for a in stems.values())
    stems = {k: np.pad(np.asarray(a, dtype=np.float64), (0, n - len(a))) for k, a in stems.items()}
    mix = sum(stems.values())
    tempo = tempo_bpm(stems["drums"], sr)
    return {
        "version": PROFILE_VERSION,
        "tempo": None if tempo is None else round(tempo, 1),
        "loudness": round(loudness_db(mix), 1),
        "brightness": int(round(brightness_hz(mix, sr), -1)),
        "vocals": round(vocal_presence(stems["vocals"], mix), 2),
        "drums": round(drum_hits_per_sec(stems["drums"], sr), 2),
    }


def decode(path, sr=SR):
    """Any audio file -> mono float32 array, using ffmpeg."""
    try:
        out = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:a:0", "-ac", "1", "-ar", str(sr),
                              "-f", "f32le", "-"], check=True, capture_output=True).stdout
    except FileNotFoundError:
        raise RuntimeError("ffmpeg is not installed (needed to measure songs)") from None
    except subprocess.CalledProcessError as e:
        raise RuntimeError(f"could not decode {Path(path).name}: {e.stderr.decode(errors='replace').strip()[-200:]}") from None
    return np.frombuffer(out, dtype="<f4").astype(np.float64)


def profile_files(stem_files, bpm=None):
    """stem_files = { stem: path }. Decodes and measures; bpm (as typed in) settles half or double tempo."""
    profile = measure({k: decode(p) for k, p in stem_files.items()})
    profile["tempo"] = settle_tempo(profile["tempo"], bpm)
    return profile


def tempo_agrees(measured, given, tolerance=0.08):
    """True if the measured tempo matches the given BPM, or half or double it."""
    if measured is None or not given:
        return True
    return any(abs(measured / (given * f) - 1) <= tolerance for f in (0.5, 1, 2))


def settle_tempo(measured, given):
    """A reading at half or double the given BPM is the same beat: report it at the given BPM's speed."""
    if measured is None or not given:
        return measured
    for f in (0.5, 2):
        if abs(measured / (given * f) - 1) <= 0.08 and not abs(measured / given - 1) <= 0.08:
            return round(measured / f, 1)
    return measured


def likely_bpm(measured):
    """The BPM people would most likely count: half and double sound alike, so prefer 70 to 140."""
    while measured < 70:
        measured *= 2
    while measured >= 140:
        measured /= 2
    return round(measured)
