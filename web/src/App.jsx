import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createEngine } from '@brewbeatz/engine';
import { api } from './lib/api.js';
import { createPlayer } from './lib/player.js';
import { useList } from './lib/useList.js';
import { useOrder } from './lib/useOrder.js';
import { useWeather } from './lib/useWeather.js';
import BrewBar from './components/BrewBar.jsx';
import Glass from './components/Glass.jsx';
import OrderView from './components/OrderView.jsx';
import PlayerBar from './components/PlayerBar.jsx';
import { Mark } from './components/icons.jsx';

const player = createPlayer({
  makeEngine() {
    const context = new AudioContext();
    return Object.assign(createEngine({ context }), { unlock: () => { context.resume().catch(() => {}); } });
  },
});

// While developing, an edit remakes the player: silence the old one.
import.meta.hot?.dispose(() => player.destroy());

const modeFromHash = () => (location.hash === '#brew-bar' ? 'bar' : 'order');

export default function App() {
  const state = useSyncExternalStore(player.subscribe, player.getSnapshot);
  const [mode, setMode] = useState(modeFromHash);
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState({ text: '', mood: null, nudge: false });
  const say = useCallback((text) => setMessage((old) => (old === text ? `${text}\u00a0` : text)), []);
  const songs = useList(api.songs, 'load the songs');
  const recipes = useList(api.recipes, 'load your saved brews');
  const weather = useWeather(say);
  const order = useOrder(player, say);
  const heading = useRef(null);
  const moved = useRef(false);

  const saved = useMemo(() => ({
    ...recipes,
    add: (r) => recipes.change((list) => [r, ...list]),
    remove: async (id) => {
      try { await api.deleteRecipe(id); } catch (err) { if (err.kind !== 'missing') throw err; }
      recipes.change((list) => list.filter((r) => r.id !== id));
    },
  }), [recipes]);

  useEffect(() => {
    const onHash = () => { moved.current = true; setMode(modeFromHash()); };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest('main').scrollTo(0, 0);
    scrollTo(0, 0);
  }, [mode]);

  const { status, blocked, song } = state;
  useEffect(() => {
    if (!song) return;
    if (status === 'playing') say(`Playing ${song.title}.`);
    else if (status === 'error') say("This song didn’t load. Try again, or choose another song.");
    else if (status === 'ended') say('The song has finished.');
    else if (blocked) say('Your song is ready. Press Play to hear it.');
  }, [status, blocked, song, say]);

  const inBar = mode === 'bar';
  const pouring = order.busy || (status === 'loading' && Boolean(song));
  const filled = song || inBar;

  return (
    <div className={`app ${inBar ? 'in-bar' : 'in-order'}`}>
      <header>
        <p className="wordmark"><Mark />BrewBeatz</p>
        <nav aria-label="Main">
          <a href="#order" aria-current={inBar ? undefined : 'page'}>Order</a>
          <a href="#brew-bar" aria-current={inBar ? 'page' : undefined}>Brew Bar</a>
        </nav>
      </header>
      <div className="stage">
        <Glass stems={filled ? state.recipe.stems : null} active={status === 'playing'} pouring={pouring}
          speed={state.recipe.speed} getLevels={player.getLevels} />
      </div>
      <main>
        {inBar
          ? <BrewBar player={player} state={state} songs={songs} saved={saved} weather={weather} say={say} headingRef={heading} />
          : <OrderView draft={draft} setDraft={setDraft} order={order} weather={weather} player={player} state={state}
              onCustomise={() => { location.hash = 'brew-bar'; }} headingRef={heading} />}
      </main>
      <PlayerBar player={player} state={state} />
      <p className="sr-only" role="status">{message}</p>
    </div>
  );
}
