import { useEffect, useRef, useState } from 'react';
import { brewById } from '@brewbeatz/shared';
import { explain } from '../lib/api.js';
import { capital } from '../lib/format.js';
import { MiniGlass } from './Glass.jsx';

export default function SavedBrews({ saved, songs, player, state, say }) {
  const heading = useRef(null);
  return (
    <section className="saved" aria-labelledby="saved-title">
      <h2 id="saved-title" ref={heading} tabIndex={-1}>Your saved brews</h2>
      {saved.status === 'loading' && <p className="hint">Loading your brews…</p>}
      {saved.status === 'error' && (
        <p className="notice">{saved.error} <button type="button" className="text-button" onClick={saved.reload}>Try again</button></p>
      )}
      {saved.status === 'ready' && !saved.list.length && <p className="hint">None yet. Set up a mix you like, then save it above.</p>}
      {saved.list.length > 0 && (
        <ul>
          {saved.list.map((r) => (
            <Item key={r.id} item={r} song={songs.list.find((s) => s.id === r.songId)} songsReady={songs.status === 'ready'}
              playing={state.sourceId === r.id && state.status === 'playing'} player={player} saved={saved} say={say}
              onGone={() => heading.current?.focus()} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Item({ item, song, songsReady, playing, player, saved, say, onGone }) {
  const [step, setStep] = useState('idle');
  const [error, setError] = useState(null);
  const keep = useRef(null);
  const del = useRef(null);
  const returning = useRef(false);

  useEffect(() => {
    if (step === 'asking') keep.current?.focus();
    if (step === 'idle' && returning.current) { returning.current = false; del.current?.focus(); }
  }, [step]);

  const remove = async () => {
    if (step === 'deleting') return;
    setStep('deleting');
    try {
      await saved.remove(item.id);
      say(`Deleted ${item.name}.`);
      onGone();
    } catch (err) {
      const message = explain(err, 'delete this brew');
      setError(message);
      say(message);
      returning.current = true;
      setStep('idle');
    }
  };

  const missing = songsReady && !song;
  const about = [song?.title ?? (missing ? 'Song no longer available' : null), brewById(item.brewId)?.name, item.mood && capital(item.mood)].filter(Boolean).join(', ');

  return (
    <li>
      <MiniGlass stems={item.recipe.stems} />
      <div className="saved-text"><strong>{item.name}</strong><small>{about}</small>{error && <small className="saved-error">{error}</small>}</div>
      {step === 'idle' ? (
        <div className="saved-actions">
          <button type="button" className="secondary" disabled={!song} aria-label={`${playing ? 'Pause' : 'Play'} ${item.name}`}
            onClick={() => (playing ? player.toggle() : player.start({ song, brewId: item.brewId, recipe: item.recipe, sourceId: item.id }))}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <button ref={del} type="button" className="text-button" aria-label={`Delete ${item.name}`} onClick={() => { setError(null); setStep('asking'); }}>Delete</button>
        </div>
      ) : (
        <div className="saved-actions" role="group" aria-label={`Delete ${item.name}?`}>
          <button type="button" className="primary" aria-busy={step === 'deleting'} onClick={remove}>{step === 'deleting' ? 'Deleting…' : 'Delete it'}</button>
          <button ref={keep} type="button" className="text-button" onClick={() => { returning.current = true; setStep('idle'); }}>Keep it</button>
        </div>
      )}
    </li>
  );
}
