// Reward model: one Bayesian linear regression per listener, shared + per-brew effects, Gaussian priors.
//
//   reward = PRIOR_MEAN + bonus·suggested                     prior mean: trust the Barista
//          + listener + trust·suggested                       shared: generosity, how good the Barista is for them
//          + brew[b] + brewMood[b,mood] + brewHour[b]·(sin,cos) + brewWet[b]·wet     per brew
//          + song[s] + Σ mix[k]·amount[k] + noise              mix: how this listener takes each kind of Mixer change
//
// amount[k] (0..1) is how much of change kind k the Mixer made on this order (CHANGE_KINDS in mixer.js). Each mix[k]
// has prior mean 0 and sd `mix`. A kind of change is made while its weight stays above -mixTrust, so the Mixer is
// trusted until ratings say otherwise, without raising the rating an order is expected to get. What is learnt on
// one song carries over to every song that would get the same kind of change.
//
// It is solved in its dual (kernel) form over the last MAX_OBS ratings. The answer is the same as keeping a 60+
// dimensional covariance matrix, but the state is just a short list of ratings, each checked on its own, old ones
// fade out, and the only matrix factorised is K + noise·I, whose pivots are at least `noise`.
import { BREWS } from '@brewbeatz/shared';
import { cholesky, dot, forward } from './linalg.js';

export const MAX_OBS = 150;
const PRIOR_MEAN = 0.5;
const IDS = BREWS.map((b) => b.id);

/** Prior standard deviations, plus `bonus` (Barista's head start) and `explore` (Thompson scale). See RESULTS.md. */
export const DEFAULTS = {
  bonus: 0.5, explore: 0.25, listener: 0.2, trust: 0.3, brew: 0.1, brewMood: 0.15, brewHour: 0.05, brewWet: 0.05, song: 0.1, noise: 0.25,
  mixTrust: 0.1, mix: 0.1,
};
export const KINDS = 8; // CHANGE_KINDS.length
const ZERO = new Array(KINDS).fill(0);
const mixOf = (o) => o.mix ?? ZERO;

const WET = { rain: 1, storm: 1, snow: 1, clear: -1, cloudy: -1, fog: -1 };
const wet = (w) => (Object.hasOwn(WET, w) ? WET[w] : 0);

/** Prior covariance of two observations { brewId, suggested, mood, hour, weather, songId }; null = unknown = no effect. */
function covariance(p, a, b) {
  let k = p.listener ** 2;
  if (a.suggested && b.suggested) k += p.trust ** 2;
  if (a.brewId === b.brewId) {
    k += p.brew ** 2 + p.brewWet ** 2 * wet(a.weather) * wet(b.weather);
    if (a.mood !== null && a.mood === b.mood) k += p.brewMood ** 2;
    if (a.hour !== null && b.hour !== null) k += p.brewHour ** 2 * Math.cos(((a.hour - b.hour) * Math.PI) / 12);
  }
  if (a.songId !== null && a.songId === b.songId) k += p.song ** 2;
  return k + p.mix ** 2 * dot(mixOf(a), mixOf(b));
}

const priorMean = (p, o) => PRIOR_MEAN + (o.suggested ? p.bonus : 0);

/** Fits the ratings. Each has `reward` and `weight` (1 = a real rating, less = weaker evidence). */
export function fit(obs, p) {
  const K = obs.map((a, i) => obs.map((b, j) => covariance(p, a, b) + (i === j ? p.noise ** 2 / a.weight : 0)));
  const L = cholesky(K);
  const z = forward(L, obs.map((o) => o.reward - priorMean(p, o)));
  return {
    /** Joint posterior mean and covariance of every brew's reward in this context. */
    brews(ctx, baristaBrewId) {
      const q = IDS.map((brewId) => ({ ...ctx, brewId, suggested: brewId === baristaBrewId, songId: null }));
      const v = q.map((a) => forward(L, obs.map((o) => covariance(p, a, o))));
      return {
        mean: q.map((a, i) => priorMean(p, a) + dot(v[i], z)),
        cov: q.map((a, i) => q.map((b, j) => covariance(p, a, b) - dot(v[i], v[j]))),
      };
    },
    /** Posterior mean of one song's own effect, with brew and context already accounted for. */
    song: (songId) => dot(forward(L, obs.map((o) => (o.songId === songId ? p.song ** 2 : 0))), z),
    /** Posterior mean and covariance of the weight on each kind of Mixer change. */
    mixWeights() {
      const v = ZERO.map((_, k) => forward(L, obs.map((o) => p.mix ** 2 * mixOf(o)[k])));
      return {
        mean: v.map((vk) => dot(vk, z)),
        cov: v.map((vk, k) => v.map((vl, l) => (k === l ? p.mix ** 2 : 0) - dot(vk, vl))),
      };
    },
  };
}

/** Thompson sampling for the Mixer: a kind of change is made while its drawn weight is above -trust. */
export function pickChanges({ mean, cov }, explore, trust, normal) {
  const L = cholesky(cov);
  const e = mean.map(normal);
  return { keep: mean.map((m, k) => m + explore * dot(L[k], e) > -trust), expected: mean.map((m) => m > -trust) };
}

/** Thompson sampling: draw one plausible world (uncertainty scaled by `explore`) and take its best brew. */
export function pickBrew({ mean, cov }, explore, normal) {
  const L = cholesky(cov);
  const e = mean.map(normal);
  const draw = mean.map((m, i) => m + explore * dot(L[i], e));
  const best = (xs) => xs.reduce((b, x, i) => (x > xs[b] ? i : b), 0);
  const chosen = best(draw);
  return { brewId: IDS[chosen], explored: mean[chosen] < mean[best(mean)] };
}
