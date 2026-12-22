import { STEMS, clampRecipe } from '@brewbeatz/shared';
import { automated, createGraph } from './graph.js';
import { buildCurve, buildEntries, mapStems, positionAt } from './timeline.js';

const LEAD = 0.03;        // start this far ahead, so all four sources make the same start time
const FADE_IN = 0.003;
const FADE_OUT = 0.015;
const RESUME_TIMEOUT = 4000;

/**
 * @param {{ context?: BaseAudioContext, fetch?: typeof fetch }} [options]
 * load() rejects if the song cannot be loaded, and the status becomes 'error'. A load replaced by a
 * newer one resolves quietly. play() during a load starts the song once it is ready.
 */
export function createEngine({ context, fetch: fetchFn } = {}) {
  const getFile = fetchFn ?? ((...args) => globalThis.fetch(...args));
  let ctx = context ?? null;
  let graph = null;
  let status = 'idle';
  let error = null;
  let song = null;
  let buffers = null;
  let duration = 0;
  let entries = {};
  let voice = null;          // the four sources now sounding
  let resting = 0;           // position while not playing
  let anchor = { t: 0, pos: 0 };
  let recipe = clampRecipe({});
  let volume = 1;
  let loading = null;        // { abort, done }
  let playRequest = 0;       // pause, stop, load and destroy cancel a play() that is still waiting
  let destroyed = false;
  const listeners = new Set();

  const position = () => (voice
    ? positionAt(anchor, graph.rateCurve(), ctx.currentTime, duration)
    : resting);

  const getState = () => ({
    status,
    position: position(),
    duration,
    songId: song?.id ?? null,
    ...(error ? { error } : {}),
  });

  function setStatus(next, message = null) {
    if (next === status && message === error) return;
    status = next;
    error = message;
    for (const fn of [...listeners]) {
      try { fn(getState()); } catch (e) { console.error('BrewBeatz engine listener failed', e); }
    }
  }

  function ensureContext() {
    ctx ??= new (globalThis.AudioContext ?? globalThis.webkitAudioContext)();
    graph ??= createGraph(ctx, recipe, volume);
  }

  /** Resume the context. Browsers leave this pending for ever if there was no user gesture. */
  async function wakeContext() {
    if (ctx.state === 'running' || typeof ctx.startRendering === 'function') return;
    let timer;
    const blocked = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('The browser has not allowed sound yet. Press play again.')),
        RESUME_TIMEOUT,
      );
    });
    try { await Promise.race([ctx.resume(), blocked]); } finally { clearTimeout(timer); }
  }

  /** Point each part's gain at where the build says it should be, from now on. */
  function followBuild(now, ramp) {
    const rate = graph.rateCurve();
    for (const s of STEMS) {
      const entry = recipe.build ? entries[s] : undefined;
      voice.parts[s].gain.follow(buildCurve({ entry, anchor, rate, now, ramp }), now);
    }
  }

  function startVoice(from) {
    const at = ctx.currentTime + LEAD;
    const longest = STEMS.reduce((a, b) => (buffers[b].duration > buffers[a].duration ? b : a));
    const mine = {
      parts: mapStems((s) => {
        const source = ctx.createBufferSource();
        source.buffer = buffers[s];
        graph.rateSource.connect(source.playbackRate);
        const node = ctx.createGain();
        source.connect(node).connect(graph.stems[s].node);
        return { source, node, gain: automated(node.gain, 0) };
      }),
    };
    mine.parts[longest].source.onended = () => {
      if (voice === mine) finish();
    };
    for (const s of STEMS) mine.parts[s].source.start(at, from);
    voice = mine;
    anchor = { t: at, pos: from };
    followBuild(at, FADE_IN);
  }

  function stopVoice() {
    if (!voice) return;
    const old = voice;
    const now = ctx.currentTime;
    resting = position();
    voice = null;
    for (const s of STEMS) {
      const { source, node, gain } = old.parts[s];
      gain.ramp(0, now, FADE_OUT);
      source.onended = () => {
        graph?.rateSource.disconnect(source.playbackRate);
        node.disconnect();
      };
      source.stop(now + FADE_OUT + 0.01);
    }
  }

  function finish() {
    stopVoice();
    resting = duration;
    setStatus('ended');
  }

  async function fetchStem(url, signal) {
    const res = await getFile(url, { signal });
    if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
    const data = await res.arrayBuffer();
    // Decoding needs no user gesture in an offline context, and the buffers work in any context.
    const decoder = context ?? new OfflineAudioContext(2, 1, 44100);
    return decoder.decodeAudioData(data);
  }

  async function runLoad(next, job) {
    try {
      const missing = STEMS.find((s) => !next?.stems?.[s]);
      if (missing) throw new Error(`This song has no ${missing} part`);
      const list = await Promise.all(STEMS.map((s) => fetchStem(next.stems[s], job.abort.signal)));
      if (loading !== job) return;
      buffers = Object.fromEntries(STEMS.map((s, i) => [s, list[i]]));
      duration = Math.max(...list.map((b) => b.duration));
      entries = buildEntries(duration, next.bpm);
      loading = null;
      setStatus('ready');
    } catch (e) {
      if (loading !== job) return; // replaced by a newer load, or destroyed
      loading = null;
      job.abort.abort();
      setStatus('error', e?.message || 'Could not load this song');
      throw e;
    }
  }

  function load(next) {
    if (destroyed) return Promise.reject(new Error('The engine was destroyed'));
    playRequest++;
    loading?.abort.abort();
    stopVoice();
    buffers = null; // free the old song before decoding the new one
    song = next;
    duration = next?.durationSec > 0 ? next.durationSec : 0;
    resting = 0;
    const job = { abort: new AbortController() };
    loading = job;
    setStatus('loading');
    // A listener may already have started another load; then this one ends at its first check.
    job.done = runLoad(next, job);
    job.done.catch(() => {}); // the caller still sees it; this stops an "unhandled" report if not
    return job.done;
  }

  async function play() {
    if (destroyed) return;
    const request = ++playRequest;
    ensureContext();
    const waking = wakeContext(); // in the same tick as the click
    waking.catch(() => {});
    if (loading) await loading.done.catch(() => {});
    if (request !== playRequest) return;
    await waking;
    if (request !== playRequest || !buffers || voice) return;
    startVoice(status === 'ended' ? 0 : resting);
    setStatus('playing');
  }

  function pause() {
    playRequest++;
    if (!voice) return;
    stopVoice();
    setStatus('paused');
  }

  function stop() {
    playRequest++;
    stopVoice();
    resting = 0;
    if (buffers) setStatus('ready');
  }

  function seek(seconds) {
    if (!buffers || !Number.isFinite(seconds)) return;
    const to = Math.min(duration, Math.max(0, seconds));
    if (voice) {
      if (to >= duration) return void finish();
      stopVoice();
      startVoice(to);
      return;
    }
    resting = to;
    if (status === 'ended' && to < duration) setStatus('paused');
  }

  function setRecipe(next, { ramp = 0.15 } = {}) {
    if (destroyed) return;
    recipe = clampRecipe(next);
    if (!graph) return;
    const now = ctx.currentTime;
    const seconds = Number.isFinite(ramp) ? Math.min(10, Math.max(0.005, ramp)) : 0.15;
    // Bank the position reached at the old speed before the speed curve is replaced.
    if (voice && now > anchor.t) anchor = { t: now, pos: position() };
    graph.setSpeed(recipe.speed, now, voice ? seconds : 0);
    graph.apply(recipe, now, seconds);
    if (voice) followBuild(Math.max(now, anchor.t), seconds);
  }

  function setVolume(v) {
    if (destroyed || !Number.isFinite(v)) return;
    volume = Math.min(1, Math.max(0, v));
    graph?.setVolume(volume, ctx.currentTime);
  }

  function destroy() {
    if (destroyed) return;
    playRequest++;
    loading?.abort.abort();
    loading = null;
    stopVoice();
    destroyed = true;
    listeners.clear();
    buffers = null;
    song = null;
    resting = 0;
    duration = 0;
    status = 'idle';
    error = null;
    graph?.dispose();
    if (ctx && !context) ctx.close().catch(() => {});
    graph = null;
  }

  return {
    load, play, pause, stop, seek, setRecipe, setVolume, getState, destroy,
    getLevels: () => mapStems((s) => (voice ? graph.level(s) : 0)),
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
