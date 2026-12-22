import test from 'node:test';
import assert from 'node:assert/strict';
import { brewById } from '@brewbeatz/shared';
import { createPlayer } from '../src/lib/player.js';

function fakeEngine({ blocked = false } = {}) {
  let status = 'idle';
  let position = 0;
  let fn = () => {};
  const calls = [];
  const to = (s) => { status = s; fn(); };
  const loads = [];
  return {
    calls, loads, to,
    load: (song) => new Promise((resolve, reject) => {
      calls.push(`load ${song.id}`);
      to('loading');
      loads.push({ done: () => { to('ready'); resolve(); }, fail: () => { to('error'); reject(new Error('x')); }, quiet: resolve });
    }),
    play: () => { calls.push('play'); if (blocked) return new Promise(() => {}); to('playing'); return Promise.resolve(); },
    pause: () => { calls.push('pause'); to('paused'); },
    seek: (s) => { calls.push(`seek ${s}`); position = s; },
    setRecipe: () => calls.push('recipe'),
    getState: () => ({ status, position, duration: 100 }),
    getLevels: () => ({}),
    subscribe: (f) => { fn = f; return () => {}; },
  };
}
const setup = (options) => {
  const engine = fakeEngine(options);
  let made = 0;
  const player = createPlayer({ makeEngine: () => { made += 1; return engine; }, blockedAfterMs: 5 });
  return { engine, player, made: () => made };
};
const latte = brewById('latte');
const go = (id) => ({ song: { id, durationSec: 100 }, brewId: 'latte', recipe: latte.recipe, sourceId: id });

test('one engine, made on first use, plays once loaded', async () => {
  const { engine, player, made } = setup();
  assert.equal(made(), 0);
  const p = player.start(go('a'));
  engine.loads[0].done();
  await p;
  assert.equal(player.getSnapshot().status, 'playing');
  player.unlock();
  assert.equal(made(), 1);
});

test('the newest song wins', async () => {
  const { engine, player } = setup();
  const a = player.start(go('a'));
  const b = player.start(go('b'));
  engine.loads[0].quiet();
  await a;
  assert.ok(!engine.calls.includes('play'));
  engine.loads[1].done();
  await b;
  assert.equal(player.getSnapshot().song.id, 'b');
  assert.equal(engine.calls.filter((c) => c === 'play').length, 1);
});

test('changing the recipe does not reload or stop', async () => {
  const { engine, player } = setup();
  const p = player.start(go('a'));
  engine.loads[0].done();
  await p;
  player.pickBrew('espresso');
  assert.equal(player.getSnapshot().status, 'playing');
  assert.equal(player.getSnapshot().recipe.speed, 1.12);
  assert.equal(engine.calls.filter((c) => c.startsWith('load')).length, 1);
});

test('blocked sound is reported, failed songs can be retried', async () => {
  const held = setup({ blocked: true });
  const p = held.player.start(go('a'));
  held.engine.loads[0].done();
  await p;
  assert.equal(held.player.getSnapshot().blocked, true);

  const { engine, player } = setup();
  const q = player.start(go('a'));
  engine.loads[0].fail();
  await q;
  assert.equal(player.getSnapshot().status, 'error');
  const again = player.toggle();
  engine.loads[1].done();
  await again;
  assert.equal(player.getSnapshot().status, 'playing');
});

test('pausing while loading keeps it quiet; seek stays in range', async () => {
  const { engine, player } = setup();
  const p = player.start(go('a'));
  player.toggle();
  engine.loads[0].done();
  await p;
  assert.equal(player.getSnapshot().status, 'ready');
  player.seek(500);
  assert.ok(engine.calls.includes('seek 100'));
});
