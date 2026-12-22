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
