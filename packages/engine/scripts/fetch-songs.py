#!/usr/bin/env python3
"""Download the songs in real-songs.json whose licence still allows remixing.

Needs a free Jamendo API key: sign up at https://devportal.jamendo.com, create an app, and put its Client ID in .env
as JAMENDO_CLIENT_ID. Then run:
  python packages/engine/scripts/fetch-songs.py that-folder
  python packages/engine/scripts/add-songs.py that-folder

Each song's licence is read from Jamendo now, not trusted from the list. A song is skipped if its licence differs from
the list, forbids changes (ND) or commercial use (NC), or if Jamendo does not allow downloading it.
The songs are then used under their own Creative Commons licence; the API only finds and checks them.
"""
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
API = "https://api.jamendo.com/v3.0/tracks/"
AGENT = "BrewBeatz-song-fetcher/1.0"
MIN_BYTES = 100_000


def client_id():
    """JAMENDO_CLIENT_ID from the environment, or else from .env at the repo root. Never printed."""
    if os.environ.get("JAMENDO_CLIENT_ID", "").strip():
        return os.environ["JAMENDO_CLIENT_ID"].strip()
    env = REPO / ".env"
    if env.is_file():
        for line in env.read_text(encoding="utf-8").splitlines():
            name, _, value = line.partition("=")
            if name.strip() == "JAMENDO_CLIENT_ID":
                return value.strip().strip('"').strip("'")
    return ""


def track_id(source_url):
    found = re.search(r"jamendo\.com/track/(\d+)", source_url or "")
    return found.group(1) if found else None


def licence_from_url(url):
    """'https://creativecommons.org/licenses/by-sa/3.0/' -> 'CC-BY-SA-3.0'; None if not a CC licence link."""
    found = re.search(r"creativecommons\.org/licenses/([a-z-]+)/(\d(?:\.\d)?)", (url or "").lower())
    return f"CC-{found.group(1).upper()}-{found.group(2)}" if found else None


def problem(song, track):
    """Why this song must not be used, or None if it may be downloaded."""
    if track is None:
        return "not on Jamendo any more"
    licence = licence_from_url(track.get("license_ccurl"))
    if licence is None:
        return "no Creative Commons licence given"
    parts = licence.split("-")[1:-1]
    if "ND" in parts:
        return f"licence is now {licence}, which forbids changes"
    if "NC" in parts:
        return f"licence is now {licence}, which forbids commercial use"
    if licence != song["licence"]:
        return f"licence is now {licence}, not {song['licence']}"
    if not track.get("audiodownload_allowed") or not track.get("audiodownload"):
        return "Jamendo does not allow downloading it"
    return None


def looks_like_mp3(head):
    return head[:3] == b"ID3" or (len(head) > 1 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0)


def get(url, timeout=60):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=timeout)


def lookup(ids, key):
    query = urllib.parse.urlencode({"client_id": key, "format": "json", "include": "licenses",
                                    "limit": 200, "id": " ".join(ids)})
    with get(f"{API}?{query}") as reply:
        data = json.load(reply)
    headers = data.get("headers", {})
    if headers.get("status") != "success":
        raise RuntimeError(f"Jamendo refused the request: {headers.get('error_message', 'no reason given')}")
    return {str(t["id"]): t for t in data.get("results", [])}


def download(url, target):
    part = target.with_suffix(".part")
    try:
        with get(url, timeout=300) as reply, open(part, "wb") as out:
            while chunk := reply.read(1 << 16):
                out.write(chunk)
        with open(part, "rb") as f:
            head = f.read(4)
        if part.stat().st_size < MIN_BYTES or not looks_like_mp3(head):
            raise RuntimeError("the file Jamendo sent is not an MP3")
        part.replace(target)
    finally:
        part.unlink(missing_ok=True)


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        return 1
    folder = Path(sys.argv[1])
    if folder.resolve().is_relative_to(REPO):
        print("Error: choose a folder outside this project, so the downloads are never committed.", file=sys.stderr)
        return 1
    key = client_id()
    if not key:
        print("Error: JAMENDO_CLIENT_ID is not set in .env. Get one free at https://devportal.jamendo.com", file=sys.stderr)
        return 1
    folder.mkdir(parents=True, exist_ok=True)
    songs = json.loads((HERE / "real-songs.json").read_text(encoding="utf-8"))
    try:
        tracks = lookup([i for i in (track_id(s["sourceUrl"]) for s in songs) if i], key)
    except Exception as e:  # network, bad key, suspended app
        print(f"Error: {e}", file=sys.stderr)
        return 1

    skipped, failed = [], []
    for s in songs:
        target = folder / f"{s['id']}.mp3"
        track = tracks.get(track_id(s["sourceUrl"]))
        why = problem(s, track)
        if why:
            skipped.append((s, why))
        elif target.is_file():
            print(f"Already downloaded: {s['title']}")
        else:
            print(f"Downloading {s['title']} by {s['artist']} ({licence_from_url(track['license_ccurl'])})...", flush=True)
            try:
                download(track["audiodownload"], target)
            except Exception as e:
                failed.append((s, str(e)))
    if skipped:
        print("\nSkipped:")
        for s, why in skipped:
            print(f"  {s['title']} by {s['artist']}: {why}")
    if failed:
        print("\nFailed:")
        for s, why in failed:
            print(f"  {s['title']}: {why}")
    print(f"\nNext: python packages/engine/scripts/add-songs.py {folder}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
