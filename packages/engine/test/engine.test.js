// Engine state handling with a minimal fake audio context. Real sound is checked in a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STEMS } from '@brewbeatz/shared';
import { createEngine } from '../index.js';

function fakeContext() {
  const param = () => ({
    value: 0, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {},
  });
  const ctx = { currentTime: 0, sampleRate: 100, state: 'running', destination: {}, sources: [] };
  const node = () => ({
    gain: param(), offset: param(), playbackRate: param(), frequency: param(), detune: param(), Q: param(),
    threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(),
    connect: (to) => to, disconnect() {}, start() {}, stop() {}, getFloatTimeDomainData: (a) => a.fill(0.1),
  });
  for (const n of ['Gain', 'Analyser', 'ConstantSource', 'BiquadFilter', 'WaveShaper', 'Convolver', 'DynamicsCompressor']) {
    ctx[`create${n}`] = node;
  }
  ctx.createBuffer = (_, length) => ({ getChannelData: () => new Float32Array(length) });
  ctx.createBufferSource = () => { const n = node(); ctx.sources.push(n); return n; };
  ctx.decodeAudioData = async () => ({ duration: 40 });
  return ctx;
}
const song = (id) => ({ id, bpm: 120, stems: Object.fromEntries(STEMS.map((s) => [s, `/${id}/${s}.mp3`])) });
const ok = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
const make = (fetch = ok) => {
  const context = fakeContext();
  const engine = createEngine({ context, fetch });
  const seen = [];
  engine.subscribe((s) => seen.push(s.status));
  return { context, engine, seen };
};

test('load, play, change speed, pause, seek, stop', async () => {
  const { context, engine, seen } = make();
  await engine.load(song('a'));
  await engine.play();
  const start = 0.03;
  context.currentTime = start + 10;
  assert.ok(Math.abs(engine.getState().position - 10) < 1e-9);
  engine.setRecipe({ speed: 1.3 }, { ramp: 1 });
  context.currentTime += 3;
  assert.ok(Math.abs(engine.getState().position - (10 + 1.15 + 2.6)) < 1e-9);
  engine.pause();
  const at = engine.getState().position;
  context.currentTime += 5;
  assert.equal(engine.getState().position, at);
  assert.deepEqual(engine.getLevels(), { vocals: 0, drums: 0, bass: 0, other: 0 });
  engine.seek(20);
  assert.equal(engine.getState().position, 20);
  engine.stop();
  assert.equal(engine.getState().position, 0);
  assert.deepEqual(seen, ['loading', 'ready', 'playing', 'paused', 'ready']);
});

test('natural end, then replay from the top', async () => {
  const { context, engine } = make();
  await engine.load(song('a'));
  await engine.play();
  context.currentTime = 50;
  context.sources.find((s) => s.onended).onended();
  assert.equal(engine.getState().status, 'ended');
  assert.equal(engine.getState().position, 40);
  await engine.play();
  assert.equal(engine.getState().status, 'playing');
  assert.equal(engine.getState().position, 0);
});

test('the newest load wins and the older one is aborted', async () => {
  const signals = {};
  const { engine } = make((url, { signal }) => {
    if (url.startsWith('/b')) return ok();
    signals[url] = signal;
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
  });
  const first = engine.load(song('a'));
  await engine.load(song('b'));
  await first; // resolves quietly
  assert.ok(Object.values(signals).every((s) => s.aborted));
  assert.deepEqual([engine.getState().status, engine.getState().songId], ['ready', 'b']);
});

test('a failed load gives status error, rejects for the caller, and leaves nothing unhandled', async () => {
  const unhandled = [];
  const listen = (e) => unhandled.push(e);
  process.on('unhandledRejection', listen);
  const { engine } = make(async () => ({ ok: false, status: 404 }));
  engine.load(song('a')); // result ignored on purpose
  await engine.play();
  assert.equal(engine.getState().status, 'error');
  assert.match(engine.getState().error, /404/);
  await assert.rejects(engine.load(song('b')), /404/);
  await assert.rejects(engine.load({ id: 'x' }), /no vocals/);
  await new Promise((r) => setTimeout(r, 20));
  process.off('unhandledRejection', listen);
  assert.deepEqual(unhandled, []);
});

test('play during a load starts when ready; pause cancels it; destroy is final', async () => {
  const { engine } = make();
  engine.load(song('a'));
  await engine.play();
  assert.equal(engine.getState().status, 'playing');
  const loaded = engine.load(song('b'));
  const playing = engine.play();
  engine.pause();
  await Promise.all([loaded, playing]);
  assert.equal(engine.getState().status, 'ready');
  engine.destroy();
  engine.destroy();
  await engine.play();
  engine.setRecipe({});
  assert.equal(engine.getState().status, 'idle');
});
