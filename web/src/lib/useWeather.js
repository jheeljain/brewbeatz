import { useCallback, useState } from 'react';
import { api } from './api.js';

/** Weather is only looked up after a tap, and an order never depends on it. */
export function useWeather(say) {
  const [state, setState] = useState({ status: 'off', weather: 'unknown', tempC: null });

  const ask = useCallback(async () => {
    setState({ status: 'asking', weather: 'unknown', tempC: null });
    try {
      const place = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 10_000, maximumAge: 1_800_000 });
      });
      const found = await api.weather(place.coords.latitude, place.coords.longitude);
      if (!found?.weather || found.weather === 'unknown') throw new Error('unknown');
      setState({ status: 'on', weather: found.weather, tempC: found.tempC });
      say('Weather added.');
    } catch {
      setState({ status: 'missing', weather: 'unknown', tempC: null });
      say('No weather found. You can order without it.');
    }
  }, [say]);

  const forget = useCallback(() => setState({ status: 'off', weather: 'unknown', tempC: null }), []);
  return { ...state, ask, forget };
}
