import { MOODS, WEATHERS, brewById } from '@brewbeatz/shared';
import { CHANGE_KINDS, amountOf, mix } from './mixer.js';
import { DEFAULTS, KINDS, MAX_OBS, fit, pickBrew, pickChanges } from './model.js';
import { addSave, personalRecipe, readTweaks } from './recipes.js';

// Version 2 adds the Mixer: each rating also records how much of each kind of change was made.
// Version 1 state and decisions are read as "no changes made", which is what happened then.
export const VERSION = 2;
const SHIFTED = ['speed', 'tone', 'drums', 'vocals'];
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

const NO_MIX = () => new Array(KINDS).fill(0);
/** The amounts of each change kind, or null if broken. Missing (version 1) means none. */
const readMix = (m) => (m === undefined ? NO_MIX() : Array.isArray(m) && m.length === KINDS && m.every(inUnit) ? [...m] : null);
/** What the Mixer moved on an order, or null if broken. */
function readShift(s) {
  if (!isObject(s)) return null;
  const ok = SHIFTED.every((k) => typeof s[k] === 'number' && Math.abs(s[k]) <= 1.5);
  return ok ? Object.fromEntries(SHIFTED.map((k) => [k, s[k]])) : null;
}

/** One rating as stored, or null if it cannot be trusted. */
function readObservation(o) {
  if (!isObject(o) || !knownBrew(o.brewId) || !inUnit(o.reward) || !(inUnit(o.weight) && o.weight >= 0.01)) return null;
  const amounts = readMix(o.mix);
  if (!amounts) return null;
  return { brewId: o.brewId, suggested: o.suggested === true, ...readContext(o), songId: songKey(o.songId), mix: amounts, reward: o.reward, weight: o.weight };
}

function readState(state) {
  const known = isObject(state) && (state.version === 1 || state.version === VERSION) && Array.isArray(state.ratings);
  if (!known) return { ratings: [], tweaks: {} };
  const rows = state.version === 1 ? state.ratings.map((o) => (isObject(o) ? { ...o, mix: undefined } : o)) : state.ratings;
  return { ratings: rows.slice(-MAX_OBS).map(readObservation).filter(Boolean), tweaks: readTweaks(state.tweaks) };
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

  /** The Mixer's changes for this song, keeping only the kinds this listener is (probably) happy with. */
  function mixFor({ targets, profile, brewId, recipe }) {
    const full = mix({ targets, profile, brewId, recipe });
    if (!full.changes.length) return { ...full, explored: false };
    const { keep, expected } = pickChanges(model().mixWeights(), params.explore, params.mixTrust, normal);
    const proposed = full.changes.map((c) => CHANGE_KINDS.indexOf(c.because));
    const skip = proposed.filter((k) => !keep[k]).map((k) => CHANGE_KINDS[k]);
    const explored = proposed.some((k) => keep[k] !== expected[k]);
    return { ...(skip.length ? mix({ targets, profile, brewId, recipe, skip }) : full), explored };
  }

  return {
    choose({ context, baristaBrewId, songs, recentSongIds = [], targets = null }) {
      const shortlist = Array.isArray(songs) ? songs.filter((s) => songKey(s?.id)) : [];
      if (!shortlist.length) throw new TypeError('palate.choose needs at least one song');
      const ctx = readContext(context);
      const suggestion = knownBrew(baristaBrewId);
      const brew = pickBrew(model().brews(ctx, suggestion), params.explore, normal);
      const { brewId } = brew;
      const songId = pickSong(shortlist, recentSongIds);
      const personal = personalRecipe(tweaks[brewId], brewId);
      const profile = shortlist.find((s) => s.id === songId).profile;
      const mixed = mixFor({ targets, profile, brewId, recipe: personal });
      const amounts = NO_MIX();
      for (const c of mixed.changes) amounts[CHANGE_KINDS.indexOf(c.because)] = Math.round(amountOf(c) * 1000) / 1000;
      const shift = {
        speed: mixed.recipe.speed - personal.speed, tone: mixed.recipe.tone - personal.tone,
        drums: mixed.recipe.stems.drums - personal.stems.drums, vocals: mixed.recipe.stems.vocals - personal.stems.vocals,
      };
      return {
        songId, brewId, explored: brew.explored || mixed.explored,
        recipe: mixed.recipe,
        changes: mixed.changes,
        decision: { version: VERSION, ...ctx, brewId, suggested: brewId === suggestion, songId, mix: amounts, shift },
      };
    },

    learn({ decision, reward } = {}) {
      if (!isObject(decision) || (decision.version !== 1 && decision.version !== VERSION)) return;
      remember({ ...decision, mix: decision.version === 1 ? undefined : decision.mix, reward, weight: 1 });
    },

    /** decision (optional) = the order this was saved from, so the Mixer's changes for that song are not learnt as taste. */
    learnRecipe({ context, brewId, recipe, decision = null } = {}) {
      if (!knownBrew(brewId) || !isObject(recipe)) return;
      const fromOrder = isObject(decision) && decision.version === VERSION && decision.brewId === brewId;
      const shift = (fromOrder && readShift(decision.shift)) || {};
      tweaks = { ...tweaks, [brewId]: addSave(tweaks[brewId], brewId, recipe, shift) };
      // `suggested` is unknown here, so this says nothing about how good the Barista is.
      remember({ ...readContext(context), brewId, suggested: false, songId: null, reward: SAVE_REWARD, weight: SAVE_WEIGHT });
    },

    toJSON: () => structuredClone({ version: VERSION, ratings, tweaks }),
  };
}
