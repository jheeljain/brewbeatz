import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

/** Loads .env from the repo root if there is one. Real environment variables win. */
export function loadEnv(file = resolve(ROOT, '.env')) {
  if (!existsSync(file)) return;
  try {
    process.loadEnvFile(file);
  } catch (err) {
    console.warn(`Could not read .env (${err.code ?? err.name}); continuing without it.`);
  }
}

const wholeNumber = (name, raw, dflt, max) => {
  if (!raw) return dflt;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > max) throw new Error(`${name} must be a whole number from 0 to ${max}.`);
  return n;
};

/** Throws an Error with a readable message when a setting is unusable. */
export function readConfig(env = process.env) {
  const get = (k) => env[k]?.trim() || '';
  const songsBaseUrl = get('SONGS_BASE_URL').replace(/\/+$/, '');
  if (songsBaseUrl) {
    let url;
    try { url = new URL(songsBaseUrl); } catch { /* reported below */ }
    if (!url || !/^https?:$/.test(url.protocol) || url.search || url.hash) {
      throw new Error('SONGS_BASE_URL must be a full http(s) address such as https://songs.example.com');
    }
  }
  return {
    port: wholeNumber('PORT', get('PORT'), 3001, 65535),
    trustProxy: wholeNumber('TRUST_PROXY', get('TRUST_PROXY'), 0, 10),
    songsBaseUrl,
    mongoUri: get('MONGODB_URI'),
    mongoDb: get('MONGODB_DB') || 'brewbeatz',
    geminiKey: get('GEMINI_API_KEY'),
    geminiModel: get('GEMINI_MODEL') || DEFAULT_GEMINI_MODEL,
    dataDir: resolve(ROOT, get('DATA_DIR') || 'server/data'),
  };
}
