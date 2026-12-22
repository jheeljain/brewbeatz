const KEY = 'brewbeatz.userId';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** A v4 UUID. randomUUID only exists on secure pages, so fall back to getRandomValues. */
export function newUuid(cryptoObj = globalThis.crypto) {
  if (typeof cryptoObj.randomUUID === 'function') return cryptoObj.randomUUID();
  const b = cryptoObj.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (n) => n.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

let remembered = null;

/** The browser's own id. Kept in memory when storage is blocked. */
export function getUserId(getStorage = () => globalThis.localStorage) {
  if (remembered) return remembered;
  try {
    const stored = getStorage().getItem(KEY);
    if (stored && UUID.test(stored)) return (remembered = stored);
  } catch { /* storage is blocked */ }
  remembered = newUuid();
  try { getStorage().setItem(KEY, remembered); } catch { /* stays in memory */ }
  return remembered;
}

export const forgetForTests = () => { remembered = null; };
