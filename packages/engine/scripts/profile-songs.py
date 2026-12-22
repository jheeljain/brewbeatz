#!/usr/bin/env python3
"""Measure each song's stems once and store the result as "profile" in songs.json. Needs numpy and ffmpeg.

  python profile-songs.py            measure songs that have no profile (or an older version of it)
  python profile-songs.py --all      measure every song again
"""
import argparse
import sys
from pathlib import Path

from profiling import PROFILE_VERSION, profile_files, tempo_agrees
from songslib import DEFAULT_SONGS_DIR, STEMS, SongError, read_songs, write_songs


def stem_path(songs_dir, url):
    """"/songs/<id>/vocals.mp3" -> the file inside songs_dir."""
    rel = url.split("/songs/", 1)[1] if "/songs/" in url else url.lstrip("/")
    return Path(songs_dir) / rel


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--all", action="store_true", help="measure every song again")
    p.add_argument("--songs-dir", type=Path, default=DEFAULT_SONGS_DIR, help="folder that holds songs.json")
    args = p.parse_args(argv)
    try:
        songs = read_songs(args.songs_dir)
    except SongError as e:
        print(f"Error: {e}", file=sys.stderr)
        return 1
    changed = failed = 0
    for song in songs:
        name = song.get("title") or song.get("id")
        if not args.all and (song.get("profile") or {}).get("version") == PROFILE_VERSION:
            continue
        try:
            files = {stem: stem_path(args.songs_dir, song["stems"][stem]) for stem in STEMS}
            missing = [str(f) for f in files.values() if not f.is_file()]
            if missing:
                raise RuntimeError(f"missing {', '.join(missing)}")
            song["profile"] = profile_files(files, song.get("bpm"))
        except Exception as e:
            print(f"Skipped {name}: {e}", file=sys.stderr)
            failed += 1
            continue
        changed += 1
        print(f"{name}: {song['profile']}")
        if not tempo_agrees(song["profile"]["tempo"], song.get("bpm")):
            print(f"  Warning: measured tempo does not match the given {song.get('bpm')} BPM.")
    if changed:
        write_songs(args.songs_dir, songs)
    print(f"Measured {changed} song(s); {failed} failed; {len(songs) - changed - failed} already had a profile.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
