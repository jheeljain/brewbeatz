# BrewBeatz

BrewBeatz remixes the same song to suit your mood and surroundings, and learns your taste over time.

- **Order:** type or tap a mood and get a song, already remixed and playing.
- **Brew Bar:** pick a song and change its vocals, drums, bass, speed, reverb, tone and warmth while it plays.

## Run it on your computer

You need [Node.js](https://nodejs.org) 20.19 or newer (or 22.12 or newer). No accounts or keys are needed.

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

## How well it works

- **Tests** (`npm test`) check that the code does what it should. They should always pass.
- **Score** (`npm run score`) checks how often the Barista reads a mood right on 40 messages it was not written for. The
  keyword Barista gets 22 of 40, the same as always answering "calm". With a Gemini key in `.env`, Gemini is scored too.
  The messages and accepted moods were written by an AI assistant: replace them with messages from real people.
- **Palate results** are in `packages/palate/RESULTS.md`. They come from simulated listeners, not real ones.

## Add real songs

The five included songs are computer-made placeholders. `packages/engine/scripts/real-songs.json` lists 12 real ones whose
licences allowed remixing when the MTG-Jamendo dataset recorded them. To add them:

1. Install [ffmpeg](https://ffmpeg.org), then run `pip install demucs numpy`.
2. Open each song's page, check that its licence matches the list, and download it.
3. Save the files in one folder outside this project, each named with its id, such as `romance.mp3`.
4. Run `python packages/engine/scripts/add-songs.py that-folder`. It skips songs that are already added.

Splitting can take several minutes a song. Listen to each one, and correct its moods in `web/public/songs/songs.json` if
they are wrong. To remove a song, delete its entry there and its folder.

For any other song, use `split-song.py` (run it with `--help`). Its licence must allow remixing: no "ND" licences. Songs
with an "SA" licence must be shared, remixes included, under that same licence. Prefer songs under three minutes, because
long ones need a lot of memory on a phone.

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
