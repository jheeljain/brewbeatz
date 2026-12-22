import { useEffect, useRef, useState } from 'react';
import { clock, spokenTime } from '../lib/format.js';
import Credit from './Credit.jsx';
import { PauseIcon, PlayIcon } from './icons.jsx';

export default function PlayerBar({ player, state }) {
  const { song, status, duration, blocked, wantsPlay } = state;
  const [position, setPosition] = useState(0);
  const [dragging, setDragging] = useState(null);
  const pointer = useRef(false);

  useEffect(() => {
    const read = () => setPosition(player.getPosition());
    read();
    if (status !== 'playing') return undefined;
    const timer = setInterval(read, 250);
    return () => clearInterval(timer);
  }, [player, state, status]);

  if (!song) return null;

  const max = Math.max(1, duration);
  const shown = Math.min(max, dragging ?? position);
  const showsPause = status === 'playing' || (status === 'loading' && wantsPlay);
  const commit = () => {
    pointer.current = false;
    if (dragging !== null) { player.seek(dragging); setPosition(dragging); setDragging(null); }
  };
  const note = status === 'error' ? "This song didn’t load. Press Try again, or choose another song."
    : blocked ? 'Ready. Press Play to hear it.'
      : status === 'loading' ? 'Loading the song…' : null;

  return (
    <section className="player" aria-label="Player">
      <button type="button" className="play" onClick={() => player.toggle()}
        aria-label={status === 'error' ? 'Try again' : showsPause ? 'Pause' : 'Play'}>
        {showsPause ? <PauseIcon /> : <PlayIcon />}
      </button>
      <div className="player-song">
        <strong>{song.title}</strong>
        <Credit song={song} />
      </div>
      <div className="player-time">
        {note ? <p className="player-note">
          {note} {status === 'error' && <button type="button" className="text-button" onClick={() => player.retry()}>Try again</button>}
        </p> : null}
        {status !== 'error' && <div className="seek">
          <span>{clock(shown)}</span>
          <input type="range" min="0" max={max} step="1" value={shown} disabled={status === 'loading'}
            aria-label="Position in song" aria-valuetext={`${spokenTime(shown)} of ${spokenTime(duration)}`}
            style={{ '--fill': `${(shown / max) * 100}%` }}
            onPointerDown={() => { pointer.current = true; }}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (pointer.current) setDragging(v);
              else { player.seek(v); setPosition(v); }
            }}
            onPointerUp={commit} onPointerCancel={commit} onBlur={commit} />
          <span>{clock(duration)}</span>
        </div>}
      </div>
    </section>
  );
}
