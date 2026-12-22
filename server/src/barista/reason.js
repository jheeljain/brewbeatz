import { BREWS, BREW_TRAITS, brewById, traitsOf } from '@brewbeatz/shared';

const LEAD = {
  calm: 'For a quiet moment', happy: 'For a good mood', sad: 'For a heavy day',
  energetic: 'For extra energy', focused: 'For concentrating', romantic: 'For a tender mood',
};
const list = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

/** One plain sentence about the brew that is really being served. */
export function reasonFor({ brewId, recipe, mood, explored }) {
  const brew = brewById(brewId);
  const article = /^[aeiou]/i.test(brew.name) ? 'an' : 'a';
  const lead = explored ? 'Something a little different today' : LEAD[mood];
  return `${lead}: ${article} ${brew.name}, ${list(traitsOf(brewId, recipe)) || 'mixed to your taste'}.`;
}

const spaced = (s) => ` ${s.toLowerCase().replace(/[^a-z]+/g, ' ').trim()} `;

/** The Barista's own sentence is kept only if it is still true of what the palate chose. */
export function servedReason({ understood, brewId, recipe, mood, explored }) {
  const own = understood.reason;
  const usable = own && !explored && brewId === understood.brewId && mood === understood.mood
    && traitsOf(brewId, recipe).length === BREW_TRAITS[brewId].length
    && !BREWS.some((b) => b.id !== brewId && spaced(own).includes(spaced(b.name)));
  return usable ? own : reasonFor({ brewId, recipe, mood, explored });
}
