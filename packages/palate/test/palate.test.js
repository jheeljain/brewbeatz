import test from 'node:test';
import assert from 'node:assert/strict';
import { BREWS, MOODS, WEATHERS, brewById, clampRecipe } from '@brewbeatz/shared';
import { createPalate } from '@brewbeatz/palate';
import { cholesky, forward } from '../src/linalg.js';
import { DEFAULTS, fit } from '../src/model.js';
import { seeded } from '../simulator.mjs';

const songs = ['a', 'b', 'c'].map((id) => ({ id }));
const calm = { mood: 'calm', hour: 9, weather: 'clear' };
const ask = (p, over = {}) => p.choose({ context: calm, baristaBrewId: 'cold-brew', songs, ...over });
const rate = (p, choice, reward) => p.learn({ decision: choice.decision, reward });
const json = (x) => JSON.parse(JSON.stringify(x));
/** Share of 200 seeded choices that satisfy `test`, from a saved state. */
const share = (p, check, over) => {
  const state = p.toJSON();
  let n = 0;
  for (let i = 0; i < 200; i++) n += check(ask(createPalate({ state, rng: seeded(i) }), over));
  return n / 200;
};

test('choose returns the contract shape and JSON-safe values', () => {
  const c = ask(createPalate({ rng: seeded(1) }));
  assert.deepEqual(Object.keys(c).sort(), ['brewId', 'changes', 'decision', 'explored', 'recipe', 'songId']);
  assert.ok(brewById(c.brewId));
  assert.equal(typeof c.explored, 'boolean');
  assert.deepEqual(c.recipe, clampRecipe(c.recipe));
  assert.deepEqual(json(c), c);
});

test('a new user gets the Barista brew at least 90% of the time in every mood, hour, weather and suggestion', () => {
  let seed = 0;
  for (const mood of MOODS) for (let hour = 0; hour < 24; hour++) for (const weather of WEATHERS) for (const { id } of BREWS) {
    const p = createPalate({ rng: seeded(seed++) });
    let hits = 0;
    for (let i = 0; i < 200; i++) hits += ask(p, { context: { mood, hour, weather }, baristaBrewId: id }).brewId === id;
    assert.ok(hits >= 180, `${mood}/${hour}/${weather}/${id}: ${hits}/200`);
  }
});

test('a listener who dislikes the Barista brew and loves another gets it within 15 orders', () => {
  const needed = [];
  for (let seed = 0; seed < 100; seed++) {
    const p = createPalate({ rng: seeded(seed) });
    let streak = 0;
    let n = 0;
    while (streak < 3 && n < 60) {
      const c = ask(p);
      rate(p, c, c.brewId === 'latte' ? 1 : 0.25);
      streak = c.brewId === 'latte' ? streak + 1 : 0;
      n++;
    }
    needed.push(n);
  }
  needed.sort((a, b) => a - b);
  assert.ok(needed[50] <= 15, `median ${needed[50]}`);
  assert.ok(needed[90] <= 25, `90th percentile ${needed[90]}`);
});

test('one bad rating does not overturn the Barista, and good ratings keep it', () => {
  const once = createPalate({ rng: seeded(1) });
  rate(once, ask(once), 0.25);
  assert.ok(share(once, (c) => c.brewId === 'cold-brew') >= 0.7);
  const happy = createPalate({ rng: seeded(1) });
  for (let i = 0; i < 20; i++) rate(happy, ask(happy), 1);
  assert.ok(share(happy, (c) => c.brewId === 'cold-brew') >= 0.98);
});

test('taste learnt in one mood does not take over another', () => {
  const p = createPalate({ rng: seeded(3) });
  const energetic = { context: { ...calm, mood: 'energetic' }, baristaBrewId: 'espresso' };
  for (let i = 0; i < 25; i++) {
    const c = ask(p);
    rate(p, c, c.brewId === 'latte' ? 1 : 0.25);
    rate(p, ask(p, energetic), 1);
  }
  assert.ok(share(p, (c) => c.brewId === 'latte') > 0.9);
  assert.ok(share(p, (c) => c.brewId === 'espresso', energetic) > 0.9);
});

