// node simulate.mjs         held-out evaluation, writes RESULTS.md
// node simulate.mjs --tune  random search over the prior settings, on the tuning seeds only
import { readFileSync, writeFileSync } from 'node:fs';
import { BREWS, MOODS, WEATHERS } from '@brewbeatz/shared';
import { DEFAULTS } from './src/model.js';
import { buildPalate } from './src/palate.js';
import { GROUPS, ORDERS, SONGS, barista, makeListener, seeded } from './simulator.mjs';

const TUNE = { first: 1_000_000, perGroup: 100 };
const REPORT = { first: 20_000_000, perGroup: 200 }; // never used for tuning (9_000_000 was seen before the last retune)
const RECENT = 3;

// A policy gets (step, recentSongIds) and returns { brewId, songId }. Every policy avoids recent songs.
const baristaSong = (step, recent) => (step.songs.find((s) => !recent.includes(s.id)) ?? step.songs[0]).id;
const fixed = (brew) => (listener) => ({ choose: (step, recent) => ({ brewId: brew(step, listener), songId: baristaSong(step, recent) }) });
const palate = ({ params = DEFAULTS, ownSongs = true, ratedShare = 1 } = {}) => (_listener, seed) => {
  const p = buildPalate({ rng: seeded(seed ^ 0x5bd1e995) }, params);
  return {
    choose(step, recent) {
      const songs = ownSongs ? step.songs : [SONGS.find((s) => s.id === baristaSong(step, recent))];
      return p.choose({ context: step.ctx, baristaBrewId: barista(step.ctx), songs, recentSongIds: recent });
    },
    learn: (step, c, reward) => step.rates < ratedShare && p.learn({ decision: c.decision, reward }),
  };
};

function run(policy, group, seed) {
  const listener = makeListener(seed, group);
  const agent = policy(listener, seed);
  const recent = [];
  return listener.diary.map((step) => {
    const c = agent.choose(step, recent.slice(-RECENT));
    recent.push(c.songId);
    const reward = listener.rate(step, c.brewId, c.songId);
    agent.learn?.(step, c, reward);
    return { reward, explored: c.explored === true, followed: c.brewId === barista(step.ctx) };
  });
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const runGroup = (policy, group, { first, perGroup }) =>
  Array.from({ length: perGroup }, (_, i) => run(policy, group, first + GROUPS.indexOf(group) * 100_000 + i));
/** Mean over listeners (the independent unit) with a 95% normal interval. */
const stat = (xs) => {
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

function tune() {
  const r = seeded(TUNE.first);
  const from = (xs) => xs[Math.floor(r() * xs.length)];
  const grid = {
    bonus: [0.2, 0.25, 0.3, 0.4, 0.5, 0.6], explore: [0, 0.15, 0.25, 0.35, 0.5, 0.7], trust: [0, 0.1, 0.2, 0.3], brew: [0.1, 0.15, 0.2, 0.3],
    brewMood: [0.1, 0.15, 0.2, 0.3], brewHour: [0, 0.05, 0.1], brewWet: [0, 0.05, 0.1], noise: [0.15, 0.2, 0.25, 0.3],
  };
  const rows = [];
  while (rows.length < 150) {
    const params = { ...DEFAULTS, ...Object.fromEntries(Object.entries(grid).map(([k, xs]) => [k, from(xs)])) };
    if (afterOneBadRating(params, 200) < 0.75 || coldStart(params, 100, [9]).worst.share < 0.93) continue;
    const [agrees, partly, disagrees] = GROUPS.map((g) => mean(runGroup(palate({ params }), g, TUNE).map(windowMean(0, ORDERS))));
    rows.push({ score: mean([agrees, partly, disagrees]), agrees, partly, disagrees, ...Object.fromEntries(Object.keys(grid).map((k) => [k, params[k]])) });
  }
  rows.sort((a, b) => b.score - a.score);
  console.table(rows.slice(0, 12).map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, +v.toFixed(3)]))));
}

