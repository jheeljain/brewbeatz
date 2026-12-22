// Simulated listeners. Written and frozen BEFORE the model was tuned; it shares no code with the model.
// Tastes live in the space of recipe settings (distance to a hidden ideal sound), not in the model's features.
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

export const GROUPS = ['agrees', 'partly', 'disagrees'];
export const ORDERS = 60;

/** Stand-in Barista: fixed rules from mood, with one weather rule. */
export function barista({ mood, weather }) {
  if (mood === 'happy' && ['rain', 'storm', 'snow'].includes(weather)) return 'latte';
  return { calm: 'cold-brew', happy: 'espresso', sad: 'latte', energetic: 'espresso', focused: 'decaf', romantic: 'pour-over' }[mood];
}

const position = ({ recipe: r }) => [
  (r.speed - 1) / 0.15, r.reverb / 0.3, r.tone / 0.25, r.warmth / 0.25, r.stems.drums / 0.3, r.stems.vocals / 0.4, r.build ? 1.5 : 0,
];
const POS = Object.fromEntries(BREWS.map((b) => [b.id, position(b)]));
const IDS = BREWS.map((b) => b.id);
const WIDTH = 1.8;

export const SONGS = Array.from({ length: 12 }, (_, i) => ({
  id: `song-${i}`, title: `Song ${i}`, artist: 'sim', licence: 'n/a', sourceUrl: '', bpm: 100, durationSec: 180,
  moods: [MOODS[i % 6], MOODS[(i * 5 + 2) % 6]],
  stems: Object.fromEntries(STEMS.map((s) => [s, `/songs/song-${i}/${s}.mp3`])),
}));

/** One listener: a hidden taste plus a fixed diary of orders, so every policy meets identical circumstances. */
export function makeListener(seed, group) {
  const r = seeded(seed);
  const house = pick(r, IDS);
  const ideal = {}; // mood -> null (Barista is right) or the listener's own favourite brew
  for (const mood of MOODS) {
    const agrees = group === 'agrees' || (group === 'partly' && r() < 0.5);
    const others = IDS.filter((id) => id !== barista({ mood, weather: 'clear' }));
    ideal[mood] = agrees ? null : r() < 0.6 && others.includes(house) ? house : pick(r, others);
  }
  const jitter = Object.fromEntries(MOODS.map((m) => [m, POS.latte.map(() => 0.25 * normal(r))]));
  const night = group !== 'agrees' && r() < 0.5 ? pick(r, ['cold-brew', 'latte', 'decaf']) : null;
  const floor = 0.25 + 0.06 * normal(r);
  const songTaste = Object.fromEntries(SONGS.map((s) => [s.id, 0.08 * normal(r)]));

  const value = (ctx, brewId) => {
    const target = POS[ideal[ctx.mood] ?? barista(ctx)];
    const pull = night && (ctx.hour >= 21 || ctx.hour < 6) ? 0.35 : 0;
    let d2 = 0;
    POS[brewId].forEach((v, i) => {
      const goal = target[i] + jitter[ctx.mood][i] + pull * ((night ? POS[night][i] : 0) - target[i]);
      d2 += (v - goal) ** 2;
    });
    return floor + 0.6 * Math.exp(-d2 / (2 * WIDTH ** 2));
  };

  const moodWeights = MOODS.map(() => -Math.log(1 - r())); // some moods common, some rare
  const usualHours = [pick(r, [7, 8, 9, 10]), pick(r, [14, 16, 18]), pick(r, [20, 22, 23])];
  let weather = pick(r, WEATHERS);
  const diary = Array.from({ length: ORDERS }, () => {
    if (r() < 0.3) weather = pick(r, WEATHERS);
    const ctx = { mood: weighted(r, MOODS, moodWeights), hour: (pick(r, usualHours) + Math.round(1.5 * normal(r)) + 24) % 24, weather };
    const fits = SONGS.filter((s) => s.moods.includes(ctx.mood)).map((s) => [r(), s]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    return { ctx, songs: fits.slice(0, 4), noise: 0.15 * normal(r), randomBrew: pick(r, IDS), rates: r() };
  });
  const rate = (step, brewId, songId) => { // what the app sees: 1..5 stars, as reward 0..1
    const v = value(step.ctx, brewId) + songTaste[songId] + step.noise;
    return Math.round(4 * Math.min(1, Math.max(0, v))) / 4;
  };
  return { group, diary, rate, value, bestBrew: (ctx) => IDS.reduce((a, b) => (value(ctx, b) > value(ctx, a) ? b : a)) };
}
