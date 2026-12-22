// The Mixer: what the listener wants (targets) + what the song is (profile) + the brew's recipe -> the recipe to play.
// It changes only what this song needs, by bounded amounts, and never takes away what makes the brew that brew.
import { TARGETS, brewById, clampRecipe, traitsOf } from '@brewbeatz/shared';

/** How far the Mixer may move each setting from the brew's recipe. Reverb, warmth and build are never touched. */
export const MIX_BOUNDS = { speed: 0.12, tone: 0.15, drums: 0.3 };
/** Every kind of change, in a fixed order: the Palate learns one weight for each. */
export const CHANGE_KINDS = ['song-too-fast', 'song-too-slow', 'song-too-intense', 'song-too-gentle',
  'song-too-bright', 'song-too-dark', 'vocals-unwanted', 'vocals-wanted'];
const GAP = { tempo: 0.05, intensity: 0.2, brightness: 0.15 }; // differences smaller than these are left alone

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const clip = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const round = (v) => Math.round(v * 100) / 100;
const tidy = (v) => Math.round(v * 1e6) / 1e6; // 0.95 - 0.06 is 0.8899999999999999 in floating point
const usableTargets = (t) => t && typeof t === 'object' && TARGETS.every((k) => finite(t[k]) && t[k] >= 0 && t[k] <= 1);
const usableProfile = (p) => p && typeof p === 'object' && (p.tempo === null || finite(p.tempo))
  && ['loudness', 'brightness', 'vocals', 'drums'].every((k) => finite(p[k]));

/** How loud and busy the song is, 0..1: level from -20 to -8 dB, drums from 0 to 5 hits a second. */
export const intensityOf = (p) => 0.5 * clip((p.loudness + 20) / 12) + 0.5 * clip(p.drums / 5);
/** How bright the song is, 0..1: spectral centroid from 1 kHz to 4 kHz on a log scale. */
export const brightnessOf = (p) => clip(Math.log2(Math.max(p.brightness, 1) / 1000) / 2);
/** The tempo range that suits an energy level: about 58-99 BPM when tired, 68-123 in between, 120-175 when energetic. */
export const tempoRange = (energy) => [55 + 65 * energy ** 2, 80 + 95 * energy];

/**
 * @typedef {{ setting:'speed'|'tone'|'drums'|'vocals', from:number, to:number,
 *   because:'song-too-fast'|'song-too-slow'|'song-too-intense'|'song-too-gentle'|'song-too-bright'|'song-too-dark'|'vocals-unwanted'|'vocals-wanted' }} Change
 */

/** The wanted value for each setting, before the brew's traits are checked. */
function proposals(t, p, base) {
  const out = [];
  if (p.tempo && p.tempo > 0) {
    const played = p.tempo * base.speed;
    const [lo, hi] = tempoRange(t.energy);
    const want = clip(played, lo, hi);
    if (Math.abs(want / played - 1) > GAP.tempo) {
      out.push(['speed', base.speed + clip(base.speed * (want / played - 1), -MIX_BOUNDS.speed, MIX_BOUNDS.speed),
        want < played ? 'song-too-fast' : 'song-too-slow']);
    }
  }
  if (p.drums > 0) {
    const gap = intensityOf(p) - t.energy;
    let delta = Math.abs(gap) > GAP.intensity ? -0.6 * gap : 0;
    if (t.focus > 0.6 && p.drums > 3) delta -= 0.1; // busy drums get in the way of concentrating
    delta = clip(delta, -MIX_BOUNDS.drums, MIX_BOUNDS.drums);
    if (Math.abs(delta) >= 0.05) out.push(['drums', base.stems.drums + delta, delta < 0 ? 'song-too-intense' : 'song-too-gentle']);
  }
  const gap = brightnessOf(p) - (t.positivity + t.energy) / 2;
  if (Math.abs(gap) > GAP.brightness) {
    out.push(['tone', base.tone - clip(0.5 * gap, -MIX_BOUNDS.tone, MIX_BOUNDS.tone), gap > 0 ? 'song-too-bright' : 'song-too-dark']);
  }
  if (base.stems.vocals > 0 && p.vocals > 0.05 && t.vocals < 0.25) out.push(['vocals', 0, 'vocals-unwanted']);
  else if (base.stems.vocals > 0 && base.stems.vocals < 1 && p.vocals >= 0.3 && t.vocals > 0.7) {
    out.push(['vocals', Math.min(1, base.stems.vocals + 0.15), 'vocals-wanted']);
  }
  return out;
}

/** How big a change is, 0..1: a share of its bound, and 1 for any change to the vocals. */
export const amountOf = (c) => (c.setting === 'vocals' ? 1 : Math.min(1, Math.abs(c.to - c.from) / MIX_BOUNDS[c.setting]));

const read = (r, k) => (k in r.stems ? r.stems[k] : r[k]);
const write = (r, k, v) => { if (k in r.stems) r.stems[k] = v; else r[k] = v; };

/**
 * mix({ targets, profile, brewId, recipe, skip? }) -> { recipe, changes: Change[] }
 * skip = kinds of change (CHANGE_KINDS) not to make.
 * recipe is the brew's recipe as this listener likes it (the Palate's choice). Without usable targets or a
 * profile, the recipe comes back unchanged. Each change is kept only as far as the brew keeps its traits.
 */
export function mix({ targets, profile, brewId, recipe, skip = [] }) {
  const base = clampRecipe(recipe);
  if (!usableTargets(targets) || !usableProfile(profile) || !brewById(brewId)) return { recipe: base, changes: [] };
  const keep = traitsOf(brewId, base);
  const holds = (r) => keep.every((w) => traitsOf(brewId, r).includes(w));
  const out = structuredClone(base);
  const changes = [];
  for (const [setting, wanted, because] of proposals(targets, profile, base)) {
    if (skip.includes(because)) continue;
    const from = read(base, setting);
    for (const share of [1, 0.75, 0.5, 0.25]) { // back off until the brew is still itself
      const trial = structuredClone(out);
      write(trial, setting, tidy(from + round(share * (wanted - from)))); // round the step, so bounds hold
      const to = read(clampRecipe(trial), setting);
      if (Math.abs(to - from) < 0.01 || !holds(clampRecipe(trial))) continue;
      write(out, setting, to);
      changes.push({ setting, from, to, because });
      break;
    }
  }
  return { recipe: clampRecipe(out), changes };
}
