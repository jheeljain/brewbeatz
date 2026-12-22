const TTL_MS = 10 * 60_000;
const FAILURE_TTL_MS = 30_000;
const MAX_ENTRIES = 200;
const UNKNOWN = Object.freeze({ weather: 'unknown', tempC: null });

/** WMO weather code -> one of the shared WEATHERS. */
export function weatherFromCode(code) {
  if (!Number.isInteger(code)) return 'unknown';
  if (code === 0 || code === 1) return 'clear';
  if (code === 2 || code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95 && code <= 99) return 'storm';
  return 'unknown';
}

/** Coordinates arrive already rounded, and live only in this short in-memory cache. */
export function createWeather({ fetch = globalThis.fetch, timeoutMs = 4000, now = Date.now } = {}) {
  const cache = new Map(); // "lat,lon" -> { until, result: Promise }

  async function load(lat, lon) {
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code`;
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error('bad status');
      const { current } = await res.json();
      const temp = current?.temperature_2m;
      return { weather: weatherFromCode(current?.weather_code), tempC: Number.isFinite(temp) ? temp : null };
    } catch {
      return UNKNOWN;
    }
  }

  return {
    async current({ lat, lon }) {
      const key = `${lat},${lon}`;
      const time = now();
      for (const [k, e] of cache) if (e.until <= time) cache.delete(k);
      const hit = cache.get(key);
      if (hit) return hit.result;
      if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value);
      const entry = { until: time + TTL_MS, result: load(lat, lon) };
      cache.set(key, entry);
      const result = await entry.result;
      if (result === UNKNOWN) entry.until = now() + FAILURE_TTL_MS;
      return result;
    },
  };
}
