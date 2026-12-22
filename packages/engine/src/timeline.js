// Pure maths, no Web Audio. A "curve" is a sorted list of { t, v } points: linear between
// points and flat outside them. The same shape is used for gains and for the playback rate,
// so the engine always knows a parameter's value without reading it back from the browser.
import { STEMS } from '@brewbeatz/shared';

/** Value of a curve at time t. */
export function valueAt(points, t) {
  if (t <= points[0].t) return points[0].v;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (t < b.t) return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
  }
  return points[points.length - 1].v;
}

/** The curve cut into straight pieces covering from..to (to may be Infinity). */
function pieces(points, from, to) {
  const cuts = [from, ...points.map((p) => p.t).filter((t) => t > from && t < to), to];
  return cuts.slice(1).map((end, i) => ({ start: cuts[i], end }));
}

/** Area under the curve: song seconds that pass between two clock times at a varying rate. */
export function integrate(points, from, to) {
  if (!(to > from)) return 0;
  let sum = 0;
  for (const { start, end } of pieces(points, from, to)) {
    sum += ((valueAt(points, start) + valueAt(points, end)) / 2) * (end - start);
  }
  return sum;
}

/** Song position at clock time t. anchor = a clock time whose position is known. */
export function positionAt(anchor, rate, t, duration = Infinity) {
  return Math.min(duration, Math.max(0, anchor.pos + integrate(rate, anchor.t, t)));
}

/** Clock time at which the song reaches pos (the inverse of positionAt). Rates must be positive. */
export function timeAt(anchor, rate, pos) {
  let left = pos - anchor.pos;
  if (left <= 0) return anchor.t;
  for (const { start, end } of pieces(rate, anchor.t, Infinity)) {
    const r0 = valueAt(rate, start);
    if (end === Infinity) return start + left / r0;
    const r1 = valueAt(rate, end);
    const area = ((r0 + r1) / 2) * (end - start);
    if (left <= area) {
      // Solve slope/2 x² + r0 x = left, in the form that is stable when slope is 0.
      const slope = (r1 - r0) / (end - start);
      return start + (2 * left) / (r0 + Math.sqrt(Math.max(0, r0 * r0 + 2 * slope * left)));
    }
    left -= area;
  }
  return anchor.t; // unreachable: the last piece is endless
}

/** Order in which parts enter when a recipe has build = true. */
export const BUILD_ORDER = ['vocals', 'other', 'bass', 'drums'];
/** Seconds of original song time a part takes to fade in; it is at full level on its entry. */
export const BUILD_FADE = 0.4;

/**
 * When each part enters, in original song seconds. Entries fall on whole bars of 4/4, and the
 * last part is in by 40% of the song.
 */
export function buildEntries(duration, bpm) {
  const last = duration * 0.4;
  const gaps = BUILD_ORDER.length - 1;
  const bar = bpm > 0 ? 240 / bpm : 2.4;
  const bars = [4, 2, 1].find((n) => n * bar * gaps <= last);
  const step = bars ? bars * bar : last / gaps;
  return Object.fromEntries(BUILD_ORDER.map((s, i) => [s, i * step]));
}

/** Build gain (0..1) of a part that enters at `entry`, when the song is at `pos`. */
export function buildGain(entry, pos) {
  if (pos >= entry) return 1;
  return Math.max(0, 1 - (entry - pos) / BUILD_FADE);
}

/**
 * Curve points that take a part to its right build level within `ramp` seconds of `now` and then
 * bring it in on time. Empty entries (build off) means simply "go to 1".
 */
export function buildCurve({ entry, anchor, rate, now, ramp }) {
  const soon = now + ramp;
  if (entry === undefined) return [{ t: soon, v: 1 }];
  const points = [{ t: soon, v: buildGain(entry, positionAt(anchor, rate, soon)) }];
  const fadeStart = timeAt(anchor, rate, entry - BUILD_FADE);
  const full = timeAt(anchor, rate, entry);
  if (fadeStart > soon) points.push({ t: fadeStart, v: 0 });
  if (full > soon) points.push({ t: full, v: 1 });
  return points;
}

export const mapStems = (fn) => Object.fromEntries(STEMS.map((s) => [s, fn(s)]));
