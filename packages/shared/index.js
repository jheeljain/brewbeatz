// The shared contract. Every part imports these names; nobody redefines them.

export const STEMS = ['vocals', 'drums', 'bass', 'other'];
export const MOODS = ['calm', 'happy', 'sad', 'energetic', 'focused', 'romantic'];
export const WEATHERS = ['clear', 'cloudy', 'rain', 'storm', 'snow', 'fog', 'unknown'];

/** [min, max, default] for each numeric recipe setting. */
export const LIMITS = {
  speed: [0.7, 1.3, 1],   // playback rate; pitch moves with it, like vinyl
  reverb: [0, 1, 0.1],    // wet amount
  tone: [0, 1, 0.8],      // 0 = dark (low-pass), 1 = fully open
  warmth: [0, 1, 0],      // gentle saturation
};
export const STEM_LIMITS = [0, 1.5, 1];

/**
 * @typedef {{speed:number, reverb:number, tone:number, warmth:number, build:boolean,
 *   stems:{vocals:number, drums:number, bass:number, other:number}}} Recipe
 * build = parts enter one after another (vocals first) instead of all together.
 */
export const BREWS = [
  { id: 'espresso', name: 'Espresso', note: 'Fast, bright and punchy',
    recipe: { speed: 1.12, reverb: 0.05, tone: 1, warmth: 0.25, build: false, stems: { vocals: 0.9, drums: 1.3, bass: 1.15, other: 0.9 } } },
  { id: 'cold-brew', name: 'Cold brew', note: 'Slow, deep and spacious',
    recipe: { speed: 0.82, reverb: 0.65, tone: 0.4, warmth: 0.1, build: false, stems: { vocals: 0.85, drums: 0.55, bass: 1.05, other: 1 } } },
  { id: 'pour-over', name: 'Pour-over', note: 'Builds up one part at a time',
    recipe: { speed: 0.97, reverb: 0.25, tone: 0.85, warmth: 0, build: true, stems: { vocals: 1.1, drums: 0.75, bass: 0.9, other: 0.9 } } },
  { id: 'latte', name: 'Latte', note: 'Warm, soft and lo-fi',
    recipe: { speed: 0.92, reverb: 0.2, tone: 0.5, warmth: 0.6, build: false, stems: { vocals: 0.8, drums: 0.7, bass: 1, other: 1.05 } } },
  { id: 'decaf', name: 'Decaf', note: 'No vocals, for concentrating',
    recipe: { speed: 0.95, reverb: 0.15, tone: 0.6, warmth: 0.2, build: false, stems: { vocals: 0, drums: 0.5, bass: 0.85, other: 1 } } },
];
export const brewById = (id) => BREWS.find((b) => b.id === id);

/** What each brew is known for, as [word, test on a Recipe]. A changed recipe should keep its brew's traits. */
export const BREW_TRAITS = {
  espresso: [['fast', (r) => r.speed > 1], ['bright', (r) => r.tone >= 0.8], ['punchy', (r) => r.stems.drums > 1]],
  'cold-brew': [['slow', (r) => r.speed < 0.95], ['deep', (r) => r.tone <= 0.6], ['spacious', (r) => r.reverb >= 0.4]],
  'pour-over': [['building up one part at a time', (r) => r.build]],
  latte: [['warm', (r) => r.warmth >= 0.35], ['soft', (r) => r.stems.drums < 1], ['lo-fi', (r) => r.tone <= 0.7]],
  decaf: [['with no vocals in the way', (r) => r.stems.vocals === 0]],
};
/** The words of the brew's traits that this recipe has. */
export const traitsOf = (brewId, recipe) => (BREW_TRAITS[brewId] ?? []).filter(([, holds]) => holds(recipe)).map(([word]) => word);

const clamp = (v, [lo, hi, dflt]) => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : dflt;
  return Math.min(hi, Math.max(lo, n));
};

/** Always returns a complete, in-range Recipe, whatever it is given. */
export function clampRecipe(r) {
  const src = r && typeof r === 'object' ? r : {};
  const stems = src.stems && typeof src.stems === 'object' ? src.stems : {};
  const out = { build: src.build === true, stems: {} };
  for (const k of Object.keys(LIMITS)) out[k] = clamp(src[k], LIMITS[k]);
  for (const s of STEMS) out.stems[s] = clamp(stems[s], STEM_LIMITS);
  return out;
}

/**
 * What the listener wants to hear, each 0..1, read from their message by the Barista.
 * energy = pace and punch, positivity = bright vs heavy, focus = help concentrating,
 * space = room and reverb, vocals = how much singing they want.
 * @typedef {{energy:number, positivity:number, focus:number, space:number, vocals:number}} Targets
 */
export const TARGETS = ['energy', 'positivity', 'focus', 'space', 'vocals'];

/** Always returns complete Targets in 0..1, rounded to 2 decimals; anything missing or invalid becomes 0.5. */
export function clampTargets(t) {
  const src = t && typeof t === 'object' ? t : {};
  const out = {};
  for (const k of TARGETS) out[k] = Math.round(clamp(src[k], [0, 1, 0.5]) * 100) / 100;
  return out;
}
