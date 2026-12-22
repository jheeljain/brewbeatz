import { useCallback, useRef, useState } from 'react';
import { api, explain } from './api.js';

/** Orders a song. Only the newest order counts; repeating one that is still on its way does nothing. */
export function useOrder(player, say) {
  const [state, setState] = useState({ order: null, asked: null, busy: false, error: null, rating: null });
  const latest = useRef({ number: 0, key: null, abort: null });

  const send = useCallback(async (asked, extra) => {
    const key = JSON.stringify(asked);
    if (latest.current.key === key) return;
    latest.current.abort?.abort();
    const abort = new AbortController();
    const number = latest.current.number + 1;
    latest.current = { number, key, abort };
    player.unlock();
    const before = player.getGeneration();
    setState((s) => ({ ...s, busy: true, error: null }));
    say('Brewing your song.');
    try {
      const body = { hour: new Date().getHours(), weather: extra.weather };
      if (asked.text) body.text = asked.text;
      if (asked.mood) body.mood = asked.mood;
      const order = await api.order(body, abort.signal);
      if (latest.current.number !== number) return;
      latest.current.key = null;
      setState({ order, asked, busy: false, error: null, rating: null });
      // If the person chose something else to play while waiting, leave it playing.
      if (player.getGeneration() === before) {
        player.start({ song: order.song, brewId: order.brewId, recipe: order.recipe, sourceId: order.id });
      }
    } catch (err) {
      if (latest.current.number !== number) return;
      latest.current.key = null;
      const error = explain(err, 'brew your song');
      setState((s) => ({ ...s, busy: false, error }));
      say(error);
    }
  }, [player, say]);

  const rate = useCallback(async (id, rating) => {
    const mine = (patch) => setState((s) => (s.order?.id === id ? { ...s, rating: patch } : s));
    mine({ value: rating, status: 'saving' });
    try {
      await api.rate(id, rating);
      mine({ value: rating, status: 'saved' });
      say(`Rated ${rating} out of 5.`);
    } catch (err) {
      const message = explain(err, 'save your rating');
      mine({ value: 0, status: 'error', message });
      say(message);
    }
  }, [say]);

  const clear = useCallback(() => setState((s) => ({ ...s, order: null, error: null })), []);
  return { ...state, send, rate, clear };
}
