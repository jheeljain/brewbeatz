// node simulate.mjs         held-out evaluation, writes RESULTS.md
// node simulate.mjs --tune  random search over the Mixer's prior settings, on the tuning seeds only
import { readFileSync, writeFileSync } from 'node:fs';
import { BREWS, MOODS, WEATHERS, clampRecipe } from '@brewbeatz/shared';
import { mix } from './src/mixer.js';
import { DEFAULTS } from './src/model.js';
import { buildPalate } from './src/palate.js';
import { GROUPS, MIX_TASTES, ORDERS, SONGS, barista, makeListener, seeded } from './simulator.mjs';

const TUNE = { first: 1_000_000, perGroup: 100 };
// Never used for tuning. 9_000_000 and 20_000_000 were held out for version 1 and are not reused.
const REPORT = { first: 40_000_000, perGroup: 200 };
const RECENT = 3;

const brewRecipe = (id) => clampRecipe(BREWS.find((b) => b.id === id).recipe);
const profileOf = (songId) => SONGS.find((s) => s.id === songId).profile;
const baristaSong = (step, recent) => (step.songs.find((s) => !recent.includes(s.id)) ?? step.songs[0]).id;
const mixed = (step, brewId, songId, skip = []) => mix({ targets: step.targets, profile: profileOf(songId), brewId, recipe: brewRecipe(brewId), skip });

// A policy gets (step, recentSongIds) and returns { brewId, songId, recipe, proposed?, kept? }.
const fixed = (brew, { mixer = false } = {}) => (listener) => ({
  choose(step, recent) {
    const brewId = brew(step, listener);
    const songId = baristaSong(step, recent);
    return { brewId, songId, recipe: mixer ? mixed(step, brewId, songId).recipe : brewRecipe(brewId) };
  },
});
const palate = ({ params = DEFAULTS, mixer = true, ratedShare = 1 } = {}) => (_listener, seed) => {
  const p = buildPalate({ rng: seeded(seed ^ 0x5bd1e995) }, params);
  return {
    choose(step, recent) {
      const c = p.choose({ context: step.ctx, baristaBrewId: barista(step.ctx), songs: step.songs, recentSongIds: recent, targets: mixer ? step.targets : null });
      const proposed = mixer ? mixed(step, c.brewId, c.songId).changes.length : 0;
      return { ...c, proposed, kept: c.changes.length };
    },
    learn: (step, c, reward) => step.rates < ratedShare && p.learn({ decision: c.decision, reward }),
  };
};
/** Knows the taste: the best brew, with the best set of the Mixer's changes for that song. */
const best = () => (listener) => ({
  choose(step, recent) {
    const songId = baristaSong(step, recent);
    let top = null;
    for (const { id } of BREWS) {
      const kinds = mixed(step, id, songId).changes.map((c) => c.because);
      for (let mask = 0; mask < 2 ** kinds.length; mask++) {
        const recipe = mixed(step, id, songId, kinds.filter((_, i) => mask & (1 << i))).recipe;
        const v = listener.value(step, recipe, songId);
        if (!top || v > top.v) top = { v, brewId: id, songId, recipe };
      }
    }
    return top;
  },
});

const tasteOf = (i) => MIX_TASTES[i % MIX_TASTES.length];
function run(policy, group, seed, taste) {
  const listener = makeListener(seed, group, taste);
  const agent = policy(listener, seed);
  const recent = [];
  return listener.diary.map((step) => {
    const c = agent.choose(step, recent.slice(-RECENT));
    recent.push(c.songId);
    const reward = listener.rate(step, c.recipe, c.songId);
    agent.learn?.(step, c, reward);
    return { reward, explored: c.explored === true, followed: c.brewId === barista(step.ctx), proposed: c.proposed ?? 0, kept: c.kept ?? 0 };
  });
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
/** Listeners of one Barista group; their Mixer taste cycles through MIX_TASTES. */
const runGroup = (policy, group, { first, perGroup }) => Array.from({ length: perGroup }, (_, i) => {
  const seed = first + GROUPS.indexOf(group) * 100_000 + i;
  return { taste: tasteOf(i), orders: run(policy, group, seed, tasteOf(i)) };
});
const stat = (xs) => { // mean over listeners (the independent unit) with a 95% normal interval
  const m = mean(xs);
  return { m, ci: 1.96 * Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1) / xs.length) };
};
const windowMean = (from, to) => (orders) => mean(orders.slice(from, to).map((o) => o.reward));

