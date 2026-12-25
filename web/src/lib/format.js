export function clock(seconds) {
  const s = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function spokenTime(seconds) {
  const s = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const m = Math.floor(s / 60);
  const rest = `${s % 60} second${s % 60 === 1 ? '' : 's'}`;
  return m ? `${m} minute${m === 1 ? '' : 's'} ${rest}` : rest;
}

export const percent = (v) => `${Math.round(v * 100)}%`;
export const times = (v) => `${v.toFixed(2)}×`;
export const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Only http(s) links are ever rendered. */
export function safeLink(url) {
  if (typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch { return null; }
}

const SKY = { clear: 'Clear sky', cloudy: 'Cloudy', rain: 'Rain', storm: 'Storm', snow: 'Snow', fog: 'Fog' };
export function weatherText({ weather, tempC }) {
  const sky = SKY[weather];
  if (!sky) return null;
  return Number.isFinite(tempC) ? `${sky}, ${Math.round(tempC)} °C` : sky;
}

const list = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
// What the song is like, and what was done about it.
const CHANGES = {
  'song-too-fast': ['fast', 'slowed it down'], 'song-too-slow': ['slow', 'sped it up'],
  'song-too-intense': ['lively', 'softened the drums'], 'song-too-gentle': ['gentle', 'lifted the drums'],
  'song-too-bright': ['bright', 'made it mellower'], 'song-too-dark': ['mellow', 'made it brighter'],
  'vocals-unwanted': [null, 'took the vocals out'], 'vocals-wanted': [null, 'brought the vocals up'],
};

/** One plain sentence about what was changed for this song, or null when nothing was. */
export function changesText(changes) {
  const known = (Array.isArray(changes) ? changes : []).map((c) => CHANGES[c?.because]).filter(Boolean);
  if (!known.length) return null;
  const traits = known.map(([trait]) => trait).filter(Boolean);
  const done = list(known.map(([, did]) => did));
  return traits.length ? `This song is a little ${list(traits)} for your mood, so we ${done}.` : `We ${done} to suit your mood.`;
}
