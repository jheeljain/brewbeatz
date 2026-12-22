# BrewBeatz

BrewBeatz remixes the same song to suit your mood and surroundings, and learns your taste over time.

- **Order:** type or tap a mood and get a song, already remixed and playing.
- **Brew Bar:** pick a song and change its vocals, drums, bass, speed, reverb, tone and warmth while it plays.

## Run it on your computer

You need [Node.js](https://nodejs.org) 20.12 or newer. No accounts or keys are needed.

```
npm install
npm run dev
```

Open http://localhost:5173. Tastes and saved brews are kept in `server/data`.

To run it the way it runs online: `npm run build`, then `npm start`, then open http://localhost:3001.
Run the tests with `npm test`.

## How it works

| Part | Folder | Job |
|---|---|---|
| Screens | `web` | React app with both modes |
| Sound engine | `packages/engine` | Plays four parts in sync and remixes them live with Web Audio |
| API and Barista | `server` | Turns words into a mood, a shortlist of songs and a brew |
| Palate | `packages/palate` | Contextual bandit that learns from ratings and saved brews |
| Shared contract | `packages/shared`, `CONTRACT.md` | Names, limits and data shapes every part uses |

The Palate's test results, on simulated listeners, are in `packages/palate/RESULTS.md`.

## Add real songs

The five included songs are computer-made placeholders. To add a real one, use music whose licence allows remixing
(not "ND" licences), and split it on your own computer:

```
pip install demucs numpy scipy
python packages/engine/scripts/split-song.py song.mp3 --id my-song --title "My Song" --artist "Artist" \
  --licence "CC-BY-4.0" --source-url "https://..." --bpm 100 --moods calm,sad
```

You also need [ffmpeg](https://ffmpeg.org). Run the script with `--help` for every option. Prefer songs under three
minutes: all four parts are held in memory, which adds up to hundreds of megabytes for a long song on a phone.

## Put it online for free

1. Push this folder to a GitHub repository. `.env` is ignored, so keys stay private.
2. **MongoDB Atlas:** create a free cluster and copy its connection string.
3. **Google AI Studio:** create a Gemini API key (optional; without it the Barista uses built-in rules).
4. **Render:** choose New > Blueprint, pick the repository, and enter `MONGODB_URI` and `GEMINI_API_KEY` when asked.
5. **Cloudflare R2** (only once the songs outgrow the repository): upload the contents of `web/public`'s `songs`
   folder under `songs/`, allow your site's address in the bucket's CORS settings, and set `SONGS_BASE_URL`.

Every setting is explained in `.env.example`. Never put keys in the code or in a chat.

## Known limits

- No logins: a listener's taste belongs to one browser.
- Not yet tested against live MongoDB, Gemini, Open-Meteo or Render, or in Safari and Firefox.
- The Palate has only been measured on simulated listeners.
