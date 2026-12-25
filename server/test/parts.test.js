import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { WEATHERS } from '@brewbeatz/shared';
import { readConfig } from '../src/config.js';
import { cleanProfile, createSongs } from '../src/songs.js';
import { createWeather, weatherFromCode } from '../src/weather.js';
import { SONGS, tempDir } from './helpers.js';

test('weather codes map to shared names', () => {
  const expected = { 0: 'clear', 3: 'cloudy', 45: 'fog', 61: 'rain', 82: 'rain', 75: 'snow', 86: 'snow', 95: 'storm', 42: 'unknown' };
  for (const [code, name] of Object.entries(expected)) assert.equal(weatherFromCode(Number(code)), name);
  for (let c = -1; c < 101; c += 1) assert.ok(WEATHERS.includes(weatherFromCode(c)));
});

test('weather: caches good answers for a while and failures briefly', async () => {
  let calls = 0;
  let time = 0;
  let ok = true;
  const w = createWeather({
    now: () => time,
    fetch: async () => { calls += 1; if (!ok) throw new Error('down'); return Response.json({ current: { temperature_2m: 30.5, weather_code: 3 } }); },
  });
  const here = { lat: 28.5, lon: 77 };
  assert.deepEqual(await Promise.all([w.current(here), w.current(here)]), Array(2).fill({ weather: 'cloudy', tempC: 30.5 }));
  assert.equal(calls, 1);
  time += 11 * 60_000; ok = false;
  assert.deepEqual(await w.current(here), { weather: 'unknown', tempC: null });
  await w.current(here);
  assert.equal(calls, 2);
  time += 31_000; ok = true;
  assert.equal((await w.current(here)).weather, 'cloudy');
});

test('weather: slow, failing or odd upstream means unknown', async () => {
  const hang = (url, { signal }) => new Promise((_, no) => { signal.addEventListener('abort', () => no(signal.reason)); });
  const keepAlive = setTimeout(() => {}, 1000);
  for (const fetch of [hang, async () => new Response('', { status: 500 }), async () => new Response('x'), async () => Response.json({})]) {
    assert.equal((await createWeather({ fetch, timeoutMs: 20 }).current({ lat: 0, lon: 0 })).weather, 'unknown');
  }
  clearTimeout(keepAlive);
});

test('songs: reads the file, adds the base address, skips bad entries, notices changes', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const file = join(await tempDir(t), 'songs.json');
  const songs = createSongs({ files: [file], baseUrl: 'https://cdn.example/x' });
  assert.deepEqual(await songs.list(), []);
  await writeFile(file, JSON.stringify([SONGS[0], { id: 'broken' }]));
  const list = await songs.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].stems.bass, 'https://cdn.example/x/songs/song-0/bass.mp3');
  await writeFile(file, 'half a fi');
  assert.equal((await songs.list()).length, 1);
  await writeFile(file, JSON.stringify(SONGS));
  assert.equal((await songs.list()).length, SONGS.length);
});

test('songs: a good profile is kept, a bad one is dropped and the song still plays', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const dir = await tempDir(t);
  const file = join(dir, 'songs.json');
  const profile = { version: 1, tempo: 128.4, loudness: -13.3, brightness: 1600, vocals: 0.9, drums: 3.55 };
  const bad = [null, 'x', { ...profile, version: 2 }, { ...profile, vocals: 2 }, { ...profile, tempo: '120' }, { ...profile, drums: undefined }];
  const listed = [
    { ...SONGS[0], profile: { ...profile, extra: 'dropped' } }, { ...SONGS[1], profile: { ...profile, tempo: null } }, SONGS[2],
    ...bad.map((p, i) => ({ ...SONGS[3 + i], profile: p })),
  ];
  await writeFile(file, JSON.stringify(listed));
  const list = await createSongs({ files: [file] }).list();
  assert.equal(list.length, listed.length);
  assert.deepEqual(list[0].profile, profile);
  assert.equal(list[1].profile.tempo, null);
  for (const s of list.slice(2)) assert.ok(!('profile' in s), s.id);
  for (const p of bad) assert.equal(cleanProfile(p), null);
});

test('config: defaults work and bad values are explained', () => {
  const c = readConfig({});
  assert.deepEqual([c.port, c.mongoUri, c.geminiModel, c.trustProxy], [3001, '', 'gemini-3.5-flash-lite', 0]);
  assert.equal(readConfig({ SONGS_BASE_URL: 'https://a.b/c/' }).songsBaseUrl, 'https://a.b/c');
  for (const env of [{ PORT: 'x' }, { TRUST_PROXY: 'true' }, { SONGS_BASE_URL: 'cdn.example' }, { SONGS_BASE_URL: 'ftp://a' }]) {
    assert.throws(() => readConfig(env), /must be/);
  }
});