const oneSong = [{ id: 'x' }];
/** Share of new listeners given the Barista's brew, in every mood x hour x weather x suggestion. */
function coldStart(params, draws, hours = Array.from({ length: 24 }, (_, h) => h)) {
  const cells = [];
  for (const mood of MOODS) for (const hour of hours) for (const weather of WEATHERS) for (const { id } of BREWS) {
    const p = buildPalate({ rng: seeded(500_000 + cells.length) }, params);
    let hits = 0;
    for (let i = 0; i < draws; i++) hits += p.choose({ context: { mood, hour, weather }, baristaBrewId: id, songs: oneSong }).brewId === id;
    cells.push({ share: hits / draws, cell: `${mood}, ${hour}:00, ${weather}, Barista says ${id}` });
  }
  return { cells: cells.length, mean: mean(cells.map((c) => c.share)), worst: cells.reduce((a, c) => (c.share < a.share ? c : a)) };
}

/** Share still given the Barista's brew right after a single 2-star rating of it. */
function afterOneBadRating(params, draws) {
  const context = { mood: 'calm', hour: 9, weather: 'clear' };
  const p = buildPalate({ rng: seeded(700_000) }, params);
  p.learn({ decision: { version: 1, ...context, brewId: 'cold-brew', suggested: true, songId: 'y' }, reward: 0.25 });
  let hits = 0;
  for (let i = 0; i < draws; i++) hits += p.choose({ context, baristaBrewId: 'cold-brew', songs: oneSong }).brewId === 'cold-brew';
  return hits / draws;
}

// The Mixer, for a listener with no ratings and after one bad rating: does it keep every change it proposes?
const MIX_CONTEXT = { mood: 'focused', hour: 14, weather: 'clear' };
const MIX_TARGETS = { energy: 0.2, positivity: 0.5, focus: 0.9, space: 0.4, vocals: 0.1 };
const LOUD = { id: 'loud', profile: { version: 1, tempo: 140, loudness: -10, brightness: 3500, vocals: 0.9, drums: 4.5 } };
function mixKept(params, draws, badFirst) {
  const ask = (p) => p.choose({ context: MIX_CONTEXT, baristaBrewId: 'latte', songs: [LOUD], targets: MIX_TARGETS });
  const all = mix({ targets: MIX_TARGETS, profile: LOUD.profile, brewId: 'latte', recipe: brewRecipe('latte') }).changes.length;
  let kept = 0;
  let latte = 0;
  for (let i = 0; i < draws; i++) {
    const p = buildPalate({ rng: seeded(800_000 + i) }, params);
    if (badFirst) {
      const c = ask(p);
      if (c.brewId === 'latte') p.learn({ decision: c.decision, reward: 0.25 });
    }
    const c = ask(p);
    if (c.brewId !== 'latte') continue;
    latte += 1;
    kept += c.changes.length;
  }
  return { kept: latte ? kept / (latte * all) : 0, brew: latte / draws };
}

function tune() {
  const grid = { mixTrust: [0.03, 0.05, 0.1, 0.15, 0.2], mix: [0.05, 0.1, 0.15, 0.2, 0.3] };
  const rows = [];
  for (const mixTrust of grid.mixTrust) for (const mixSd of grid.mix) {
    const params = { ...DEFAULTS, mixTrust, mix: mixSd };
    const fresh = mixKept(params, 300, false);
    const bad = mixKept(params, 300, true);
    const row = { mixTrust, mix: mixSd, fresh: fresh.kept, afterBad: bad.kept, brewAfterBad: bad.brew };
    if (fresh.kept < 0.97 || bad.kept < 0.75 || bad.brew < 0.75) { rows.push({ ...row, score: NaN }); continue; }
    const ls = GROUPS.flatMap((g) => runGroup(palate({ params }), g, TUNE));
    const by = (t) => mean(ls.filter((l) => !t || l.taste === t).map((l) => windowMean(0, ORDERS)(l.orders)));
    rows.push({ ...row, score: by(), ...Object.fromEntries(MIX_TASTES.map((t) => [t, by(t)])) });
  }
  rows.sort((a, b) => (b.score || 0) - (a.score || 0));
  console.table(rows.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, +(+v).toFixed(3)]))));
}

