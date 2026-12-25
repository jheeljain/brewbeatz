import { useEffect, useRef } from 'react';
import { MOODS, brewById } from '@brewbeatz/shared';
import { sameRecipe } from '../lib/mix.js';
import { capital, changesText, weatherText } from '../lib/format.js';
import Credit from './Credit.jsx';
import { BeanIcon, PauseIcon, PlayIcon } from './icons.jsx';

export default function OrderView({ draft, setDraft, order: o, weather, player, state, onCustomise, headingRef }) {
  return o.order
    ? <Result o={o} weather={weather} player={player} state={state} onCustomise={onCustomise} headingRef={headingRef} />
    : <OrderForm draft={draft} setDraft={setDraft} o={o} weather={weather} headingRef={headingRef} />;
}

function OrderForm({ draft, setDraft, o, weather, headingRef }) {
  const text = draft.text.trim();
  const ready = Boolean(text || draft.mood);
  const submit = (e) => {
    e.preventDefault();
    if (!ready) { setDraft((d) => ({ ...d, nudge: true })); return; }
    o.send({ text, mood: draft.mood }, weather);
  };
  return (
    <form className="order" onSubmit={submit} noValidate>
      <h1 ref={headingRef} tabIndex={-1}><label htmlFor="mood-text">What’s your mood?</label></h1>
      <p className="lead">We’ll pick a song and remix it to suit you.</p>
      <textarea id="mood-text" rows={2} maxLength={200} value={draft.text}
        placeholder="Long day, need to slow down"
        aria-describedby={draft.nudge && !ready ? 'mood-nudge' : undefined}
        onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value, nudge: false }))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form.requestSubmit(); }
        }} />
      <div className="chips" role="group" aria-label="Or pick a mood">
        {MOODS.map((m) => (
          <button key={m} type="button" className="chip" aria-pressed={draft.mood === m}
            onClick={() => setDraft((d) => ({ ...d, mood: d.mood === m ? null : m, nudge: false }))}>
            {capital(m)}
          </button>
        ))}
      </div>
      <Weather weather={weather} />
      {draft.nudge && !ready && <p id="mood-nudge" className="notice" role="alert">Write a few words or pick a mood first.</p>}
      {o.error && <p className="notice">{o.error}</p>}
      <button type="submit" className="primary" aria-busy={o.busy}>{o.busy ? 'Brewing your song…' : 'Brew my song'}</button>
    </form>
  );
}

function Weather({ weather }) {
  if (weather.status === 'on') {
    return (
      <p className="weather">Using your weather: {weatherText(weather)}.{' '}
        <button type="button" className="text-button" onClick={weather.forget}>Don’t use it</button>
      </p>
    );
  }
  return (
    <div className="weather">
      <button type="button" className="text-button" aria-busy={weather.status === 'asking'}
        onClick={() => weather.status !== 'asking' && weather.ask()}>
        {weather.status === 'asking' ? 'Checking your weather…' : 'Use my weather'}
      </button>
      <span>{weather.status === 'missing' ? 'No weather found. You can order without it.' : 'Optional. Asks for your location.'}</span>
    </div>
  );
}

function Result({ o, weather, player, state, onCustomise, headingRef }) {
  const { order } = o;
  const brew = brewById(order.brewId);
  const isCurrent = state.sourceId === order.id;
  const playing = isCurrent && (state.status === 'playing' || (state.status === 'loading' && state.wantsPlay));
  const changed = isCurrent && (state.brewId !== order.brewId || !sameRecipe(state.recipe, order.recipe));
  const fitted = changesText(order.changes);
  const seen = useRef(null);

  useEffect(() => {
    if (seen.current !== order.id) headingRef.current?.focus({ preventScroll: false });
    seen.current = order.id;
  }, [order.id, headingRef]);

  const play = () => (isCurrent ? player.toggle()
    : player.start({ song: order.song, brewId: order.brewId, recipe: order.recipe, sourceId: order.id }));

  return (
    <article className="result" aria-busy={o.busy}>
      <h1 ref={headingRef} tabIndex={-1}>{order.song.title}</h1>
      <p className="lead">Served as {brew.name}{changed ? ', with your changes' : ''}.</p>
      <p className="reason">{order.reason}{fitted && !changed ? ` ${fitted}` : ''}</p>
      {!isCurrent && <p className="result-credit"><Credit song={order.song} /></p>}
      {o.error && <p className="notice">{o.error}</p>}
      <div className="actions">
        <button type="button" className="primary with-icon" onClick={play}>
          {playing ? <PauseIcon /> : <PlayIcon />}{playing ? 'Pause' : isCurrent && state.status === 'error' ? 'Try again' : 'Play'}
        </button>
        <button type="button" className="secondary" onClick={() => {
          if (!isCurrent) player.start({ song: order.song, brewId: order.brewId, recipe: order.recipe, sourceId: order.id });
          onCustomise();
        }}>Customise</button>
        <button type="button" className="secondary" aria-busy={o.busy}
          onClick={() => o.send({ text: o.asked.text, mood: order.mood }, weather)}>
          {o.busy ? 'Brewing another…' : 'Another one'}
        </button>
      </div>
      <Rating key={order.id} rating={o.rating} onRate={(n) => o.rate(order.id, n)} />
      <button type="button" className="text-button" onClick={o.clear}>Change mood</button>
    </article>
  );
}

function Rating({ rating, onRate }) {
  const value = rating?.value ?? 0;
  const locked = rating?.status === 'saving' || rating?.status === 'saved';
  return (
    <div className="rating">
      <h2 id="rate-title">Did it suit your mood?</h2>
      <div className="beans" role="group" aria-labelledby="rate-title">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" className="bean" aria-label={`${n} out of 5`} aria-pressed={value === n}
            aria-disabled={locked} onClick={() => !locked && onRate(n)}>
            <BeanIcon full={n <= value} />
          </button>
        ))}
      </div>
      <p className="hint">
        {rating?.status === 'saved' ? `You gave it ${value} out of 5. Your next songs will take that into account.`
          : rating?.status === 'error' ? rating.message : '1 is not at all, 5 is exactly right.'}
      </p>
    </div>
  );
}
