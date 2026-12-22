import { MOODS, WEATHERS, brewById } from '@brewbeatz/shared';
import { DEFAULTS, MAX_OBS, fit, pickBrew } from './model.js';
import { addSave, personalRecipe, readTweaks } from './recipes.js';

export const VERSION = 1;
const RANK_PENALTY = 0.02; // each place down the Barista's shortlist costs this much expected reward
const SAVE_REWARD = 0.8; // a saved tweak counts as a good rating...
const SAVE_WEIGHT = 0.4; // ...with well under half the strength of a real one

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const inUnit = (v) => typeof v === 'number' && v >= 0 && v <= 1; // false for NaN
const knownBrew = (id) => (typeof id === 'string' && brewById(id) ? id : null);
const songKey = (id) => (typeof id === 'string' && id.length > 0 && id.length <= 200 ? id : null);

/** Anything unrecognised becomes null, which the model reads as "unknown, no effect". */
const readContext = (c) => ({
  mood: MOODS.includes(c?.mood) ? c.mood : null,
  hour: typeof c?.hour === 'number' && c.hour >= 0 && c.hour < 24 ? c.hour : null,
  weather: WEATHERS.includes(c?.weather) ? c.weather : null,
});

/** One rating as stored, or null if it cannot be trusted. */
function readObservation(o) {
  if (!isObject(o) || !knownBrew(o.brewId) || !inUnit(o.reward) || !(inUnit(o.weight) && o.weight >= 0.01)) return null;
  return { brewId: o.brewId, suggested: o.suggested === true, ...readContext(o), songId: songKey(o.songId), reward: o.reward, weight: o.weight };
}

function readState(state) {
  if (!isObject(state) || state.version !== VERSION || !Array.isArray(state.ratings)) return { ratings: [], tweaks: {} };
  return { ratings: state.ratings.slice(-MAX_OBS).map(readObservation).filter(Boolean), tweaks: readTweaks(state.tweaks) };
}

/** createPalate with the model's prior settings exposed, for tuning only. */
export function buildPalate({ state, rng = Math.random } = {}, params = DEFAULTS) {
  let { ratings, tweaks } = readState(state);
  let fitted = null; // recomputed after new evidence

  const normal = () => {
    const u = rng();
    return Math.sqrt(-2 * Math.log(Math.max(1 - u, 1e-12))) * Math.cos(2 * Math.PI * rng());
  };
  const model = () => (fitted ??= fit(ratings, params));
  const remember = (observation) => {
    const checked = readObservation(observation);
    if (!checked) return;
    ratings = [...ratings, checked].slice(-MAX_OBS);
    fitted = null;
  };

  function pickSong(songs, recentSongIds) {
    const recent = new Set(Array.isArray(recentSongIds) ? recentSongIds : []);
    const ranked = songs.map((song, rank) => ({ id: song.id, score: model().song(song.id) - RANK_PENALTY * rank }));
    const fresh = ranked.filter((s) => !recent.has(s.id));
    return (fresh.length ? fresh : ranked).reduce((a, b) => (b.score > a.score ? b : a)).id;
  }

  return {
    choose({ context, baristaBrewId, songs, recentSongIds = [] }) {
      const shortlist = Array.isArray(songs) ? songs.filter((s) => songKey(s?.id)) : [];
      if (!shortlist.length) throw new TypeError('palate.choose needs at least one song');
      const ctx = readContext(context);
      const suggestion = knownBrew(baristaBrewId);
      const { brewId, explored } = pickBrew(model().brews(ctx, suggestion), params.explore, normal);
      const songId = pickSong(shortlist, recentSongIds);
      return {
        songId, brewId, explored,
        recipe: personalRecipe(tweaks[brewId], brewId),
        decision: { version: VERSION, ...ctx, brewId, suggested: brewId === suggestion, songId },
      };
    },

    learn({ decision, reward } = {}) {
      if (!isObject(decision) || decision.version !== VERSION) return;
      remember({ ...decision, reward, weight: 1 });
    },

    learnRecipe({ context, brewId, recipe } = {}) {
      if (!knownBrew(brewId) || !isObject(recipe)) return;
      tweaks = { ...tweaks, [brewId]: addSave(tweaks[brewId], brewId, recipe) };
      // `suggested` is unknown here, so this says nothing about how good the Barista is.
      remember({ ...readContext(context), brewId, suggested: false, songId: null, reward: SAVE_REWARD, weight: SAVE_WEIGHT });
    },

    toJSON: () => structuredClone({ version: VERSION, ratings, tweaks }),
  };
}