function report() {
  const V1 = 'Version 1 Palate (learns the brew, no Mixer)';
  const NEW = 'Palate + Mixer (this build)';
  const policies = {
    'Random brew': fixed((step) => step.randomBrew),
    "Always the Barista's brew, same recipe on every song": fixed((step) => barista(step.ctx)),
    [V1]: palate({ mixer: false }),
    "Barista's brew + Mixer, no learning": fixed((step) => barista(step.ctx), { mixer: true }),
    [NEW]: palate(),
    'Palate + Mixer, 40% of orders rated': palate({ ratedShare: 0.4 }),
    'Best possible (knows the taste)': best(),
  };
  const groupNames = { agrees: 'Barista already right', partly: 'Barista right in about half of moods', disagrees: 'Barista wrong' };
  const tasteNames = { fits: 'Wants what the message asks for, on every song', partly: 'Wants all but one of those changes', ignores: 'Judges only the brew (version 1 taste)' };
  const f = ({ m, ci }) => `${m.toFixed(3)} ± ${ci.toFixed(3)}`;
  const signed = ({ m, ci }) => `${m >= 0 ? '+' : '−'}${Math.abs(m).toFixed(3)} ± ${ci.toFixed(3)}`;
  const t0 = Date.now();
  const runs = Object.fromEntries(Object.entries(policies).map(([n, p]) => [n, GROUPS.flatMap((g) => runGroup(p, g, REPORT).map((l) => ({ ...l, group: g })))]));
  console.error(`simulated in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  const windows = [[0, 10], [40, 60], [0, 60]];
  const out = [];
  const table = (title, keep) => {
    const n = runs[NEW].filter(keep).length;
    out.push(`### ${title}, ${n} listeners`, '', '| Policy | First 10 orders | Last 20 orders | All 60 |', '|---|---|---|---|');
    for (const name of Object.keys(policies)) {
      const ls = runs[name].filter(keep);
      out.push(`| ${name} | ${windows.map(([a, b]) => f(stat(ls.map((l) => windowMean(a, b)(l.orders))))).join(' | ')} |`);
    }
    out.push('');
  };
  table('All listeners (equal mix of groups and Mixer tastes; the mix is arbitrary)', () => true);
  for (const [t, title] of Object.entries(tasteNames)) table(`Mixer taste: ${title}`, (l) => l.taste === t);
  for (const [g, title] of Object.entries(groupNames)) table(`Barista group: ${title}`, (l) => l.group === g);

  out.push('### Paired difference (same listeners, same orders)', '', '| Listeners | Compared with | First 10 | Last 20 | All 60 |', '|---|---|---|---|---|');
  for (const base of ["Always the Barista's brew, same recipe on every song", V1]) {
    for (const [key, title] of [['all', 'All'], ...Object.entries(tasteNames)]) {
      const idx = runs[NEW].map((l, i) => i).filter((i) => key === 'all' || runs[NEW][i].taste === key);
      out.push(`| ${title} | ${base} | ${windows.map(([a, b]) => signed(stat(idx.map((i) => windowMean(a, b)(runs[NEW][i].orders) - windowMean(a, b)(runs[base][i].orders))))).join(' | ')} |`);
    }
  }
  const pct = (x) => `${(100 * x).toFixed(1)}%`;
  const share = (keep, fn) => pct(mean(runs[NEW].filter(keep).flatMap((l) => l.orders.map(fn))));
  const keptShare = (keep, from, to) => {
    const orders = runs[NEW].filter(keep).flatMap((l) => l.orders.slice(from, to));
    return pct(orders.reduce((s, o) => s + o.kept, 0) / Math.max(1, orders.reduce((s, o) => s + o.proposed, 0)));
  };
  out.push('', `### What ${NEW} did`, '', "| Listeners | Served the Barista's brew | Orders marked explored | Mixer changes kept, first 10 | Mixer changes kept, last 20 |", '|---|---|---|---|---|');
  for (const [key, title] of Object.entries(tasteNames)) {
    const keep = (l) => l.taste === key;
    out.push(`| ${title} | ${share(keep, (o) => +o.followed)} | ${share(keep, (o) => +o.explored)} | ${keptShare(keep, 0, 10)} | ${keptShare(keep, 40, 60)} |`);
  }
  const cold = coldStart(DEFAULTS, 1000);
  out.push('', `New listener, zero ratings, all ${cold.cells} combinations of mood, hour, weather and suggestion, 1,000 draws each: the Barista's brew was served ${pct(cold.mean)} of the time. Worst cell: ${pct(cold.worst.share)} (${cold.worst.cell}).`, '',
    `After a single 2-star rating of the Barista's brew, it is still served ${pct(afterOneBadRating(DEFAULTS, 2000))} of the time in the same context.`, '',
    `The Mixer's proposed changes for a loud, fast, sung song: a new listener gets ${pct(mixKept(DEFAULTS, 2000, false).kept)} of them. After one 2-star rating of such an order, ${pct(mixKept(DEFAULTS, 2000, true).kept)} of them, and the Barista's brew is still served ${pct(mixKept(DEFAULTS, 2000, true).brew)} of the time.`);
  const tables = out.join('\n');
  console.log(tables);
  const notes = readFileSync(new URL('./RESULTS.template.md', import.meta.url), 'utf8');
  writeFileSync(new URL('./RESULTS.md', import.meta.url), notes.replace('{{SETTINGS}}', () => JSON.stringify(DEFAULTS)).replace('{{TABLES}}', () => tables));
}

if (process.argv.includes('--tune')) tune();
else report();
