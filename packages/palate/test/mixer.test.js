import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BREWS, STEMS, brewById, clampRecipe, traitsOf } from '@brewbeatz/shared';
import { MIX_BOUNDS, mix } from '../index.js';

// Measured from the real placeholder songs (web/public/songs/songs.json).
const FAST_LOUD = { version: 1, tempo: 128.4, loudness: -13.3, brightness: 1600, vocals: 0.9, drums: 3.55 }; // Copper Circuits
const SLOW_QUIET = { version: 1, tempo: 71.9, loudness: -15.9, brightness: 2080, vocals: 0.94, drums: 1.93 }; // Porchlight Hours
// What the Barista gives "bahut thak gaya, need to finish an assignment".
const TIRED_TASK = { energy: 0.2, positivity: 0.5, focus: 0.95, space: 0.45, vocals: 0 };

const recipeOf = (id) => structuredClone(brewById(id).recipe);
const mixed = (targets, profile, brewId = 'decaf', recipe = recipeOf(brewId)) => mix({ targets, profile, brewId, recipe });
const played = (profile, r) => profile.tempo * r.speed;

test('tired with a task: a fast loud song is slowed and softened, a slow quiet one keeps its speed, both lose vocals', () => {
  for (const brewId of ['decaf', 'latte', 'pour-over']) {
    const fast = mixed(TIRED_TASK, FAST_LOUD, brewId);
    const slow = mixed(TIRED_TASK, SLOW_QUIET, brewId);
    const base = recipeOf(brewId);
    assert.ok(fast.recipe.speed < base.speed, `${brewId}: fast song slowed`);
    assert.ok(played(FAST_LOUD, fast.recipe) < played(FAST_LOUD, base));
    assert.ok(fast.recipe.stems.drums < base.stems.drums, `${brewId}: fast song softened`);
    assert.equal(slow.recipe.speed, base.speed, `${brewId}: slow song keeps its speed`);
    assert.equal(fast.recipe.stems.vocals, 0);
    assert.equal(slow.recipe.stems.vocals, 0);
  }
  const { changes } = mixed(TIRED_TASK, FAST_LOUD);
  assert.deepEqual(changes.map((c) => [c.setting, c.because]).filter(([s]) => s !== 'tone'),
    [['speed', 'song-too-fast'], ['drums', 'song-too-intense']]); // Decaf has no vocals to take away
  assert.ok(mixed(TIRED_TASK, FAST_LOUD, 'latte').changes.some((c) => c.setting === 'vocals' && c.because === 'vocals-unwanted'));
});

test('a song that already fits is left alone', () => {
  const fits = { energy: 0.35, positivity: 0.6, focus: 0.3, space: 0.5, vocals: 0.6 };
  const r = mixed(fits, SLOW_QUIET, 'pour-over');
  assert.deepEqual(r, { recipe: recipeOf('pour-over'), changes: [] });
});

test('without targets or a profile, the recipe plays as it is', () => {
  const tweaked = recipeOf('latte');
  tweaked.speed = 0.88;
  for (const [targets, profile] of [[null, FAST_LOUD], [TIRED_TASK, undefined], [TIRED_TASK, { version: 1 }], [{ energy: 0.2 }, FAST_LOUD]]) {
    assert.deepEqual(mix({ targets, profile, brewId: 'latte', recipe: tweaked }), { recipe: clampRecipe(tweaked), changes: [] });
  }
  assert.equal(mixed(TIRED_TASK, { ...FAST_LOUD, tempo: null }).recipe.speed, recipeOf('decaf').speed); // no drums, no tempo
});

test('wanting energy speeds a slow song up, but an Espresso stays an Espresso', () => {
  const hype = { energy: 1, positivity: 0.8, focus: 0.2, space: 0.3, vocals: 0.8 };
  const r = mixed(hype, SLOW_QUIET, 'espresso');
  assert.ok(r.recipe.speed > recipeOf('espresso').speed);
  const calm = { energy: 0, positivity: 0.3, focus: 0.3, space: 0.8, vocals: 0.5 };
  const slowed = mixed(calm, FAST_LOUD, 'espresso').recipe;
  assert.deepEqual(traitsOf('espresso', slowed), ['fast', 'bright', 'punchy']);
  assert.ok(slowed.speed > 1 && slowed.speed < recipeOf('espresso').speed);
});

test('every mix stays in range, within bounds, and keeps its brew', () => {
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const between = (lo, hi) => lo + (hi - lo) * rand();
  let changed = 0;
  for (let i = 0; i < 3000; i += 1) {
    const brew = BREWS[i % BREWS.length];
    const base = clampRecipe({
      ...brew.recipe, speed: brew.recipe.speed + between(-0.1, 0.1), tone: brew.recipe.tone + between(-0.2, 0.2),
      stems: Object.fromEntries(STEMS.map((s) => [s, brew.recipe.stems[s] === 0 ? 0 : brew.recipe.stems[s] + between(-0.3, 0.3)])),
    });
    const targets = { energy: rand(), positivity: rand(), focus: rand(), space: rand(), vocals: rand() };
    const profile = {
      version: 1, tempo: rand() < 0.1 ? null : between(55, 180), loudness: between(-30, -5),
      brightness: between(400, 6000), vocals: rand(), drums: between(0, 8),
    };
    const { recipe, changes } = mix({ targets, profile, brewId: brew.id, recipe: base });
    assert.deepEqual(recipe, clampRecipe(recipe));
    for (const k of ['speed', 'tone']) assert.ok(Math.abs(recipe[k] - base[k]) <= MIX_BOUNDS[k] + 1e-6, k);
    assert.ok(Math.abs(recipe.stems.drums - base.stems.drums) <= MIX_BOUNDS.drums + 1e-6);
    assert.deepEqual([recipe.reverb, recipe.warmth, recipe.build, recipe.stems.bass, recipe.stems.other],
      [base.reverb, base.warmth, base.build, base.stems.bass, base.stems.other]);
    for (const trait of traitsOf(brew.id, base)) assert.ok(traitsOf(brew.id, recipe).includes(trait), `${brew.id} lost ${trait}`);
    if (base.stems.vocals === 0) assert.equal(recipe.stems.vocals, 0);
    for (const c of changes) assert.notEqual(c.from, c.to);
    changed += changes.length > 0;
  }
  assert.ok(changed > 1500, 'most random songs need something');
});
