import { useCallback, useEffect, useRef, useState } from 'react';
import { explain } from './api.js';

/** Loads a list once, with a way to try again. The newest load wins. */
export function useList(fetchList, doing) {
  const [state, setState] = useState({ status: 'loading', list: [], error: null });
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++latest.current;
    setState((s) => ({ ...s, status: 'loading', error: null }));
    try {
      const list = await fetchList();
      if (mine === latest.current) setState({ status: 'ready', list, error: null });
    } catch (err) {
      if (mine === latest.current) setState((s) => ({ ...s, status: 'error', error: explain(err, doing) }));
    }
  }, [fetchList, doing]);
  useEffect(() => { reload(); }, [reload]);
  const change = useCallback((fn) => setState((s) => ({ ...s, list: fn(s.list) })), []);
  return { ...state, reload, change };
}
