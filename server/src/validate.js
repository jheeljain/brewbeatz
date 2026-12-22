import { LIMITS, MOODS, STEMS, STEM_LIMITS, WEATHERS, brewById, clampRecipe } from '@brewbeatz/shared';
import { ApiError } from './errors.js';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const isUuid = (v) => typeof v === 'string' && UUID.test(v);

const bad = (message) => { throw new ApiError(400, 'invalid_request', message); };
const absent = (v) => v === undefined || v === null;

const body = (b) => (b && typeof b === 'object' && !Array.isArray(b) ? b : bad('Send a JSON object.'));
const oneOf = (v, list, name) => (list.includes(v) ? v : bad(`${name} must be one of: ${list.join(', ')}.`));
const hourOf = (v) => (Number.isInteger(v) && v >= 0 && v <= 23 ? v : bad('hour must be a whole number from 0 to 23.'));
const uuidOf = (v) => (isUuid(v) ? v.toLowerCase() : bad('orderId must be a UUID.'));

export function parseUserId(v) {
  if (!isUuid(v)) throw new ApiError(400, 'invalid_user', 'The x-user-id header must be a UUID.');
  return v.toLowerCase();
}

export function parseOrder(raw) {
  const b = body(raw);
  if (!absent(b.text) && (typeof b.text !== 'string' || b.text.length > 200)) bad('text must be at most 200 characters.');
  const text = b.text?.trim() || null;
  const mood = absent(b.mood) ? null : oneOf(b.mood, MOODS, 'mood');
  if (!text && !mood) bad('Send text or a mood.');
  return { text, mood, hour: hourOf(b.hour), weather: oneOf(b.weather, WEATHERS, 'weather') };
}

export function parseRating(raw) {
  const { rating } = body(raw);
  return Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : bad('rating must be a whole number from 1 to 5.');
}

function parseRecipe(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r) || !r.stems || typeof r.stems !== 'object') bad('recipe is incomplete.');
  const inRange = (v, [lo, hi], name) => {
    if (typeof v !== 'number' || !(v >= lo && v <= hi)) bad(`recipe.${name} must be a number from ${lo} to ${hi}.`);
  };
  for (const [k, limits] of Object.entries(LIMITS)) inRange(r[k], limits, k);
  for (const s of STEMS) inRange(r.stems[s], STEM_LIMITS, `stems.${s}`);
  if (typeof r.build !== 'boolean') bad('recipe.build must be true or false.');
  return clampRecipe(r); // drops unknown keys
}

export function parseSavedRecipe(raw, songs) {
  const b = body(raw);
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name || name.length > 60) bad('name must be 1 to 60 characters.');
  if (typeof b.brewId !== 'string' || !brewById(b.brewId)) bad('brewId is not a known brew.');
  if (typeof b.songId !== 'string' || !songs.some((s) => s.id === b.songId)) bad('songId is not a known song.');
  return {
    name, songId: b.songId, brewId: b.brewId, recipe: parseRecipe(b.recipe),
    mood: absent(b.mood) ? null : oneOf(b.mood, MOODS, 'mood'),
    hour: absent(b.hour) ? null : hourOf(b.hour),
    weather: absent(b.weather) ? 'unknown' : oneOf(b.weather, WEATHERS, 'weather'),
    orderId: absent(b.orderId) ? null : uuidOf(b.orderId),
  };
}

export function parseCoordinates(query) {
  const read = (v, max, name) => {
    const n = typeof v === 'string' && /^[+-]?\d{1,3}(\.\d{1,20})?$/.test(v) ? Number(v) : NaN;
    if (!(Math.abs(n) <= max)) bad(`${name} must be a number from -${max} to ${max}.`);
    return Math.round(n * 10) / 10 || 0; // about 11 km; also turns -0 into 0
  };
  return { lat: read(query.lat, 90, 'lat'), lon: read(query.lon, 180, 'lon') };
}
