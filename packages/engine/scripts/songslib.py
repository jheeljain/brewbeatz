"""Shared by split-song.py, add-songs.py and profile-songs.py: encoding stems and editing songs.json safely."""
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

STEMS = ["vocals", "drums", "bass", "other"]
REPO = Path(__file__).resolve().parents[3]
DEFAULT_SONGS_DIR = REPO / "web" / "public" / "songs"


class SongError(Exception):
    """A problem to show the user in one line."""


def moods():
    """The moods in packages/shared/index.js, so there is one list only."""
    text = (REPO / "packages" / "shared" / "index.js").read_text(encoding="utf-8")
    found = re.search(r"export const MOODS = \[(.*?)\]", text, re.S)
    if not found:
        raise SongError("Could not find MOODS in packages/shared/index.js")
    return re.findall(r"'([^']+)'", found.group(1))


def run(cmd, what):
    try:
        return subprocess.run([str(c) for c in cmd], check=True, capture_output=True, text=True,
                              encoding="utf-8", errors="replace").stdout
    except FileNotFoundError:
        raise SongError(f"{cmd[0]} is not installed (needed for {what})") from None
    except subprocess.CalledProcessError as e:
        tail = "\n".join((e.stderr or "").strip().splitlines()[-4:])
        raise SongError(f"{what} failed:\n{tail}") from None


def encode_mp3(source, target):
    run(["ffmpeg", "-v", "error", "-y", "-i", source, "-map", "0:a:0", "-map_metadata", "-1",
         "-ar", "44100", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "128k", "-f", "mp3", target],
        f"encoding {Path(source).name}")


def duration(path):
    out = run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
              f"reading {Path(path).name}")
    try:
        return float(out.strip())
    except ValueError:
        raise SongError(f"{path} has no readable duration") from None


def read_songs(songs_dir):
    path = Path(songs_dir) / "songs.json"
    if not path.exists():
        return []
    try:
        songs = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        raise SongError(f"{path} is not valid JSON ({e}); fix it first") from None
    if not isinstance(songs, list):
        raise SongError(f"{path} should hold a list")
    return songs


def write_songs(songs_dir, songs):
    """Replace songs.json in one step, so a reader never sees half a file."""
    fd, tmp = tempfile.mkstemp(dir=songs_dir, prefix=".songs-", suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            json.dump(songs, f, indent=2, ensure_ascii=False)
            f.write("\n")
        os.chmod(tmp, 0o644)
        os.replace(tmp, Path(songs_dir) / "songs.json")
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def measured_profile(stem_files, bpm=None):
    """The song's profile, or None with a warning if it cannot be measured: the song still plays without one."""
    try:
        from profiling import profile_files, tempo_agrees
        profile = profile_files(stem_files, bpm)
    except Exception as e:  # numpy missing, ffmpeg missing, unreadable audio
        print(f"Warning: no profile measured ({e}). Add it later with profile-songs.py.", flush=True)
        return None
    if bpm and not tempo_agrees(profile["tempo"], bpm):
        print(f"Warning: measured tempo {profile['tempo']} BPM does not match the given {bpm} BPM.", flush=True)
    return profile


def install_song(songs_dir, meta, stem_files):
    """Encode four stem files and add the song, or replace the one with the same id."""
    songs_dir = Path(songs_dir)
    songs_dir.mkdir(parents=True, exist_ok=True)
    songs = read_songs(songs_dir)
    song_id = meta["id"]
    final = songs_dir / song_id
    work = Path(tempfile.mkdtemp(dir=songs_dir, prefix=".new-"))
    old = work.with_name(work.name.replace(".new-", ".old-"))
    try:
        for stem in STEMS:
            encode_mp3(stem_files[stem], work / f"{stem}.mp3")
        lengths = [duration(work / f"{stem}.mp3") for stem in STEMS]
        if max(lengths) - min(lengths) > 0.1:
            raise SongError(f"The stems differ in length: {dict(zip(STEMS, lengths))}")
        song = {**meta, "durationSec": round(max(lengths), 2),
                "stems": {stem: f"/songs/{song_id}/{stem}.mp3" for stem in STEMS}}
        profile = measured_profile({stem: work / f"{stem}.mp3" for stem in STEMS}, meta.get("bpm"))
        if profile:
            song["profile"] = profile
        if not song.get("bpm"):
            if not profile or not profile["tempo"]:
                raise SongError("Could not measure the tempo. Run it again with --bpm (tap along to the song to count it)")
            from profiling import likely_bpm, settle_tempo
            song["bpm"] = likely_bpm(profile["tempo"])
            profile["tempo"] = settle_tempo(profile["tempo"], song["bpm"])
            print(f"Measured {song['bpm']} BPM. If that is half or double the real beat, run it again with --bpm.")
        at = next((i for i, s in enumerate(songs) if s.get("id") == song_id), None)
        if at is None:
            songs.append(song)
        else:
            songs[at] = song
        work.chmod(0o755)
        if final.exists():
            final.rename(old)
        try:
            work.rename(final)
            write_songs(songs_dir, songs)
        except BaseException:
            if final.exists() and old.exists():
                shutil.rmtree(final)
            if old.exists():
                old.rename(final)
            raise
        return song
    finally:
        shutil.rmtree(work, ignore_errors=True)
        shutil.rmtree(old, ignore_errors=True)
