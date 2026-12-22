// The part of the audio graph that lives as long as the context:
// stem gains -> analysers -> mix -> tone -> warmth -> reverb -> limiter -> safety clip -> volume
import { valueAt, mapStems } from './timeline.js';

const TONE_MIN_HZ = 500;
const TONE_CENTS = 1200 * Math.log2(20000 / TONE_MIN_HZ);
const MIN_RAMP = 0.005;

/** An AudioParam plus our own copy of its curve, so a ramp can always restart from where it is. */
export function automated(param, value) {
  param.value = value;
  let curve = [{ t: 0, v: value }];
  return {
    get curve() { return curve; },
    /** Replace everything from `now` on with ramps through `points`. */
    follow(points, now) {
      curve = [{ t: now, v: valueAt(curve, now) }, ...points];
      param.cancelScheduledValues(now);
      param.setValueAtTime(curve[0].v, now);
      for (const p of points) param.linearRampToValueAtTime(p.v, p.t);
    },
    ramp(v, now, seconds) { this.follow([{ t: now + Math.max(MIN_RAMP, seconds), v }], now); },
  };
}

/** Curve for a WaveShaper that is fed at half level, so inputs up to +-2 are covered. */
function shaperCurve(fn) {
  const n = 8193;
  return Float32Array.from({ length: n }, (_, i) => fn(((i / (n - 1)) * 2 - 1) * 2));
}

// Slightly lopsided tanh: soft peaks and some even harmonics. The scale keeps ordinary music
// (about 0.2 rms) at the loudness it came in with.
const BIAS = 0.12;
const warm = (x) => ((Math.tanh(2 * x + BIAS) - Math.tanh(BIAS)) / 2) * 1.12;

// Untouched up to 0.85, then bends so that it can never pass 0.97.
const safety = (x) => {
  const a = Math.abs(x);
  return a <= 0.85 ? x : Math.sign(x) * (0.85 + 0.12 * Math.tanh((a - 0.85) / 0.12));
};

function shaper(ctx, fn) {
  const input = ctx.createGain();
  input.gain.value = 0.5;
  const node = ctx.createWaveShaper();
  node.curve = shaperCurve(fn);
  input.connect(node);
  return { input, output: node };
}

/** A small, warm room: decaying noise that loses its top end as it fades. */
function impulseResponse(ctx, seconds = 2.4) {
  const rate = ctx.sampleRate;
  const length = Math.round(rate * seconds);
  const buffer = ctx.createBuffer(2, length, rate);
  let seed = 20261;
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 31 - 1;
  };
  const preDelay = Math.round(rate * 0.012);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let low = 0;
    for (let i = preDelay; i < length; i++) {
      const x = (i - preDelay) / (length - preDelay);
      low += (0.75 - 0.6 * x) * (noise() - low);
      data[i] = low * Math.exp(-6.9 * x) * Math.min(1, (i - preDelay) / 200);
    }
  }
  return buffer;
}

const wetGain = (reverb) => 0.9 * reverb;
const dryGain = (reverb) => 1 - 0.4 * reverb;

export function createGraph(ctx, recipe, volume) {
  const gain = (value) => {
    const node = ctx.createGain();
    node.gain.value = value;
    return node;
  };
  const mix = gain(0.8);

  const stems = mapStems((s) => {
    const node = gain(1);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    node.connect(analyser);
    node.connect(mix);
    return { node, analyser, level: automated(node.gain, recipe.stems[s]) };
  });

  // One shared source sets the speed of all four stems, so they cannot be changed a block apart.
  // It adds to each source's own playbackRate of 1.
  const rateSource = ctx.createConstantSource();
  const rate = automated(rateSource.offset, recipe.speed - 1);
  rateSource.start();

  const toneFilter = ctx.createBiquadFilter();
  toneFilter.type = 'lowpass';
  toneFilter.frequency.value = TONE_MIN_HZ;
  toneFilter.Q.value = -3.01; // in dB: no resonance
  const tone = automated(toneFilter.detune, recipe.tone * TONE_CENTS); // cents, so ramps sound even
  mix.connect(toneFilter);

  const clean = gain(1);
  const warmed = gain(0);
  const saturator = shaper(ctx, warm);
  const warmOut = gain(1);
  toneFilter.connect(clean).connect(warmOut);
  toneFilter.connect(saturator.input);
  saturator.output.connect(warmed).connect(warmOut);
  const cleanLevel = automated(clean.gain, 1 - recipe.warmth);
  const warmLevel = automated(warmed.gain, recipe.warmth);

  const dry = gain(1);
  const wet = gain(0);
  const room = ctx.createConvolver();
  room.buffer = impulseResponse(ctx);
  const dcBlock = ctx.createBiquadFilter(); // the lopsided saturator adds a little DC
  dcBlock.type = 'highpass';
  dcBlock.frequency.value = 15;
  warmOut.connect(dry).connect(dcBlock);
  warmOut.connect(room).connect(wet).connect(dcBlock);
  const dryLevel = automated(dry.gain, dryGain(recipe.reverb));
  const wetLevel = automated(wet.gain, wetGain(recipe.reverb));

  const limiter = ctx.createDynamicsCompressor();
  const threshold = -3;
  const ratio = 20;
  limiter.threshold.value = threshold;
  limiter.knee.value = 0;
  limiter.ratio.value = ratio;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.2;
  // The Web Audio spec makes the compressor add make-up gain; take it off again.
  const undoMakeUp = gain(10 ** ((0.6 * threshold * (1 - 1 / ratio)) / 20));
  const clip = shaper(ctx, safety);
  const out = gain(1);
  const volumeLevel = automated(out.gain, volume);
  dcBlock.connect(limiter).connect(undoMakeUp).connect(clip.input);
  clip.output.connect(out).connect(ctx.destination);

  const samples = new Float32Array(1024);
  return {
    stems,
    rateSource,
    /** Playback-rate curve (real rate, not the offset). */
    rateCurve: () => rate.curve.map((p) => ({ t: p.t, v: p.v + 1 })),
    setSpeed: (speed, now, ramp) => rate.ramp(speed - 1, now, ramp),
    apply(r, now, ramp) {
      for (const [s, stem] of Object.entries(stems)) stem.level.ramp(r.stems[s], now, ramp);
      tone.ramp(r.tone * TONE_CENTS, now, ramp);
      cleanLevel.ramp(1 - r.warmth, now, ramp);
      warmLevel.ramp(r.warmth, now, ramp);
      dryLevel.ramp(dryGain(r.reverb), now, ramp);
      wetLevel.ramp(wetGain(r.reverb), now, ramp);
    },
    setVolume: (v, now) => volumeLevel.ramp(v, now, 0.03),
    level(stem) {
      stems[stem].analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const x of samples) sum += x * x;
      return Math.min(1, Math.sqrt(sum / samples.length) * 3.5);
    },
    dispose() {
      rateSource.stop();
      rateSource.disconnect();
      out.disconnect();
    },
  };
}
