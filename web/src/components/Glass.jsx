import { useEffect, useRef } from 'react';
import { layerHeights, POUR_ORDER } from '../lib/mix.js';

const W = 300;
const BASE = 392;
const FULL = 330;
const COLOURS = { bass: '#36101c', drums: '#a81c3d', other: '#d98a45', vocals: '#fff6e3' };
const TEXT = { bass: '#fff6e3', drums: '#fff6e3', other: '#36101c', vocals: '#36101c' };
const LABELS = { bass: 'Bass', drums: 'Drums', other: 'Other', vocals: 'Vocals' };
const EMPTY = { vocals: 0, drums: 0, bass: 0, other: 0 };
const INSIDE = 'M49 22H251L227 380Q225 392 213 392H87Q75 392 73 380Z';

function wave(top, height, phase, k) {
  let d = `M0 ${BASE + 10}V${top.toFixed(1)}`;
  for (let x = 0; x <= W; x += 15) {
    d += `L${x} ${(top + Math.sin(x / (34 + k * 9) + phase * (k % 2 ? 1 : -1) + k) * height).toFixed(1)}`;
  }
  return `${d}V${BASE + 10}Z`;
}

/** The mix as a layered drink. Layer depth is each part's level; the surface moves with the music. */
export default function Glass({ stems, active, pouring, speed = 1, getLevels }) {
  const layers = useRef({});
  const labels = useRef({});
  const drawn = useRef(null);
  const stream = useRef(null);
  const live = useRef({});
  live.current = { stems: stems ?? EMPTY, speed, getLevels };

  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const now = (drawn.current ??= { heights: POUR_ORDER.map(() => 0), lift: POUR_ORDER.map(() => 0), phase: 0 });
    let frame = 0;
    let last = performance.now();

    function draw(time) {
      frame = 0;
      const dt = Math.min(0.05, (time - last) / 1000);
      last = time;
      const calm = still.matches;
      const target = layerHeights(live.current.stems, FULL);
      const levels = active ? live.current.getLevels?.() : null;
      let moving = false;
      now.phase += active && !calm ? dt * 3.2 * live.current.speed : 0;
      let top = BASE;
      POUR_ORDER.forEach((part, i) => {
        const gap = target[i] - now.heights[i];
        now.heights[i] = calm || Math.abs(gap) < 0.4 ? target[i] : now.heights[i] + gap * Math.min(1, dt * 7);
        const goal = levels ? Math.min(1, Math.max(0, levels[part] || 0)) : 0;
        const pull = goal - now.lift[i];
        now.lift[i] = Math.abs(pull) < 0.004 ? goal : now.lift[i] + pull * Math.min(1, dt * (calm ? 2 : pull > 0 ? 18 : 6));
        if (now.heights[i] !== target[i] || now.lift[i] !== goal) moving = true;
        const h = now.heights[i];
        top -= h;
        const swell = now.lift[i] * Math.min(1, h / 24) * (calm ? 3 : 15);
        const path = layers.current[part];
        const label = labels.current[part];
        path.style.display = h < 0.5 ? 'none' : '';
        path.setAttribute('d', wave(top - swell * 0.4, swell, calm ? 0 : now.phase, i));
        label.style.display = h < 28 ? 'none' : '';
        label.setAttribute('y', (top + h / 2).toFixed(1));
      });
      stream.current.setAttribute('height', Math.max(0, top + 8).toFixed(1));
      if (active || moving) frame = requestAnimationFrame(draw);
    }

    function run() {
      cancelAnimationFrame(frame);
      frame = 0;
      if (document.hidden) return;
      last = performance.now();
      frame = requestAnimationFrame(draw);
    }
    run();
    document.addEventListener('visibilitychange', run);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', run);
    };
  }, [active, stems]);

  return (
    <svg className={`glass${pouring ? ' is-pouring' : ''}`} viewBox="0 0 300 408" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">
      <defs><clipPath id="glass-inside"><path d={INSIDE} /></clipPath></defs>
      <path d={INSIDE} fill="#e4f3f2" />
      <rect ref={stream} className="stream" x="144" y="0" width="12" height="392" rx="6" fill="#36101c" />
      <g clipPath="url(#glass-inside)">
        {[...POUR_ORDER].reverse().map((part) => (
          <path key={part} ref={(el) => { layers.current[part] = el; }} fill={COLOURS[part]} />
        ))}
        {POUR_ORDER.map((part) => (
          <text key={part} ref={(el) => { labels.current[part] = el; }} x="150" textAnchor="middle" dominantBaseline="central" fill={TEXT[part]} className="glass-label">{LABELS[part]}</text>
        ))}
      </g>
      <path d="M40 14 65 384Q67 404 87 404H213Q233 404 235 384L260 14" fill="none" stroke="#36101c" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A small still glass showing a recipe's layers. */
export function MiniGlass({ stems }) {
  const heights = layerHeights(stems, 40);
  let y = 44;
  return (
    <svg className="mini-glass" viewBox="0 0 36 48" width="36" height="48" aria-hidden="true" focusable="false">
      <path d="M3 3h30l-4 42H7z" fill="#e4f3f2" />
      {POUR_ORDER.map((part, i) => {
        const bottom = y;
        y -= heights[i];
        const inset = (at) => 3 + ((at - 3) / 42) * 4;
        return heights[i] > 0 && (
          <path key={part} fill={COLOURS[part]} d={`M${inset(y)} ${y}H${36 - inset(y)}L${36 - inset(bottom)} ${bottom}H${inset(bottom)}Z`} />
        );
      })}
      <path d="M3 3 7 45H29L33 3" fill="none" stroke="#36101c" strokeWidth="2.500" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
