// The Palate and the Mixer together: what a listener hears on each song, and what it learns from ratings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { brewById } from '@brewbeatz/shared';
import { createPalate } from '@brewbeatz/palate';
import { seeded } from '../simulator.mjs';

const profile = (tempo, vocals) => ({ version: 1, tempo, loudness: -15, brightness: 1800, vocals, drums: 2 });
const SUNG = [1, 2, 3, 4].map((i) => ({ id: `sung-${i}`, profile: profile(80, 0.9) }));
const INSTRUMENTAL = [1, 2, 3, 4].map((i) => ({ id: `instr-${i}`, profile: profile(80, 0.02) }));
const calm = { mood: 'calm', hour: 21, weather: 'clear' };
const noWords = { energy: 0.3, positivity: 0.5, focus: 0.4, space: 0.6, vocals: 0.1 }; // the Mixer will turn vocals off
const ask = (p, songs, over = {}) => p.choose({ context: calm, baristaBrewId: 'latte', songs, targets: noWords, ...over });
const removesVocals = (c) => c.changes.some((ch) => ch.because === 'vocals-unwanted');
const share = (state, check, songs, n = 300) => {
  let hits = 0;
  for (let i = 0; i < n; i++) hits += check(ask(createPalate({ state, rng: seeded(1000 + i) }), songs));
  return hits / n;
};

test('a new listener hears the Mixer\'s changes, and the decision records them', () => {
  assert.ok(share(undefined, removesVocals, SUNG.slice(0, 1)) >= 0.97);
  const c = ask(createPalate({ rng: seeded(1) }), SUNG.slice(0, 1));
  assert.equal(c.recipe.stems.vocals, 0);
  assert.equal(c.decision.mix[6], 1); // vocals-unwanted
  assert.ok(Math.abs(c.decision.shift.vocals + brewById('latte').recipe.stems.vocals) < 1e-9);
  // no targets or no profile: the brew plays as it is
  for (const over of [{ targets: null }, { songs: [{ id: 'x' }] }]) {
    const plain = ask(createPalate({ rng: seeded(1) }), SUNG.slice(0, 1), over);
    assert.deepEqual([plain.changes, plain.recipe], [[], brewById('latte').recipe]);
    assert.ok(plain.decision.mix.every((x) => x === 0));
  }
});

test('one bad rating on a changed song does not switch the change off', () => {
  const p = createPalate({ rng: seeded(2) });
  p.learn({ decision: ask(p, SUNG.slice(0, 1)).decision, reward: 0.25 });
  assert.ok(share(p.toJSON(), removesVocals, SUNG.slice(1, 2)) >= 0.75);
});

test('a listener who wants the vocals kept gets them, and that carries over to a song never rated', () => {
  const p = createPalate({ rng: seeded(3) });
  for (let i = 0; i < 8; i++) {
    const sung = ask(p, [SUNG[i % 3]]);
    p.learn({ decision: sung.decision, reward: removesVocals(sung) ? 0.25 : 1 });
    const instr = ask(p, [INSTRUMENTAL[i % 3]]);
    p.learn({ decision: instr.decision, reward: 1 });
  }
  const state = p.toJSON();
  assert.ok(share(state, removesVocals, [SUNG[3]]) < 0.2, 'new song keeps its vocals');
  assert.ok(share(state, (c) => c.brewId === 'latte', [SUNG[3]]) > 0.8, 'the brew itself is not blamed');
});

test('old version 1 state and orders still work and are kept', () => {
  const row = { brewId: 'latte', suggested: true, mood: 'calm', hour: 21, weather: 'clear', songId: 'a', reward: 0.25, weight: 1 };
  const tweak = { n: 1, flip: 0, mean: Object.fromEntries(['speed', 'reverb', 'tone', 'warmth', 'vocals', 'drums', 'bass', 'other'].map((k) => [k, 0])) };
  const p = createPalate({ state: { version: 1, ratings: [row, row], tweaks: { latte: tweak } }, rng: seeded(4) });
  const state = p.toJSON();
  assert.equal(state.version, 2);
  assert.equal(state.ratings.length, 2);
  assert.deepEqual(state.ratings[0].mix, Array(8).fill(0));
  assert.ok(state.tweaks.latte);
  p.learn({ decision: { version: 1, mood: 'calm', hour: 21, weather: 'clear', brewId: 'latte', suggested: true, songId: 'a' }, reward: 1 });
  assert.equal(p.toJSON().ratings.length, 3);
  ask(p, SUNG);
});

test('saving an order\'s recipe learns the listener\'s own edits, not the Mixer\'s change for that song', () => {
  const p = createPalate({ rng: seeded(5) });
  const c = ask(p, SUNG.slice(0, 1));
  const edited = structuredClone(c.recipe);
  edited.reverb = 0.6; // their own edit; the vocals stay off as served
  p.learnRecipe({ context: calm, brewId: 'latte', recipe: edited, decision: c.decision });
  const { mean } = p.toJSON().tweaks.latte;
  assert.ok(Math.abs(mean.vocals) < 1e-9, 'the Mixer turning vocals off is not learnt');
  assert.ok(Math.abs(mean.reverb - 0.4) < 1e-9);
  const q = createPalate({ rng: seeded(5) });
  q.learnRecipe({ context: calm, brewId: 'latte', recipe: edited }); // no order: relative to the brew
  assert.ok(q.toJSON().tweaks.latte.mean.vocals < -0.7);
});
