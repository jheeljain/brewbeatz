# BrewBeatz contract

The data shapes and API shared by the parts of BrewBeatz. When one changes, update this file, the code on both
sides and the tests together. Names, moods, brews, limits: `packages/shared/index.js`.
Plain JavaScript, ES modules, JSDoc types. Node 20+. Tests: `node --test`. No TypeScript.

## Song (web/public/songs/songs.json is an array of these; the server reads that file)
{ id, title, artist, licence, sourceUrl, bpm, durationSec, moods: Mood[] (1-3),
  stems: { vocals, drums, bass, other }, profile? }   // stem = URL path such as "/songs/<id>/vocals.mp3"
profile = { version:1, tempo: BPM|null (null = no drums), loudness: dB RMS of the mix (-80..0), brightness: Hz (spectral
  centroid), vocals: share of the song with audible singing 0..1, drums: drum hits per second }
Measured once by `packages/engine/scripts/profile-songs.py` (split-song.py does it for new songs). Optional: the
server drops a missing or unusable profile and the song still plays.
If env SONGS_BASE_URL is set the SERVER prefixes stem paths with it. Clients use the URLs as given.

## Engine: `import { createEngine } from '@brewbeatz/engine'` (browser)
createEngine({ context?, fetch? }) -> {
  load(song): Promise<void>            // stops the current song; the newest load wins if called twice
  play(): Promise<void>, pause(), stop(), seek(seconds)
  setRecipe(recipe, { ramp=0.15 }={})  // live, click-free, may be called before load
  setVolume(0..1)
  getState(): { status:'idle'|'loading'|'ready'|'playing'|'paused'|'ended'|'error', position, duration, songId, error? }
  getLevels(): { vocals, drums, bass, other }   // 0..1 for visuals
  subscribe(fn): unsubscribe           // on status change
  destroy()
}
position and duration are in ORIGINAL song seconds, whatever the speed. AudioContext is created or resumed
inside play(), which the UI calls from a click.

## Palate: `import { createPalate } from '@brewbeatz/palate'` (pure, no I/O, runs in Node)
createPalate({ state?, rng?=Math.random }) -> {
  choose({ context, baristaBrewId, songs, recentSongIds?, targets? })
    -> { songId, brewId, recipe, changes, explored:boolean, decision }
       // recipe = the brew as this listener likes it, fitted to the song by the Mixer (needs targets and the song's
       // profile), keeping only the kinds of change this listener has not turned down. changes = what the Mixer did.
  learn({ decision, reward })          // reward 0..1; also learns how they take each kind of Mixer change
  learnRecipe({ context, brewId, recipe, decision? })  // the user saved this tweak; decision = the order it came
       // from, so only their own edits are learnt, not the Mixer's changes for that song
  toJSON() -> state                    // JSON-safe, version 2; version 1 state and decisions are still read
                                       // (as "no Mixer changes"); anything else bad = start fresh
}
`import { mix } from '@brewbeatz/palate'` (pure):
mix({ targets, profile, brewId, recipe, skip? }) -> { recipe, changes: { setting, from, to, because }[] }
  Fits the chosen brew's recipe to the song: only speed, tone, drums and vocals move, within MIX_BOUNDS, and the brew
  keeps its traits (BREW_TRAITS in shared). No usable targets or profile = recipe unchanged. skip = kinds not to make.
  palate.choose calls it; the server does not call it itself.
context = { mood, hour: 0-23, weather }.  decision = JSON-safe object, stored by the server and given back.
songs = Song[] the Barista shortlisted (never empty). A new user must get the Barista's brew almost always.

## HTTP API (JSON; errors are { error: { code, message } } with a proper 4xx/5xx)
userId = UUID the browser generates and keeps; sent as header `x-user-id` on every /api call except health and songs.
GET    /api/health   -> { ok:true, storage:'mongo'|'file', barista:'gemini'|'rules' }
GET    /api/songs    -> { songs: Song[] }
GET    /api/weather?lat=&lon= -> { weather, tempC|null }   // coordinates rounded to 1 decimal, never stored or logged
POST   /api/orders   { text?: string<=200, mood?: Mood, hour, weather }  (text or mood required)
       -> 201 { order: { id, song, brewId, recipe, changes, mood, reason, explored, targets, barista:'gemini'|'rules' } }
       changes = what the Mixer changed for this song: { setting, from, to, because }[] (CHANGE_KINDS in the palate).
       targets = { energy, positivity, focus, space, vocals }, each 0..1 (`TARGETS`, `clampTargets` in shared):
       what the listener wants to hear, read from the message. Always present. Not yet used to change the recipe.
POST   /api/orders/:id/rating { rating: 1..5 } -> { ok:true }   // reward=(rating-1)/4; the same order counts once
GET    /api/recipes  -> { recipes: SavedRecipe[] } newest first
POST   /api/recipes  { name<=60, songId, brewId, recipe, mood? , hour?, weather?, orderId? } -> 201 { recipe: SavedRecipe }
       orderId = the order it was customised from. If that order has the same song and brew, only the listener's own
       edits are learnt. An unknown orderId is ignored.
DELETE /api/recipes/:id -> 204
SavedRecipe = { id, name, songId, brewId, recipe, mood|null, createdAt }
A saved recipe with a mood also calls palate.learnRecipe.

## Dev and production
Dev: server on 3001, Vite on 5173 proxying /api. Production: one process, the server serves `web/dist` and /api.
Works with NO keys and NO database: rules Barista + file storage in `server/data`.
MONGODB_URI -> mongo storage. GEMINI_API_KEY (+ GEMINI_MODEL) -> Gemini Barista, falling back to rules on any failure.
Barista: understand({ text, mood, hour, weather }) -> { mood, brewId, reason|null, targets, source }. If Gemini's targets
are missing or unusable (any value not a number within -0.1..1.1), the rules read them for Gemini's mood and brew.
