import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { BREWS, brewById, clampRecipe, clampTargets } from '@brewbeatz/shared';
import { createPalate } from '@brewbeatz/palate';
import { createMongoStorage } from '../src/storage/mongo.js';
import { fakeDb } from './fake-mongo.js';
import { SONGS, recipe, start, tempDir } from './helpers.js';

const isError = (res, status, code) => {
  assert.equal(res.status, status, res.text);
  assert.equal(typeof res.json?.error?.message, 'string');
  if (code) assert.equal(res.json.error.code, code);
};

test('health, songs and weather', async (t) => {
  const { call, user } = await start(t);
  assert.deepEqual((await call('GET', '/api/health')).json, { ok: true, storage: 'file', barista: 'rules' });
  assert.deepEqual((await call('GET', '/api/songs')).json, { songs: SONGS });
  assert.deepEqual((await call('GET', '/api/weather?lat=28.45&lon=77.03', { user })).json, { weather: 'rain', tempC: 21 });
  for (const q of ['', '?lat=1', '?lat=91&lon=0', '?lat=0&lon=181', '?lat=a&lon=0', '?lat=&lon=', '?lat=1&lat=2&lon=3']) {
    isError(await call('GET', `/api/weather${q}`, { user }), 400);
  }
});

test('coordinates are rounded before they leave the route', async (t) => {
  let seen;
  const { call, user } = await start(t, { weather: { current: async (c) => { seen = c; return { weather: 'clear', tempC: null }; } } });
  await call('GET', '/api/weather?lat=28.4595&lon=-0.0266', { user });
  assert.deepEqual(seen, { lat: 28.5, lon: 0 });
});

test('an order comes back complete', async (t) => {
  const { call, user } = await start(t);
  const res = await call('POST', '/api/orders', { user, body: { text: 'thak gaya yaar', hour: 23, weather: 'rain' } });
  assert.equal(res.status, 201);
  const { order } = res.json;
  assert.deepEqual(Object.keys(order).sort(), ['barista', 'brewId', 'changes', 'explored', 'id', 'mood', 'reason', 'recipe', 'song', 'targets']);
  assert.deepEqual(order.changes, []); // these test songs have no profile
  assert.deepEqual(order.targets, clampTargets(order.targets));
  assert.ok(order.targets.energy < 0.3);
  assert.equal(order.mood, 'calm');
  assert.equal(order.barista, 'rules');
  assert.deepEqual(order.recipe, clampRecipe(order.recipe));
  assert.ok(order.reason.includes(BREWS.find((b) => b.id === order.brewId).name));
  assert.ok(SONGS.some((s) => s.id === order.song.id));
});

test('the Mixer fits the same order to each song', async (t) => {
  const song = (id, profile) => ({ ...SONGS[4], id, moods: ['focused'], profile });
  const fast = song('fast-loud', { version: 1, tempo: 128.4, loudness: -13.3, brightness: 1600, vocals: 0.9, drums: 3.55 });
  const slow = song('slow-quiet', { version: 1, tempo: 71.9, loudness: -15.9, brightness: 2080, vocals: 0.94, drums: 1.93 });
  const { call, user } = await start(t, { songs: { list: async () => [fast, slow] } });
  const seen = {};
  for (let i = 0; i < 2; i += 1) {
    const { order } = (await call('POST', '/api/orders', { user, body: { text: 'bahut thak gaya, need to finish an assignment', hour: 23, weather: 'clear' } })).json;
    seen[order.song.id] = order;
  }
  const brewSpeed = (o) => brewById(o.brewId).recipe.speed;
  assert.ok(seen['fast-loud'].recipe.speed < brewSpeed(seen['fast-loud']), 'the fast song is slowed');
  assert.equal(seen['slow-quiet'].recipe.speed, brewSpeed(seen['slow-quiet']), 'the slow song keeps its speed');
  for (const o of Object.values(seen)) assert.equal(o.recipe.stems.vocals, 0);
  assert.ok(seen['fast-loud'].changes.some((c) => c.setting === 'speed' && c.because === 'song-too-fast'));
});

