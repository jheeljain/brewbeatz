import test from 'node:test';
import assert from 'node:assert/strict';
import {
  valueAt, integrate, positionAt, timeAt, buildEntries, buildGain, buildCurve, BUILD_ORDER, BUILD_FADE,
} from '../src/timeline.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} is not near ${b}`);
const rate = [{ t: 10, v: 1 }, { t: 12, v: 1.3 }, { t: 20, v: 1.3 }, { t: 21, v: 0.7 }];

test('valueAt is linear between points and flat outside', () => {
  assert.equal(valueAt(rate, 0), 1);
  near(valueAt(rate, 11), 1.15);
  assert.equal(valueAt(rate, 12), 1.3);
  assert.equal(valueAt(rate, 99), 0.7);
});

test('integrate matches a fine numeric sum', () => {
  let sum = 0;
  const dt = 1e-4;
  for (let i = 0; i < 200000; i++) sum += valueAt(rate, 5 + (i + 0.5) * dt) * dt;
  near(integrate(rate, 5, 25), sum, 1e-6);
  assert.equal(integrate(rate, 5, 5), 0);
  assert.equal(integrate(rate, 5, 4), 0);
});

test('position stays continuous when a ramp is interrupted', () => {
  const now = 11;
  const before = positionAt({ t: 9, pos: 30 }, rate, now);
  const cut = [{ t: now, v: valueAt(rate, now) }, { t: 11.5, v: 0.8 }];
  near(positionAt({ t: now, pos: before }, cut, now), before);
  near(positionAt({ t: now, pos: before }, cut, 12), before + ((1.15 + 0.8) / 2) * 0.5 + 0.8 * 0.5);
});

test('position holds before the start time and stops at the duration', () => {
  assert.equal(positionAt({ t: 5, pos: 7 }, rate, 4), 7);
  assert.equal(positionAt({ t: 5, pos: 7 }, rate, 500, 40), 40);
});

test('timeAt inverts positionAt across ramps', () => {
  const anchor = { t: 8, pos: 3 };
  for (const p of [3, 3.5, 5.5, 7, 15, 17.3, 18.2, 60]) near(positionAt(anchor, rate, timeAt(anchor, rate, p)), p);
  assert.equal(timeAt(anchor, rate, 1), 8);
});

test('build entries are in order, on bars, and done by 40%', () => {
  const e = buildEntries(200, 120);
  assert.deepEqual(BUILD_ORDER.map((s) => e[s]), [0, 8, 16, 24]);
  for (const [d, bpm] of [[45, 72], [50, 116], [5, 60], [240, undefined]]) {
    const x = BUILD_ORDER.map((s) => buildEntries(d, bpm)[s]);
    assert.equal(x[0], 0);
    assert.ok(x[1] > 0 && x[2] > x[1] && x[3] > x[2] && x[3] <= d * 0.4 + 1e-9);
  }
});

test('build gain', () => {
  assert.equal(buildGain(0, 0), 1);
  assert.equal(buildGain(8, 1), 0);
  near(buildGain(8, 8 - BUILD_FADE / 2), 0.5);
  assert.equal(buildGain(8, 8), 1);
});

test('build curve follows song time, not clock time', () => {
  const half = [{ t: 0, v: 0.5 }];
  const curve = buildCurve({ entry: 8, anchor: { t: 100, pos: 2 }, rate: half, now: 100, ramp: 0.01 });
  near(curve.at(-1).t, 112); // 6 song seconds at half speed
  assert.equal(valueAt(curve, 105), 0);
  // After a seek past the entry, or with build off, the part is simply on.
  assert.deepEqual(buildCurve({ entry: 8, anchor: { t: 100, pos: 9 }, rate: half, now: 100, ramp: 0.01 }), [{ t: 100.01, v: 1 }]);
  assert.deepEqual(buildCurve({ entry: undefined, anchor: { t: 100, pos: 0 }, rate: half, now: 100, ramp: 0.01 }), [{ t: 100.01, v: 1 }]);
  // Seeking into the middle of a fade picks it up part way, with times still increasing.
  const mid = buildCurve({ entry: 8, anchor: { t: 100, pos: 7.8 }, rate: half, now: 100, ramp: 0.01 });
  near(mid[0].v, 1 - 0.195 / BUILD_FADE);
  assert.equal(mid.length, 2);
  assert.ok(mid[1].t > mid[0].t);
});
