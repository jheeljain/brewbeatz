// Simulated listeners. Written and fixed BEFORE the model was tuned; it shares no code with the model or the Mixer.
// Version 2: listeners judge what they HEAR on each song (its tempo times the speed, its loudness and drums times the
// drum level, its brightness and the tone, its singing times the vocal level), not only the brew's settings.
import { BREWS, MOODS, STEMS, WEATHERS } from '@brewbeatz/shared';

export function seeded(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const normal = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const pick = (r, xs) => xs[Math.floor(r() * xs.length)];
const weighted = (r, xs, w) => {
  let u = r() * w.reduce((a, b) => a + b, 0);
  return xs[w.findIndex((v) => (u -= v) < 0)] ?? xs[0];
};
const clip = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

export const GROUPS = ['agrees', 'partly', 'disagrees'];
/** How a listener takes changes made for the song: wants what the message asked for, all but one thing, or only the brew. */
export const MIX_TASTES = ['fits', 'partly', 'ignores'];
export const ORDERS = 60;

/** Stand-in Barista: fixed rules from mood, with one weather rule. */
export function barista({ mood, weather }) {
  if (mood === 'happy' && ['rain', 'storm', 'snow'].includes(weather)) return 'latte';
  return { calm: 'cold-brew', happy: 'espresso', sad: 'latte', energetic: 'espresso', focused: 'decaf', romantic: 'pour-over' }[mood];
}
// Stand-in targets per mood (energy, positivity, focus, space, vocals); each order's message moves them a little.
const MOOD_TARGETS = {
  calm: [0.25, 0.55, 0.35, 0.7, 0.5], happy: [0.7, 0.85, 0.3, 0.4, 0.75], sad: [0.3, 0.25, 0.3, 0.6, 0.6],
  energetic: [0.9, 0.7, 0.3, 0.3, 0.7], focused: [0.35, 0.5, 0.85, 0.4, 0.15], romantic: [0.45, 0.7, 0.25, 0.55, 0.75],
};
const TARGET_KEYS = ['energy', 'positivity', 'focus', 'space', 'vocals'];

// Songs with measured-style profiles, fixed by their own seed. About a third have little or no singing.
export const SONGS = (() => {
  const r = seeded(42);
  return Array.from({ length: 12 }, (_, i) => ({
    id: `song-${i}`, title: `Song ${i}`, artist: 'sim', licence: 'n/a', sourceUrl: '', bpm: 100, durationSec: 180,
    moods: [MOODS[i % 6], MOODS[(i * 5 + 2) % 6]],
    stems: Object.fromEntries(STEMS.map((s) => [s, `/songs/song-${i}/${s}.mp3`])),
    profile: {
      version: 1, tempo: Math.round(60 + 90 * r()), loudness: Math.round(-22 + 13 * r()),
      brightness: Math.round(1000 * 2 ** (2 * r())), vocals: r() < 0.3 ? Math.round(15 * r()) / 100 : Math.round(50 + 50 * r()) / 100,
      drums: Math.round(5 + 50 * r()) / 10,
    },
  }));
})();

// What is heard: 4 dimensions that depend on the song, then reverb, warmth and build, which do not.
const MIXED = 4;
function heard(r, p) {
  return [
    (p.tempo * r.speed - 100) / 20,
    (0.5 * clip((p.loudness + 20) / 12) + 0.5 * clip(p.drums / 5) * r.stems.drums) / 0.15,
    (0.5 * clip(Math.log2(p.brightness / 1000) / 2) + 0.5 * r.tone) / 0.13,
    (p.vocals * r.stems.vocals) / 0.35,
    r.reverb / 0.3, r.warmth / 0.25, r.build ? 1.5 : 0,
  ];
}
/** What a listener who wants exactly what the message says would like to hear, in the 4 song dimensions. */
const fromMessage = (t) => [(60 + 90 * t.energy - 100) / 20, (0.05 + 0.9 * t.energy) / 0.15, ((t.positivity + t.energy) / 2) / 0.13, (0.9 * t.vocals) / 0.35];
const IDS = BREWS.map((b) => b.id);
const RECIPE = Object.fromEntries(BREWS.map((b) => [b.id, b.recipe]));
const WIDTH = 1.8;
const LEAN = 0.7; // how far a listener who follows the message moves from the brew's own sound towards it

/** One listener: a hidden taste plus a fixed diary of orders, so every policy meets identical circumstances. */
export function makeListener(seed, group, mixTaste = 'ignores') {
  const r = seeded(seed);
  const house = pick(r, IDS);
  const ideal = {}; // mood -> null (Barista is right) or the listener's own favourite brew
  for (const mood of MOODS) {
    const agrees = group === 'agrees' || (group === 'partly' && r() < 0.5);
    const others = IDS.filter((id) => id !== barista({ mood, weather: 'clear' }));
    ideal[mood] = agrees ? null : r() < 0.6 && others.includes(house) ? house : pick(r, others);
  }
  const jitter = Object.fromEntries(MOODS.map((m) => [m, Array.from({ length: 7 }, () => 0.25 * normal(r))]));
  const night = group !== 'agrees' && r() < 0.5 ? pick(r, ['cold-brew', 'latte', 'decaf']) : null;
  const floor = 0.25 + 0.06 * normal(r);
  const songTaste = Object.fromEntries(SONGS.map((s) => [s.id, 0.08 * normal(r)]));
  const stubborn = Math.floor(r() * MIXED); // for 'partly': the one thing they want left as the brew has it
  const lean = Array.from({ length: MIXED }, (_, d) => (mixTaste === 'fits' || (mixTaste === 'partly' && d !== stubborn) ? LEAN : 0));
  const profileOf = Object.fromEntries(SONGS.map((s) => [s.id, s.profile]));

  /** How much they enjoy `recipe` on `songId` for this order, before song taste and noise. */
  const value = (step, recipe, songId) => {
    const p = profileOf[songId];
    const brew = heard(RECIPE[ideal[step.ctx.mood] ?? barista(step.ctx)], p);
    const pull = night && (step.ctx.hour >= 21 || step.ctx.hour < 6) ? 0.35 : 0;
    const nightly = night ? heard(RECIPE[night], p) : brew;
    const wanted = fromMessage(step.targets);
    const got = heard(recipe, p);
    let d2 = 0;
    for (let i = 0; i < got.length; i++) {
      let goal = brew[i] + pull * (nightly[i] - brew[i]);
      if (i < MIXED) goal += lean[i] * (wanted[i] - goal);
      d2 += (got[i] - goal - jitter[step.ctx.mood][i]) ** 2;
    }
    return floor + 0.6 * Math.exp(-d2 / (2 * WIDTH ** 2));
  };

  const moodWeights = MOODS.map(() => -Math.log(1 - r())); // some moods common, some rare
  const usualHours = [pick(r, [7, 8, 9, 10]), pick(r, [14, 16, 18]), pick(r, [20, 22, 23])];
  let weather = pick(r, WEATHERS);
  const diary = Array.from({ length: ORDERS }, () => {
    if (r() < 0.3) weather = pick(r, WEATHERS);
    const ctx = { mood: weighted(r, MOODS, moodWeights), hour: (pick(r, usualHours) + Math.round(1.5 * normal(r)) + 24) % 24, weather };
    const targets = Object.fromEntries(TARGET_KEYS.map((k, i) => [k, Math.round(100 * clip(MOOD_TARGETS[ctx.mood][i] + 0.1 * normal(r))) / 100]));
    const fits = SONGS.filter((s) => s.moods.includes(ctx.mood)).map((s) => [r(), s]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    return { ctx, targets, songs: fits.slice(0, 4), noise: 0.15 * normal(r), randomBrew: pick(r, IDS), rates: r() };
  });
  const rate = (step, recipe, songId) => { // what the app sees: 1..5 stars, as reward 0..1
    const v = value(step, recipe, songId) + songTaste[songId] + step.noise;
    return Math.round(4 * Math.min(1, Math.max(0, v))) / 4;
  };
  return { group, mixTaste, diary, rate, value };
}