test('a recipe saved from an order teaches only the listener\'s own edits', async (t) => {
  const sung = { ...SONGS[2], id: 'sung', moods: ['sad'], profile: { version: 1, tempo: 80, loudness: -15, brightness: 1800, vocals: 0.9, drums: 2 } };
  const targets = { energy: 0.3, positivity: 0.3, focus: 0.3, space: 0.6, vocals: 0.1 };
  const barista = { kind: 'gemini', understand: async () => ({ mood: 'sad', brewId: 'latte', reason: null, targets, source: 'gemini' }) };
  const { call, user, storage } = await start(t, { barista, songs: { list: async () => [sung] } });
  const { order } = (await call('POST', '/api/orders', { user, body: { text: 'sad, no singing', hour: 14, weather: 'clear' } })).json;
  assert.ok(order.changes.some((c) => c.because === 'vocals-unwanted'), JSON.stringify(order.changes));
  const recipe = { ...order.recipe, reverb: Math.min(1, order.recipe.reverb + 0.2) };
  const body = { name: 'mine', songId: 'sung', brewId: order.brewId, recipe, mood: 'sad', hour: 14, weather: 'clear' };
  assert.equal((await call('POST', '/api/recipes', { user, body: { ...body, orderId: order.id } })).status, 201);
  const tweak = (await storage.getPalate(user)).tweaks[order.brewId];
  assert.ok(Math.abs(tweak.mean.vocals) < 1e-9 && tweak.mean.reverb > 0.19);
  isError(await call('POST', '/api/recipes', { user, body: { ...body, orderId: 'nope' } }), 400, 'invalid_request');
  assert.equal((await call('POST', '/api/recipes', { user, body: { ...body, name: 'b', orderId: randomUUID() } })).status, 201); // unknown order: relative to the brew
});

test('bad requests are refused', async (t) => {
  const { call, user } = await start(t);
  const good = { mood: 'calm', hour: 1, weather: 'rain' };
  for (const change of [
    { mood: undefined }, { mood: 'angry' }, { mood: undefined, text: '   ' }, { text: 5 }, { text: 'x'.repeat(201) },
    { hour: 24 }, { hour: '1' }, { hour: 1.5 }, { hour: undefined }, { weather: 'hail' }, { weather: undefined },
  ]) isError(await call('POST', '/api/orders', { user, body: { ...good, ...change } }), 400, 'invalid_request');
  for (const u of [undefined, 'me', `${user}x`]) isError(await call('POST', '/api/orders', { user: u, body: good }), 400, 'invalid_user');
  isError(await call('POST', '/api/orders', { user, raw: '{"mood":' }), 400, 'invalid_json');
  isError(await call('POST', '/api/orders', { user, raw: '[]' }), 400);
  isError(await call('POST', '/api/orders', { user }), 400);
  isError(await call('POST', '/api/orders', { user, raw: JSON.stringify({ text: 'x'.repeat(20_000) }) }), 413);
  for (const path of ['/api', '/api/nope', '/api/orders']) isError(await call('GET', path, { user }), 404);
  isError(await call('DELETE', '/api/recipes/%E0%A4%A', { user }), 400);

  const save = { name: 'Mine', songId: 'song-0', brewId: 'latte', recipe: recipe() };
  for (const change of [
    { name: ' ' }, { name: 'x'.repeat(61) }, { songId: 'nope' }, { brewId: 'mocha' }, { brewId: ['latte'] }, { recipe: null },
    { recipe: { ...recipe(), speed: 9 } }, { recipe: { ...recipe(), build: 1 } }, { recipe: { ...recipe(), stems: { vocals: 1 } } }, { mood: 'x' }, { hour: 30 },
  ]) isError(await call('POST', '/api/recipes', { user, body: { ...save, ...change } }), 400, 'invalid_request');
});

test('no songs yet is a clear 503', async (t) => {
  const { call, user } = await start(t, { songs: { list: async () => [] } });
  isError(await call('POST', '/api/orders', { user, body: { mood: 'calm', hour: 1, weather: 'rain' } }), 503, 'no_songs');
});

const storages = { file: async () => undefined, mongo: () => createMongoStorage({ db: fakeDb() }) };
for (const [kind, make] of Object.entries(storages)) {
  test(`${kind}: simultaneous ratings all count, and one order counts once`, async (t) => {
    const app = await start(t, { storage: await make() });
    const orders = [];
    for (let i = 0; i < 10; i += 1) orders.push(await app.order(app.user));
    const rate = (o, rating) => app.call('POST', `/api/orders/${o.id}/rating`, { user: app.user, body: { rating } });
    const results = await Promise.all([...orders.map((o) => rate(o, 5)), ...Array.from({ length: 5 }, () => rate(orders[0], 1))]);
    assert.ok(results.every((r) => r.status === 200 && r.json.ok === true));
    const state = await app.storage.getPalate(app.user);
    assert.equal(state.ratings.length, 10);
    assert.ok(state.ratings.every((r) => r.reward === 1));
    for (const rating of [0, 6, 2.5, '5', null]) isError(await rate(orders[1], rating), 400);
  });

  test(`${kind}: people reach only their own orders and recipes`, async (t) => {
    const app = await start(t, { storage: await make() });
    const other = randomUUID();
    const order = await app.order(app.user);
    isError(await app.call('POST', `/api/orders/${order.id}/rating`, { user: other, body: { rating: 1 } }), 404);
    isError(await app.call('POST', '/api/orders/nope/rating', { user: app.user, body: { rating: 1 } }), 404);

    const body = { name: '  Rainy <b>mix</b> ', songId: 'song-1', brewId: 'latte', recipe: { ...recipe(), extra: 1 }, mood: 'sad' };
    const made = await app.call('POST', '/api/recipes', { user: app.user, body });
    assert.equal(made.status, 201);
    const saved = made.json.recipe;
    assert.deepEqual(Object.keys(saved).sort(), ['brewId', 'createdAt', 'id', 'mood', 'name', 'recipe', 'songId']);
    assert.equal(saved.name, 'Rainy <b>mix</b>');
    assert.deepEqual(saved.recipe, recipe());
    assert.deepEqual((await app.call('GET', '/api/recipes', { user: app.user })).json, { recipes: [saved] });
    assert.deepEqual((await app.call('GET', '/api/recipes', { user: app.user.toUpperCase() })).json.recipes.length, 1);
    assert.deepEqual((await app.call('GET', '/api/recipes', { user: other })).json, { recipes: [] });
    isError(await app.call('DELETE', `/api/recipes/${saved.id}`, { user: other }), 404);
    assert.equal((await app.call('DELETE', `/api/recipes/${saved.id}`, { user: app.user })).status, 204);
    isError(await app.call('DELETE', `/api/recipes/${saved.id}`, { user: app.user }), 404);
    assert.equal((await app.storage.getPalate(app.user)).ratings.length, 1); // learnt from the saved recipe
  });
}

