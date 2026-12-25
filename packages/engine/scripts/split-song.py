#!/usr/bin/env python3
"""Split a song into four stems with Demucs and add it to the BrewBeatz catalogue.

  python3 split-song.py song.mp3 --id night-bus --title "Night Bus" --artist "Someone" \\
      --licence CC-BY-4.0 --source-url https://example.org/night-bus --bpm 92 --moods calm,sad

Also measures the song's profile (tempo, loudness, brightness, vocals, drums) for the Mixer.
Needs ffmpeg and numpy, and Demucs (pip install demucs) unless --stems-dir gives stems that already exist.
"""
import argparse
import importlib.util
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from songslib import DEFAULT_SONGS_DIR, STEMS, SongError, install_song, moods

AUDIO_TYPES = [".wav", ".flac", ".mp3", ".ogg", ".m4a", ".aiff"]


def parse_args(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("audio", nargs="?", type=Path, help="the song (not needed with --stems-dir)")
    p.add_argument("--id", required=True, help="slug: lower-case letters, digits and hyphens")
    p.add_argument("--title", required=True)
    p.add_argument("--artist", required=True)
    p.add_argument("--licence", required=True, help="for example CC-BY-4.0")
    p.add_argument("--source-url", required=True, help="page the song came from")
    p.add_argument("--bpm", type=float, help="measured from the drums if left out")
    p.add_argument("--moods", required=True, help=f"1 to 3 of: {', '.join(moods())}")
    p.add_argument("--stems-dir", type=Path, help="use vocals, drums, bass and other files from here; skip Demucs")
    p.add_argument("--songs-dir", type=Path, default=DEFAULT_SONGS_DIR, help="folder that holds songs.json")
    return p.parse_args(argv)


def is_no_derivatives(licence):
    """ND licences forbid remixes, and BrewBeatz is a remixer."""
    text = licence.lower()
    return bool(re.search(r"(?<![a-z])nd(?![a-z])|by(nc)?nd|no[\s-]*deriv", text))


def checked_meta(args):
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", args.id) or len(args.id) > 60:
        raise SongError("--id must be a slug such as night-bus (lower-case letters, digits, single hyphens)")
    chosen = list(dict.fromkeys(m.strip().lower() for m in args.moods.split(",") if m.strip()))
    unknown = [m for m in chosen if m not in moods()]
    if unknown:
        raise SongError(f"Unknown mood: {', '.join(unknown)}. Choose from {', '.join(moods())}")
    if not 1 <= len(chosen) <= 3:
        raise SongError("Give 1 to 3 moods")
    if args.bpm is not None and not 30 <= args.bpm <= 300:
        raise SongError("--bpm must be between 30 and 300")
    text = {k: getattr(args, k).strip() for k in ("title", "artist", "licence")}
    for name, value in text.items():
        if not value:
            raise SongError(f"--{name} is empty")
    if is_no_derivatives(text["licence"]):
        raise SongError(f"The licence {text['licence']} does not allow derivatives (ND), so this song cannot be remixed")
    url = args.source_url.strip()
    if url and not re.match(r"https?://", url):
        raise SongError("--source-url must start with http:// or https://")
    bpm = int(args.bpm) if args.bpm and args.bpm.is_integer() else args.bpm
    return {"id": args.id, "title": text["title"], "artist": text["artist"], "licence": text["licence"],
            "sourceUrl": url, "bpm": bpm, "durationSec": 0, "moods": chosen, "stems": {}}


def find_stems(folder):
    found = {}
    for stem in STEMS:
        found[stem] = next((folder / (stem + ext) for ext in AUDIO_TYPES if (folder / (stem + ext)).is_file()), None)
    missing = [s for s, path in found.items() if path is None]
    if missing:
        raise SongError(f"No file for {', '.join(missing)} in {folder}")
    return found


def demucs(audio, out):
    if importlib.util.find_spec("demucs") is None:
        raise SongError("Demucs is not installed. Run: pip install demucs\n"
                        "Or split the song elsewhere and pass the four files with --stems-dir.")
    print("Splitting with Demucs; this can take several minutes without a GPU...", flush=True)
    cmd = [sys.executable, "-m", "demucs", "-n", "htdemucs", "--mp3", "--mp3-bitrate", "320", "-o", str(out), "--", str(audio.resolve())]
    if subprocess.run(cmd).returncode != 0:
        raise SongError("Demucs failed; see its message above")
    folders = [p.parent for p in Path(out).glob("htdemucs/*/vocals.*")]
    if len(folders) != 1:
        raise SongError("Demucs finished but its stems were not found")
    return find_stems(folders[0])


def main(argv=None):
    args = parse_args(argv)
    try:
        meta = checked_meta(args)
        if args.stems_dir:
            song = install_song(args.songs_dir, meta, find_stems(args.stems_dir))
        else:
            if args.audio is None or not args.audio.is_file():
                raise SongError("Give an audio file that exists, or --stems-dir")
            with tempfile.TemporaryDirectory(prefix="brewbeatz-") as tmp:
                song = install_song(args.songs_dir, meta, demucs(args.audio, tmp))
    except SongError as e:
        print(f"Error: {e}", file=sys.stderr)
        return 1
    print(f"Added {song['title']} ({song['durationSec']} s) to {args.songs_dir / 'songs.json'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
