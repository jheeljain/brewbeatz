import { STEMS, STEM_LIMITS, clampRecipe } from '@brewbeatz/shared';

export const PART_NAMES = { vocals: 'Vocals', drums: 'Drums', bass: 'Bass', other: 'Other instruments' };

/** How the parts sit in the glass, bottom first. */
export const POUR_ORDER = ['bass', 'drums', 'other', 'vocals'];

const near = (a, b) => Math.abs(a - b) < 0.001;

export function sameRecipe(a, b) {
  const x = clampRecipe(a);
  const y = clampRecipe(b);
  return x.build === y.build
    && ['speed', 'reverb', 'tone', 'warmth'].every((k) => near(x[k], y[k]))
    && STEMS.every((s) => near(x.stems[s], y.stems[s]));
}

export const withSetting = (recipe, key, value) => clampRecipe({ ...recipe, [key]: value });
export const withPart = (recipe, part, value) =>
  clampRecipe({ ...recipe, stems: { ...recipe.stems, [part]: value } });

/** Muted simply means the part is at 0. `last` holds the level to go back to. */
export function toggleMute(recipe, part, last = {}) {
  const now = recipe.stems[part];
  if (now > 0) return { recipe: withPart(recipe, part, 0), last: { ...last, [part]: now } };
  return { recipe: withPart(recipe, part, last[part] > 0 ? last[part] : STEM_LIMITS[2]), last };
}

/** Each part's share of the glass, bottom first: every part at its maximum fills it to the brim. */
export function layerHeights(stems, fullHeight) {
  return POUR_ORDER.map((part) => (stems[part] / STEM_LIMITS[1]) * (fullHeight / POUR_ORDER.length));
}
