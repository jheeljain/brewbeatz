import { useRef, useState } from 'react';
import { BREWS, LIMITS, MOODS, STEMS, STEM_LIMITS, brewById } from '@brewbeatz/shared';
import { api, explain } from '../lib/api.js';
import { capital, percent, times } from '../lib/format.js';
import { PART_NAMES, sameRecipe, toggleMute, withPart, withSetting } from '../lib/mix.js';
import { MiniGlass } from './Glass.jsx';
import { SoundIcon } from './icons.jsx';
import SavedBrews from './SavedBrews.jsx';

const SETTINGS = [
  { key: 'speed', name: 'Speed', show: times, hint: 'Slower also sounds deeper' },
  { key: 'reverb', name: 'Reverb', show: percent, hint: 'From a small room to a big hall' },
  { key: 'tone', name: 'Tone', show: percent, hint: 'From dark to bright' },
  { key: 'warmth', name: 'Warmth', show: percent, hint: 'Adds a soft, worn-in sound' },
];

export default function BrewBar({ player, state, songs, saved, weather, say, headingRef }) {
  const { song, recipe, brewId } = state;
  const brew = brewById(brewId);
  const lastLevels = useRef({});
  const unchanged = sameRecipe(recipe, brew.recipe);

  const pickSong = (id) => {
    const next = songs.list.find((s) => s.id === id);
    if (next) player.start({ song: next, brewId, recipe, autoplay: state.wantsPlay });
  };
  const mute = (part) => {
    const next = toggleMute(recipe, part, lastLevels.current);
    lastLevels.current = next.last;
    player.setRecipe(next.recipe);
  };

  return (
    <div className="bar">
      <h1 ref={headingRef} tabIndex={-1}>Brew Bar</h1>
      <p className="lead">Pick a song, start from a brew, then change it while it plays.</p>

      <div className="field">
        <label htmlFor="song">Song</label>
        {songs.status === 'error' ? (
          <p className="notice">{songs.error} <button type="button" className="text-button" onClick={songs.reload}>Try again</button></p>
        ) : songs.status === 'ready' && !songs.list.length ? (
          <p className="notice">There are no songs to play yet.</p>
        ) : (
          <select id="song" value={song?.id ?? ''} disabled={songs.status !== 'ready'} onChange={(e) => pickSong(e.target.value)}>
            <option value="" disabled>{songs.status === 'loading' ? 'Loading songs…' : 'Choose a song'}</option>
            {song && !songs.list.some((s) => s.id === song.id) && <option value={song.id}>{song.title}</option>}
            {songs.list.map((s) => <option key={s.id} value={s.id}>{s.title}, {s.artist}</option>)}
          </select>
        )}
      </div>

      <section aria-labelledby="start-title">
        <h2 id="start-title">Start from a brew</h2>
        <div className="brews">
          {BREWS.map((b) => (
            <button key={b.id} type="button" className="brew" aria-pressed={b.id === brewId}
              onClick={() => { player.pickBrew(b.id); say(`${b.name} set.`); }}>
              <MiniGlass stems={b.recipe.stems} />
              <span><strong>{b.name}</strong><small>{b.note}</small></span>
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="parts-title">
        <h2 id="parts-title">Parts</h2>
        {STEMS.map((part) => (
          <div key={part} className="part">
            <Slider id={`part-${part}`} name={PART_NAMES[part]} swatch={part} limits={STEM_LIMITS} value={recipe.stems[part]} show={percent}
              onChange={(v) => player.setRecipe(withPart(recipe, part, v))} />
            <button type="button" className="mute" aria-pressed={recipe.stems[part] === 0} aria-label={`Mute ${PART_NAMES[part].toLowerCase()}`} onClick={() => mute(part)}>
              <SoundIcon off={recipe.stems[part] === 0} />
            </button>
          </div>
        ))}
      </section>

      <section aria-labelledby="sound-title">
        <h2 id="sound-title">Sound</h2>
        <div className="settings">
          {SETTINGS.map((s) => (
            <Slider key={s.key} id={`set-${s.key}`} name={s.name} hint={s.hint} limits={LIMITS[s.key]} value={recipe[s.key]} show={s.show}
              onChange={(v) => player.setRecipe(withSetting(recipe, s.key, v))} />
          ))}
        </div>
        <label className="switch">
          <input type="checkbox" role="switch" checked={recipe.build} onChange={(e) => player.setRecipe({ ...recipe, build: e.target.checked })} />
          <span className="switch-track" aria-hidden="true" />
          <span>Bring parts in one at a time<small>Vocals come first</small></span>
        </label>
        <button type="button" className="secondary" aria-disabled={unchanged}
          onClick={() => { if (!unchanged) { player.pickBrew(brewId); say(`Back to ${brew.name}.`); } }}>
          Reset to {brew.name}
        </button>
      </section>

      <SaveForm state={state} weather={weather} saved={saved} say={say} />
      <SavedBrews saved={saved} songs={songs} player={player} state={state} say={say} />
    </div>
  );
}

function Slider({ id, name, hint, swatch, limits: [min, max], value, show, onChange }) {
  return (
    <div className="slider">
      <label htmlFor={id}>{swatch && <i className={`swatch ${swatch}`} />}{name}</label>
      <output htmlFor={id}>{show(value)}</output>
      <input id={id} type="range" min={min} max={max} step="0.01" value={value} aria-valuetext={show(value)}
        aria-describedby={hint && `${id}-hint`} style={{ '--fill': `${((value - min) / (max - min)) * 100}%` }}
        onChange={(e) => onChange(Number(e.target.value))} />
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

function SaveForm({ state, weather, saved, say }) {
  const [name, setName] = useState('');
  const [mood, setMood] = useState('');
  const [status, setStatus] = useState({ busy: false, note: null, bad: false });
  const input = useRef(null);

  const save = async (e) => {
    e.preventDefault();
    if (status.busy) return;
    const stop = (note) => { setStatus({ busy: false, note, bad: true }); say(note); };
    if (!state.song) { stop('Choose a song first.'); return; }
    if (!name.trim()) { stop('Give your brew a name first.'); input.current?.focus(); return; }
    setStatus({ busy: true, note: null, bad: false });
    try {
      const body = { name: name.trim(), songId: state.song.id, brewId: state.brewId, recipe: state.recipe };
      // The order it came from, if any: the server then learns only your own edits, not the Mixer's for this song.
      if (state.sourceId) body.orderId = state.sourceId;
      if (mood) Object.assign(body, { mood, hour: new Date().getHours(), weather: weather.weather });
      const recipe = await api.saveRecipe(body);
      saved.add(recipe);
      setName('');
      setStatus({ busy: false, note: `Saved “${recipe.name}”.`, bad: false });
      say(`Saved ${recipe.name}.`);
    } catch (err) { stop(explain(err, 'save this brew')); }
  };

  return (
    <form className="save" onSubmit={save} noValidate>
      <h2>Save this brew</h2>
      <div className="save-fields">
        <div className="field">
          <label htmlFor="brew-name">Name</label>
          <input ref={input} id="brew-name" type="text" maxLength={60} autoComplete="off" value={name}
            onChange={(e) => { setName(e.target.value); setStatus((s) => ({ ...s, note: null })); }} />
        </div>
        <div className="field">
          <label htmlFor="brew-mood">Mood (optional)</label>
          <select id="brew-mood" value={mood} onChange={(e) => setMood(e.target.value)}>
            <option value="">No mood</option>
            {MOODS.map((m) => <option key={m} value={m}>{capital(m)}</option>)}
          </select>
        </div>
      </div>
      {status.note && <p className={status.bad ? 'notice' : 'hint'}>{status.note}</p>}
      <button type="submit" className="primary" aria-busy={status.busy}>{status.busy ? 'Saving…' : 'Save brew'}</button>
    </form>
  );
}
