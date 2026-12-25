#!/usr/bin/env python3
"""Add the songs listed in real-songs.json that have been downloaded.

Save each song as <id>.mp3 in one folder, then run:
  python packages/engine/scripts/add-songs.py that-folder

Songs already in the app are skipped, so it is safe to run again after downloading more.
Check each song's licence on its page first: it must match real-songs.json and must not say "NoDerivatives".
"""
import json
import subprocess
import sys
from pathlib import Path

from songslib import DEFAULT_SONGS_DIR, SongError, read_songs

HERE = Path(__file__).resolve().parent


def main():
    if len(sys.argv) != 2 or not Path(sys.argv[1]).is_dir():
        print(__doc__)
        return 1
    folder = Path(sys.argv[1])
    wanted = json.loads((HERE / "real-songs.json").read_text(encoding="utf-8"))
    try:
        have = {s["id"] for s in read_songs(DEFAULT_SONGS_DIR)}
    except SongError as e:
        print(f"Error: {e}", file=sys.stderr)
        return 1
    failed, missing = [], []
    for s in wanted:
        audio = folder / f"{s['id']}.mp3"
        if s["id"] in have:
            print(f"Already added: {s['title']}")
        elif not audio.is_file():
            missing.append(s)
        else:
            print(f"\n== {s['title']} by {s['artist']}", flush=True)
            cmd = [sys.executable, str(HERE / "split-song.py"), str(audio), "--id", s["id"], "--title", s["title"], "--artist", s["artist"],
                   "--licence", s["licence"], "--source-url", s["sourceUrl"], "--moods", s["moods"]]
            if subprocess.run(cmd).returncode != 0:
                failed.append(s["id"])
    if missing:
        print("\nNot downloaded yet:")
        for s in missing:
            print(f"  {s['id']}.mp3   {s['title']} by {s['artist']}   {s['sourceUrl']}")
    if failed:
        print(f"\nFailed: {', '.join(failed)}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