test('explored is true exactly when the brew is not the best expected one', () => {
  const p = createPalate({ rng: seeded(4) });
  for (let i = 0; i < 4; i++) rate(p, ask(p), 0.25);
  const state = p.toJSON();
  const { mean } = fit(state.ratings, DEFAULTS).brews(calm, 'cold-brew');
  const expected = Object.fromEntries(BREWS.map((b, i) => [b.id, mean[i]]));
  let explored = 0;
  for (let i = 0; i < 500; i++) {
    const c = ask(createPalate({ state, rng: seeded(i) }));
    assert.equal(c.explored, expected[c.brewId] < Math.max(...mean)); // brews tied for best are not exploring
    explored += c.explored;
  }
  assert.ok(explored > 0);
});

test('songs: Barista order first, recent ones avoided unless there is nothing else, favourites learnt', () => {
  const p = createPalate({ rng: seeded(5) });
  assert.equal(ask(p).songId, 'a');
  assert.equal(ask(p, { recentSongIds: ['a'] }).songId, 'b');
  assert.ok(['a', 'b', 'c'].includes(ask(p, { recentSongIds: ['a', 'b', 'c'] }).songId));
  for (let i = 0; i < 6; i++) {
    rate(p, ask(p, { songs: [{ id: 'a' }] }), 0.25);
    rate(p, ask(p, { songs: [{ id: 'c' }] }), 1);
  }
  assert.equal(ask(p).songId, 'c');
  assert.equal(ask(p, { recentSongIds: ['c'] }).songId, 'b');
  assert.throws(() => ask(p, { songs: [] }), TypeError);
});

test('saved tweaks move the recipe gradually, for that brew only', () => {
  const p = createPalate({ rng: () => 0 });
  const base = brewById('cold-brew').recipe;
  const saved = { ...base, reverb: 0.05, build: true, stems: { ...base.stems, vocals: 0.25 } };
  const after = [];
  for (let i = 1; i <= 12; i++) {
    p.learnRecipe({ context: calm, brewId: 'cold-brew', recipe: saved });
    after[i] = ask(p).recipe;
  }
  assert.ok(Math.abs(after[1].reverb - 0.5) < 1e-9, 'one save moves a quarter of the way');
  assert.ok(after[12].reverb < 0.2 && after[12].reverb > 0.05);
  assert.ok(after[12].stems.vocals < 0.4);
  assert.equal(after[2].build, false);
  assert.equal(after[12].build, true);
  assert.ok(Math.abs(after[12].speed - base.speed) < 1e-9);
  const other = ask(createPalate({ state: p.toJSON(), rng: () => 0 }), { context: { ...calm, mood: 'energetic' }, baristaBrewId: 'espresso' });
  assert.equal(other.brewId, 'espresso');
  assert.deepEqual(other.recipe, clampRecipe(brewById('espresso').recipe));
});

test('a saved tweak is mild evidence: no takeover alone, but it tips the choice once the Barista disappoints', () => {
  const recipe = brewById('latte').recipe;
  const latteShare = (saves, badRatings) => {
    const p = createPalate({ rng: seeded(1) });
    const { decision } = ask(p);
    for (let i = 0; i < badRatings; i++) p.learn({ decision, reward: 0.25 });
    for (let i = 0; i < saves; i++) p.learnRecipe({ context: calm, brewId: 'latte', recipe });
    return share(p, (c) => c.brewId === 'latte');
  };
  assert.ok(latteShare(1, 0) < 0.05);
  assert.ok(latteShare(3, 2) > latteShare(0, 2) + 0.2, `${latteShare(3, 2)} vs ${latteShare(0, 2)}`);
  // a context with only a mood is what POST /api/recipes may supply
  const p = createPalate({ rng: seeded(1) });
  p.learnRecipe({ context: { mood: 'calm' }, brewId: 'latte', recipe });
  assert.equal(p.toJSON().ratings.length, 1);
});

test('state round-trips through JSON, is a copy, and gives identical choices', () => {
  const p = createPalate({ rng: seeded(6) });
  for (let i = 0; i < 20; i++) rate(p, ask(p), (i % 5) / 4);
  p.learnRecipe({ context: calm, brewId: 'latte', recipe: brewById('decaf').recipe });
  const state = json(p.toJSON());
  assert.deepEqual(state, p.toJSON());
  const [x, y] = [p.toJSON(), state].map((s) => createPalate({ state: s, rng: seeded(9) }));
  for (let i = 0; i < 10; i++) assert.deepEqual(ask(x), ask(y));
  p.toJSON().ratings.length = 0;
  assert.equal(p.toJSON().ratings.length, 21);
});

