import { getUserId } from './userId.js';

const TIMEOUT_MS = 25_000;

export class ApiError extends Error {
  /** @param {'offline'|'down'|'busy'|'full'|'missing'|'invalid'} kind */
  constructor(kind, status = 0) {
    super(kind);
    this.kind = kind;
    this.status = status;
  }
}

export function kindOf(status) {
  if (status === 429) return 'busy';
  if (status === 404) return 'missing';
  if (status === 409) return 'full';
  return status >= 500 ? 'down' : 'invalid';
}

async function request(path, { method = 'GET', body, signal, anonymous = false } = {}) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (!anonymous) headers['x-user-id'] = getUserId();
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), TIMEOUT_MS);
  const cancel = () => timeout.abort();
  signal?.addEventListener('abort', cancel);
  try {
    const res = await fetch(`/api${path}`, {
      method, headers, body: body && JSON.stringify(body), signal: timeout.signal,
    });
    if (!res.ok) throw new ApiError(kindOf(res.status), res.status);
    return res.status === 204 ? null : await res.json();
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError('offline');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

export const api = {
  songs: () => request('/songs', { anonymous: true }).then((r) => r.songs),
  weather: (lat, lon) => request(`/weather?lat=${lat.toFixed(1)}&lon=${lon.toFixed(1)}`),
  order: (body, signal) => request('/orders', { method: 'POST', body, signal }).then((r) => r.order),
  rate: (id, rating) => request(`/orders/${encodeURIComponent(id)}/rating`, { method: 'POST', body: { rating } }),
  recipes: () => request('/recipes').then((r) => r.recipes),
  saveRecipe: (body) => request('/recipes', { method: 'POST', body }).then((r) => r.recipe),
  deleteRecipe: (id) => request(`/recipes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

/** What to tell the person. `doing` finishes the sentence "Couldn't ...". */
export function explain(err, doing) {
  if (err?.kind === 'busy') return `Couldn’t ${doing}: too many tries in a short time. Wait a minute, then try again.`;
  if (err?.kind === 'invalid') return `Couldn’t ${doing}. Check what you entered and try again.`;
  if (err?.kind === 'full') return `Couldn’t ${doing}: your list is full. Delete a saved brew, then try again.`;
  if (err?.kind === 'offline') return `Couldn’t ${doing}. Check your connection and try again.`;
  return `Couldn’t ${doing}. Wait a moment, then try again.`;
}
