// A personal offset per brew, learnt from saved tweaks and shrunk toward the brew's own recipe.
import { BREWS, LIMITS, STEMS, brewById, clampRecipe } from '@brewbeatz/shared';

const SHRINK = 3; // acts like three saves of the untouched recipe: 1 save moves 1/4 of the way, 3 half, 9 three quarters
const MAX_SAVES = 12; // older saves fade beyond this, so taste can keep changing

const KEYS = [...Object.keys(LIMITS), ...STEMS];
const get = (r, k) => (k in LIMITS ? r[k] : r.stems[k]);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Folds one saved recipe into a brew's tweak. A missing or broken setting counts as "left alone".
 * shift = what the Mixer changed on the order this was saved from ({ speed, tone, drums, vocals }), so only the
 * listener's own edits are learnt, not the changes made for that one song.
 */
export function addSave(tweak, brewId, recipe, shift = {}) {
  const base = brewById(brewId).recipe;
  const saved = clampRecipe(recipe);
  const n = Math.min((tweak?.n ?? 0) + 1, MAX_SAVES);
  const step = (old, now) => old + (now - old) / n;
  const mean = {};
  for (const k of KEYS) {
    const raw = k in LIMITS ? recipe[k] : recipe.stems?.[k];
    const moved = finite(shift[k]) ? shift[k] : 0;
    mean[k] = step(tweak?.mean[k] ?? 0, finite(raw) ? get(saved, k) - moved - get(base, k) : 0);
  }
  const flipped = typeof recipe.build === 'boolean' && recipe.build !== base.build;
  return { n, mean, flip: step(tweak?.flip ?? 0, flipped ? 1 : 0) };
}

/** The brew's recipe as this listener likes it. */
export function personalRecipe(tweak, brewId) {
  const base = brewById(brewId).recipe;
  if (!tweak) return clampRecipe(base);
  const pull = tweak.n / (tweak.n + SHRINK);
  const at = (k) => get(base, k) + pull * tweak.mean[k];
  return clampRecipe({
    ...Object.fromEntries(Object.keys(LIMITS).map((k) => [k, at(k)])),
    build: pull * tweak.flip > 0.5 ? !base.build : base.build,
    stems: Object.fromEntries(STEMS.map((s) => [s, at(s)])),
  });
}

/** Keeps only well-formed tweaks of known brews; returns a fresh copy. */
export function readTweaks(raw) {
  const out = {};
  if (!isObject(raw)) return out;
  for (const { id } of BREWS) {
    const t = Object.hasOwn(raw, id) ? raw[id] : null;
    if (!isObject(t) || !isObject(t.mean)) continue;
    const ok = Number.isInteger(t.n) && t.n >= 1 && t.n <= MAX_SAVES && t.flip >= 0 && t.flip <= 1 && finite(t.flip)
      && KEYS.every((k) => finite(t.mean[k]) && Math.abs(t.mean[k]) <= 2);
    if (ok) out[id] = { n: t.n, mean: Object.fromEntries(KEYS.map((k) => [k, t.mean[k]])), flip: t.flip };
  }
  return out;
}
