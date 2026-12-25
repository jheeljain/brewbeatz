import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { brewById, clampRecipe } from '@brewbeatz/shared';
import { CHANGE_KINDS } from '../../packages/palate/src/mixer.js';
import { forgetForTests, getUserId, newUuid } from '../src/lib/userId.js';
import { changesText, clock, safeLink, weatherText } from '../src/lib/format.js';
import { layerHeights, sameRecipe, toggleMute, withPart } from '../src/lib/mix.js';
import { explain, kindOf } from '../src/lib/api.js';

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('newUuid works without randomUUID', () => {
  const insecure = { getRandomValues: (a) => webcrypto.getRandomValues(a) };
  assert.match(newUuid(insecure), V4);
  assert.notEqual(newUuid(insecure), newUuid(insecure));
});

test('getUserId keeps a stored id, replaces a bad one, and survives blocked storage', () => {
  const box = new Map();
  const storage = () => ({ getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) });
  forgetForTests();
  const id = getUserId(storage);
  assert.match(id, V4);
  forgetForTests();
  assert.equal(getUserId(storage), id);
  box.set('brewbeatz.userId', 'nonsense');
  forgetForTests();
  assert.match(getUserId(storage), V4);
  forgetForTests();
  const blocked = () => { throw new Error('denied'); };
  assert.equal(getUserId(blocked), getUserId(blocked));
});

test('clock handles odd input', () => {
  assert.equal(clock(65.9), '1:05');
  assert.equal(clock(NaN), '0:00');
  assert.equal(clock(-3), '0:00');
});

test('safeLink only allows web links', () => {
  assert.equal(safeLink('https://example.com/a'), 'https://example.com/a');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', '/songs', '', null]) assert.equal(safeLink(bad), null);
});

test('weatherText', () => {
  assert.equal(weatherText({ weather: 'rain', tempC: 21.6 }), 'Rain, 22 °C');
  assert.equal(weatherText({ weather: 'snow', tempC: null }), 'Snow');
  assert.equal(weatherText({ weather: 'unknown', tempC: 3 }), null);
});

test('mute goes to 0 and back to the level before', () => {
  const start = withPart(brewById('latte').recipe, 'drums', 0.4);
  const muted = toggleMute(start, 'drums');
  assert.equal(muted.recipe.stems.drums, 0);
  assert.equal(toggleMute(muted.recipe, 'drums', muted.last).recipe.stems.drums, 0.4);
  assert.equal(toggleMute(brewById('decaf').recipe, 'vocals').recipe.stems.vocals, 1);
});

test('sameRecipe and layerHeights', () => {
  const latte = brewById('latte').recipe;
  assert.ok(sameRecipe(latte, clampRecipe(latte)));
  assert.ok(!sameRecipe(latte, { ...latte, build: true }));
  const full = layerHeights({ vocals: 1.5, drums: 1.5, bass: 1.5, other: 1.5 }, 300);
  assert.equal(full.reduce((a, b) => a + b), 300);
});

test('errors become plain words', () => {
  assert.equal(kindOf(429), 'busy');
  assert.equal(kindOf(502), 'down');
  assert.match(explain({ kind: 'offline' }, 'save this brew'), /^Couldn’t save this brew\./);
});

test('changesText says what was changed and why, for every kind of change', () => {
  const say = (...kinds) => changesText(kinds.map((because) => ({ because })));
  assert.equal(say('song-too-fast', 'song-too-intense', 'vocals-unwanted'),
    'This song is a little fast and lively for your mood, so we slowed it down, softened the drums and took the vocals out.');
  assert.equal(say('vocals-unwanted'), 'We took the vocals out to suit your mood.');
  for (const nothing of [[], undefined, null, [{ because: 'new-kind' }], [null]]) assert.equal(changesText(nothing), null);
  for (const kind of CHANGE_KINDS) assert.ok(say(kind), kind);
});
