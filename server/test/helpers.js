import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MOODS, brewById } from '@brewbeatz/shared';
import { createPalate } from '@brewbeatz/palate';
import { createApp } from '../src/app.js';
import { createBarista } from '../src/barista/index.js';
import { createFileStorage } from '../src/storage/file.js';

export const SONGS = [...MOODS, ...MOODS].map((mood, i) => ({
  id: `song-${i}`, title: `Song ${i}`, artist: 'Test', licence: 'CC0', sourceUrl: '', bpm: 100, durationSec: 60, moods: [mood],
  stems: Object.fromEntries(['vocals', 'drums', 'bass', 'other'].map((s) => [s, `/songs/song-${i}/${s}.mp3`])),
}));
export const recipe = () => structuredClone(brewById('latte').recipe);

export async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'brewbeatz-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** Starts the app on a free port and returns a small client for it. */
export async function start(t, overrides = {}) {
  const storage = overrides.storage ?? await createFileStorage({ dir: await tempDir(t) });
  const app = createApp({
    barista: createBarista(), palateFactory: createPalate,
    weather: { current: async () => ({ weather: 'rain', tempC: 21 }) },
    songs: { list: async () => SONGS },
    limits: { api: 10_000, orders: 10_000 },
    ...overrides,
    storage,
  });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, path, { user, body, raw, headers = {} } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: { ...(user && { 'x-user-id': user }), ...((body || raw) && { 'content-type': 'application/json' }), ...headers },
      body: raw ?? (body && JSON.stringify(body)),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, headers: res.headers, text, json };
  }
  const order = async (user, extra = {}) => {
    const res = await call('POST', '/api/orders', { user, body: { mood: 'calm', hour: 14, weather: 'clear', ...extra } });
    return res.json.order;
  };
  return { base, call, order, storage, user: randomUUID() };
}