function report() {
  const policies = {
    'Random brew': fixed((step) => step.randomBrew),
    "Always the Barista's brew": fixed((step) => barista(step.ctx)),
    Palate: palate(),
    'Palate, brew choice only': palate({ ownSongs: false }),
    'Palate, 40% of orders rated': palate({ ratedShare: 0.4 }),
    'Best possible brew (knows the taste)': fixed((step, l) => l.bestBrew(step.ctx)),
  };
  const names = { agrees: 'Barista already right', partly: 'Barista right in about half of moods', disagrees: 'Barista wrong' };
  const f = ({ m, ci }) => `${m.toFixed(3)} ± ${ci.toFixed(3)}`;
  const signed = ({ m, ci }) => `${m >= 0 ? '+' : '−'}${Math.abs(m).toFixed(3)} ± ${ci.toFixed(3)}`;
  const runs = Object.fromEntries(Object.entries(policies).map(([n, p]) => [n, Object.fromEntries(GROUPS.map((g) => [g, runGroup(p, g, REPORT)]))]));
  const all = (n) => GROUPS.flatMap((g) => runs[n][g]);
  const out = [];
  for (const [g, title] of [...Object.entries(names), ['all', 'All three groups, equal mix (the mix is arbitrary)']]) {
    const get = (n) => (g === 'all' ? all(n) : runs[n][g]);
    out.push(`### ${title}, ${get('Palate').length} listeners`, '', '| Policy | First 10 orders | Last 20 orders | All 60 |', '|---|---|---|---|');
    for (const n of Object.keys(policies)) out.push(`| ${n} | ${[[0, 10], [40, 60], [0, 60]].map(([a, b]) => f(stat(get(n).map(windowMean(a, b))))).join(' | ')} |`);
    out.push('');
  }
  const base = "Always the Barista's brew";
  const diff = (n, g, a, b) => stat(runs[n][g].map((o, i) => windowMean(a, b)(o) - windowMean(a, b)(runs[base][g][i])));
  out.push("### Paired difference from always serving the Barista's brew (same listeners, same orders)", '',
    '| Group | Policy | First 10 | Last 20 | All 60 |', '|---|---|---|---|---|');
  for (const g of GROUPS) for (const n of ['Palate', 'Palate, brew choice only', 'Palate, 40% of orders rated'])
    out.push(`| ${names[g]} | ${n} | ${[[0, 10], [40, 60], [0, 60]].map(([a, b]) => signed(diff(n, g, a, b))).join(' | ')} |`);
  const cold = coldStart(DEFAULTS, 1000);
  const pct = (x) => `${(100 * x).toFixed(1)}%`;
  const share = (g, key) => `${(100 * mean(runs.Palate[g].flatMap((o) => o.map((x) => +x[key])))).toFixed(1)}%`;
  out.push('', '### What Palate did', '', "| Group | Served the Barista's brew | Orders marked explored |", '|---|---|---|',
    ...GROUPS.map((g) => `| ${names[g]} | ${share(g, 'followed')} | ${share(g, 'explored')} |`), '',
    `New listener, zero ratings, all ${cold.cells} combinations of mood, hour, weather and suggestion, 1,000 draws each: the Barista's brew was served ${pct(cold.mean)} of the time. Worst cell: ${pct(cold.worst.share)} (${cold.worst.cell}).`, '',
    `After a single 2-star rating of the Barista's brew, it is still served ${pct(afterOneBadRating(DEFAULTS, 2000))} of the time in the same context.`);
  const tables = out.join('\n');
  console.log(tables);
  const notes = readFileSync(new URL('./RESULTS.template.md', import.meta.url), 'utf8');
  writeFileSync(new URL('./RESULTS.md', import.meta.url), notes.replace('{{SETTINGS}}', () => JSON.stringify(DEFAULTS)).replace('{{TABLES}}', () => tables));
}

if (process.argv.includes('--tune')) tune();
else report();
