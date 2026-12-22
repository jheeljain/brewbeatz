import { brewById, clampRecipe } from '@brewbeatz/shared';

const BLOCKED_AFTER_MS = 1500;

/**
 * The one player both screens share. It owns the one engine, which is made on the first tap so the
 * browser lets it make sound. The newest start() wins.
 */
export function createPlayer({ makeEngine, blockedAfterMs = BLOCKED_AFTER_MS }) {
  let engine = null;
  let generation = 0;
  const listeners = new Set();
  const first = brewById('latte');
  let state = {
    song: null, brewId: first.id, recipe: clampRecipe(first.recipe), sourceId: null,
    status: 'idle', duration: 0, wantsPlay: false, blocked: false,
  };

  const set = (patch) => {
    state = { ...state, ...patch };
    listeners.forEach((fn) => fn());
  };

  function sync() {
    const s = engine.getState();
    const patch = { status: s.status, duration: s.duration || state.song?.durationSec || 0 };
    if (s.status === 'playing') patch.blocked = false;
    if (s.status === 'ended') patch.wantsPlay = false;
    set(patch);
  }

  /** Call inside a tap or key press, before anything async. */
  function unlock() {
    if (!engine) {
      engine = makeEngine();
      engine.subscribe(sync);
    }
    engine.unlock?.();
  }

  async function tryPlay() {
    const mine = generation;
    let timer;
    const waited = new Promise((resolve) => { timer = setTimeout(resolve, blockedAfterMs); });
    try {
      await Promise.race([engine.play(), waited]);
    } catch { /* the state below says what happened */ }
    clearTimeout(timer);
    if (mine !== generation || !state.wantsPlay) return;
    const { status } = engine.getState();
    if (status !== 'playing' && status !== 'error' && status !== 'ended') set({ blocked: true });
  }

  async function load() {
    const mine = ++generation;
    set({ status: 'loading', blocked: false, duration: state.song.durationSec || 0 });
    engine.setRecipe(state.recipe, { ramp: 0 });
    try {
      await engine.load(state.song);
    } catch {
      if (mine === generation) set({ status: 'error' });
      return;
    }
    if (mine !== generation) return;
    sync();
    if (state.wantsPlay && state.status !== 'error') await tryPlay();
  }

  return {
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    getSnapshot: () => state,
    getPosition: () => (engine && state.status !== 'loading' ? engine.getState().position || 0 : 0),
    getLevels: () => (engine ? engine.getLevels() : null),
    getGeneration: () => generation,
    unlock,
    destroy() { generation += 1; engine?.destroy(); engine = null; },

    start({ song, brewId, recipe, sourceId = null, autoplay = true }) {
      unlock();
      set({ song, brewId, recipe: clampRecipe(recipe), sourceId, wantsPlay: autoplay });
      return load();
    },
    retry() {
      if (!state.song) return undefined;
      unlock();
      set({ wantsPlay: true });
      return load();
    },
    toggle() {
      if (!state.song) return undefined;
      unlock();
      if (state.status === 'error') return this.retry();
      if (state.status === 'loading') { set({ wantsPlay: !state.wantsPlay }); return undefined; }
      if (state.status === 'playing') {
        set({ wantsPlay: false });
        engine.pause();
        return undefined;
      }
      set({ wantsPlay: true, blocked: false });
      if (state.status === 'ended') engine.seek(0);
      return tryPlay();
    },
    seek(seconds) {
      if (!engine || !state.song || state.status === 'loading') return;
      engine.seek(Math.min(Math.max(0, seconds), state.duration));
      set({});
    },
    setRecipe(recipe) {
      const next = clampRecipe(recipe);
      set({ recipe: next });
      engine?.setRecipe(next);
    },
    pickBrew(brewId) {
      const brew = brewById(brewId);
      if (!brew) return;
      set({ brewId });
      this.setRecipe(brew.recipe);
    },
  };
}