test('state stays bounded and choices stay fast', () => {
  const p = createPalate({ rng: seeded(7) });
  const decision = ask(p).decision;
  for (let i = 0; i < 5000; i++) p.learn({ decision: { ...decision, songId: `s${i}` }, reward: 1 });
  for (let i = 0; i < 500; i++) p.learnRecipe({ context: calm, brewId: 'latte', recipe: brewById('espresso').recipe });
  assert.equal(p.toJSON().ratings.length, 150);
  assert.ok(JSON.stringify(p.toJSON()).length < 40_000);
  const t = performance.now();
  ask(p);
  assert.ok(performance.now() - t < 250);
});

test('corrupt state never throws; broken rows are dropped and good ones kept', () => {
  const p = createPalate({ rng: seeded(8) });
  rate(p, ask(p), 1);
  const good = p.toJSON();
  const row = good.ratings[0];
  const fresh = { version: 2, ratings: [], tweaks: {} };
  for (const bad of [null, undefined, 0, 'x', [], {}, { ...good, version: 99 }, { ...good, ratings: 'x' }]) {
    assert.deepEqual(createPalate({ state: bad }).toJSON(), fresh);
  }
  const broken = [null, 7, [], {}, { ...row, mix: [1] }, { ...row, mix: Array(8).fill(2) }, { ...row, reward: NaN }, { ...row, reward: 1e300 }, { ...row, weight: 0 }, { ...row, weight: 1e-300 }, { ...row, brewId: '__proto__' }];
  const mixed = createPalate({ rng: seeded(1), state: { version: 2, ratings: [...broken, row], tweaks: { latte: { n: 1e9 }, decaf: { n: 2, flip: 0, mean: { speed: 'x' } }, __proto__: {} } } });
  assert.deepEqual(mixed.toJSON(), good);
  ask(mixed);
});

test('learn and learnRecipe ignore bad input and leave state untouched', () => {
  const p = createPalate({ rng: seeded(9) });
  const { decision } = ask(p);
  const before = p.toJSON();
  for (const reward of [NaN, Infinity, -0.1, 1.1, '1', null, undefined]) p.learn({ decision, reward });
  for (const d of [null, undefined, 'x', [], {}, { ...decision, version: 3 }, { ...decision, brewId: 'mocha' }, { ...decision, mix: [2] }]) p.learn({ decision: d, reward: 1 });
  p.learn();
  p.learnRecipe();
  p.learnRecipe({ context: calm, brewId: 'mocha', recipe: {} });
  p.learnRecipe({ context: calm, brewId: 'latte', recipe: null });
  assert.deepEqual(p.toJSON(), before);

  p.learnRecipe({ context: null, brewId: 'latte', recipe: { speed: NaN, reverb: 'x', stems: null } });
  const latte = p.toJSON().tweaks.latte;
  assert.ok(Object.values(latte.mean).every((v) => v === 0), 'broken settings count as unchanged');
});

test('unknown context, unknown Barista brew and vanished songs still work', () => {
  const p = createPalate({ rng: seeded(10) });
  for (const context of [null, undefined, {}, { mood: 'grumpy', hour: 99, weather: 'lava' }, { mood: 'calm', hour: NaN }]) {
    assert.equal(ask(p, { context }).brewId, 'cold-brew');
  }
  const c = ask(p, { baristaBrewId: 'mocha' });
  assert.ok(brewById(c.brewId));
  p.learn({ decision: { ...c.decision, songId: 'deleted-song' }, reward: 0.5 });
  assert.ok(songs.some((s) => s.id === ask(p).songId));
});

test('numerics: identical and contradictory ratings, singular matrices', () => {
  const p = createPalate({ rng: seeded(11) });
  const { decision } = ask(p);
  for (let i = 0; i < 150; i++) p.learn({ decision, reward: i % 2 });
  const c = ask(p);
  assert.ok(brewById(c.brewId));
  assert.ok(Object.values(c.recipe.stems).every(Number.isFinite));
  const singular = cholesky([[1, 1, 1], [1, 1, 1], [1, 1, 1]]);
  assert.ok([...singular.flat(), ...forward(singular, [1, 1, 1])].every(Number.isFinite));
  assert.ok(cholesky([[0, 0], [0, -1]]).flat().every((v) => v === 0));
});