test('recipes are capped, also when saved all at once', async (t) => {
  const { call, user } = await start(t);
  const body = { name: 'x', songId: 'song-1', brewId: 'latte', recipe: recipe() };
  const all = await Promise.all(Array.from({ length: 55 }, () => call('POST', '/api/recipes', { user, body })));
  assert.equal(all.filter((r) => r.status === 201).length, 50);
  isError(all.find((r) => r.status !== 201), 409, 'too_many_recipes');
});

test('a rating whose learning fails can be tried again, and the log holds no message text', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  let broken = true;
  const app = await start(t, {
    palateFactory: (o) => ({ ...createPalate(o), ...(broken && { learn() { throw new Error('private words'); } }) }),
  });
  const { id } = await app.order(app.user);
  const rate = () => app.call('POST', `/api/orders/${id}/rating?lat=99`, { user: app.user, body: { rating: 5 } });
  const failed = await rate();
  isError(failed, 500, 'server_error');
  assert.doesNotMatch(failed.text + log.mock.calls[0].arguments.join(), /private|lat=/);
  broken = false;
  assert.equal((await rate()).status, 200);
});

test('rate limits: tighter on orders, JSON body, health exempt', async (t) => {
  const { call, order, user } = await start(t, { limits: { api: 6, orders: 2 } });
  await order(user); await order(user);
  isError(await call('POST', '/api/orders', { user, body: {} }), 429, 'too_many_requests');
  for (let i = 0; i < 3; i += 1) assert.equal((await call('GET', '/api/songs')).status, 200);
  isError(await call('GET', '/api/songs'), 429);
  assert.equal((await call('GET', '/api/health')).status, 200);
});

test('behind proxies each visitor has their own limit', async (t) => {
  const { call } = await start(t, { trustProxy: 3, limits: { api: 1, orders: 1 } });
  const from = (ip) => call('GET', '/api/songs', { headers: { 'x-forwarded-for': `6.6.6.6, ${ip}, 172.70.0.1, 10.0.0.1` } });
  assert.equal((await from('1.1.1.1')).status, 200);
  assert.equal((await from('1.1.1.1')).status, 429);
  assert.equal((await from('2.2.2.2')).status, 200);
});

test('serves the built site: caching, fallback, real 404s and security headers', async (t) => {
  const webDist = await tempDir(t);
  await mkdir(join(webDist, 'assets'));
  await writeFile(join(webDist, 'index.html'), '<h1>app</h1>');
  await writeFile(join(webDist, 'assets/app-abc123.js'), '1');
  await writeFile(join(webDist, 'favicon.svg'), '<svg/>');
  const { call } = await start(t, { webDist, songsOrigin: 'https://cdn.example' });
  const page = await call('GET', '/');
  assert.equal(page.headers.get('cache-control'), 'no-cache');
  const csp = page.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /style-src-attr 'unsafe-inline'/);
  assert.match(csp, /connect-src 'self' https:\/\/cdn\.example/);
  assert.doesNotMatch(csp, /upgrade-insecure/);
  assert.match((await call('GET', '/assets/app-abc123.js')).headers.get('cache-control'), /immutable/);
  assert.equal((await call('GET', '/favicon.svg')).headers.get('cache-control'), 'no-cache');
  assert.equal((await call('GET', '/recipes/anything')).text, '<h1>app</h1>');
  isError(await call('GET', '/songs/x/vocals.mp3'), 404);
  isError(await call('GET', '/../../package.json'), 404);
  isError(await call('GET', '/%2e%2e%2fpackage.json'), 404);
  isError(await call('GET', '/api/nope'), 404);
});
