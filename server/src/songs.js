import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { MOODS, STEMS } from '@brewbeatz/shared';
import { ROOT } from './config.js';
import { safeError } from './errors.js';

const DEFAULT_FILES = ['web/public/songs/songs.json', 'web/dist/songs/songs.json'].map((f) => resolve(ROOT, f));

const isSong = (s) => s && typeof s === 'object'
  && typeof s.id === 'string' && s.id && typeof s.title === 'string'
  && Array.isArray(s.moods) && s.moods.length > 0 && s.moods.every((m) => MOODS.includes(m))
  && STEMS.every((k) => typeof s.stems?.[k] === 'string');

const inRange = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

/**
 * The song's measured profile if it is complete and sensible, otherwise null: a song plays without one.
 * @returns {{version:1, tempo:number|null, loudness:number, brightness:number, vocals:number, drums:number}|null}
 */
export function cleanProfile(p) {
  if (!p || typeof p !== 'object' || p.version !== 1) return null;
  const ok = (p.tempo === null || inRange(p.tempo, 30, 300)) && inRange(p.loudness, -80, 0)
    && inRange(p.brightness, 20, 20000) && inRange(p.vocals, 0, 1) && inRange(p.drums, 0, 30);
  if (!ok) return null;
  const { version, tempo, loudness, brightness, vocals, drums } = p;
  return { version, tempo, loudness, brightness, vocals, drums };
}

/** Reads songs.json, again whenever the file changes. A missing or broken file means no songs, not a crash. */
export function createSongs({ files = DEFAULT_FILES, baseUrl = '' } = {}) {
  let seen = '';
  let songs = [];

  async function newest() {
    for (const file of files) {
      try {
        const { mtimeMs, size } = await stat(file);
        return { file, version: `${file}:${mtimeMs}:${size}` };
      } catch { /* try the next place */ }
    }
    return null;
  }

  return {
    async list() {
      const found = await newest();
      if (!found) { seen = ''; songs = []; return songs; }
      if (found.version === seen) return songs;
      try {
        const all = JSON.parse(await readFile(found.file, 'utf8'));
        const good = Array.isArray(all) ? all.filter(isSong) : [];
        if (!good.length || good.length !== all.length) console.warn(`songs.json: ${good.length} usable songs of ${all?.length ?? 0}`);
        const unprofiled = good.filter((s) => s.profile !== undefined && !cleanProfile(s.profile));
        if (unprofiled.length) console.warn(`songs.json: ${unprofiled.length} song(s) have an unusable profile; they play without one`);
        songs = good.map(({ profile, ...s }) => {
          const clean = cleanProfile(profile);
          return { ...s, ...(clean && { profile: clean }), stems: Object.fromEntries(STEMS.map((k) => [k, baseUrl + s.stems[k]])) };
        });
        seen = found.version;
      } catch (err) {
        console.warn(`songs.json could not be read: ${safeError(err)}`); // keep the last good list
      }
      return songs;
    },
  };
}
