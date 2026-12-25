import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BREWS, MOODS, TARGETS, WEATHERS, brewById, clampTargets } from '@brewbeatz/shared';
import { createBarista } from '../src/barista/index.js';
import { servedReason } from '../src/barista/reason.js';
import { readTargets, understandByRules } from '../src/barista/rules.js';
import { shortlist } from '../src/barista/shortlist.js';
import { SONGS } from './helpers.js';

const read = (text, extra) => understandByRules({ text, hour: 14, weather: 'clear', ...extra });

test('rules: English, Hinglish, Hindi, emoji and negation', () => {
  const cases = {
    'I am so happy today': 'happy', 'bahut khush hoon': 'happy', 'happyyyy!!': 'happy', 'not bad': 'happy',
    'not happy': 'sad', "I'm not feeling very happy": 'sad', 'khush nahi hoon': 'sad', 'mood accha nahi hai': 'sad',
    'udaas hoon yaar': 'sad', 'dil toot gaya': 'sad', '😭😭': 'sad', 'उदास हूँ': 'sad',
    "don't want to be sad": 'happy', 'not sad, just tired': 'calm', 'not happy but energetic': 'energetic', 'khush nahi udaas hoon': 'sad',
    'not sad or lonely': 'happy', 'not just happy, ecstatic': 'happy',
    'thak gaya hoon': 'calm', 'neend nahi aa rahi': 'calm', "can't sleep": 'calm', 'sukoon chahiye': 'calm', 'नींद नहीं आ रही': 'calm',
    'gym time, josh chahiye': 'energetic', 'chalo party karte hain': 'energetic',
    'padhai karni hai': 'focused', "can't focus": 'focused', 'exam tomorrow': 'focused', 'पढ़ाई करनी है': 'focused',
    'pyaar ho gaya': 'romantic', 'date night': 'romantic', 'sleeeepy': 'calm',
  };
  for (const [text, mood] of Object.entries(cases)) assert.equal(read(text).mood, mood, text);
});

test('rules: a task still to do outranks being tired; a finished one does not count', () => {
  const todo = [
    'rainy night, bahut thak gaya, need to finish an assignment', 'so tired and sleepy but exam tomorrow', 'exhausted, have to finish work',
    'bahut thak gaya hoon lekin padhai karni hai', 'neend aa rahi hai par kal exam hai', 'assignment nahi hua, thak gaya', "tired, haven't finished my homework",
  ];
  for (const text of todo) for (const [hour, weather] of [[14, 'clear'], [23, 'rain'], [2, 'storm']]) {
    const r = read(text, { hour, weather });
    assert.deepEqual([r.mood, r.brewId], ['focused', 'decaf'], text);
    assert.ok(r.targets.focus > 0.6 && r.targets.vocals < 0.3, text);
  }
  const rest = [
    'finished my assignment, tired, want to relax', 'exam is over', "can't focus, want to sleep", 'exam khatam ho gaya, ab sona hai',
    'padhai ho gayi, bahut thak gaya', 'tired from studying', 'long day at work, so tired', "don't have to study today, chill",
    'finished my assignment need to relax',
  ];
  for (const text of rest) {
    const r = read(text);
    assert.notEqual(r.mood, 'focused', text);
    assert.ok(r.targets.focus < 0.5, text);
  }
  assert.equal(read(rest[0]).mood, 'calm');
  assert.equal(read(rest[2]).mood, 'calm');
});

test('rules: targets follow the mood, the brew and the words', () => {
  const t = (text, extra) => read(text, extra).targets;
  assert.ok(t('thak gaya hoon').energy < 0.3);
  assert.ok(t('gym time, josh chahiye').energy > 0.8);
  assert.ok(t('udaas hoon yaar').positivity < 0.4 && t('bahut khush hoon').positivity > 0.7);
  assert.ok(t('a cold brew please').space > t('gym time').space);
  assert.ok(t('sad but no vocals please').vocals < 0.1);
  // Tired with a task: low energy AND high focus.
  const both = t('rainy night, bahut thak gaya, need to finish an assignment', { hour: 23, weather: 'rain' });
  assert.ok(both.energy < 0.4 && both.focus > 0.6 && both.vocals < 0.3);
  for (const mood of [null, ...MOODS]) for (const weather of WEATHERS) for (const hour of [2, 8, 14, 20]) {
    const r = understandByRules({ text: mood ? null : 'hmm', mood, hour, weather });
    assert.deepEqual(Object.keys(r.targets), TARGETS);
    assert.deepEqual(r.targets, clampTargets(r.targets));
  }
  // For a mood and brew chosen elsewhere, the words still count.
  assert.ok(readTargets({ text: 'thak gaya, assignment karna hai', mood: 'calm', brewId: 'latte', hour: 23, weather: 'clear' }).focus > 0.6);
  assert.ok(readTargets({ text: null, mood: 'energetic', brewId: 'espresso', hour: 14, weather: 'clear' }).energy > 0.9);
});

test('rules: brews by name, by sound and by situation', () => {
  const cases = {
    'a cold brew please': 'cold-brew', 'sad but no vocals please': 'decaf', 'happy, make it lofi': 'latte',
    'gym time': 'espresso', 'padhai': 'decaf', 'pyaar': 'pour-over', 'neend nahi aa rahi': 'cold-brew', 'not espresso, happy': 'pour-over',
  };
  for (const [text, brew] of Object.entries(cases)) assert.equal(read(text).brewId, brew, text);
});

test('rules: a chosen mood wins, and unknown words get a gentle default at any hour', () => {
  assert.equal(read('so happy', { mood: 'sad' }).mood, 'sad');
  for (const hour of [2, 8, 14, 20]) for (const weather of WEATHERS) assert.equal(read('asdf qwer', { hour, weather }).mood, 'calm');
  assert.equal(read('lost my dog last week').mood, 'calm');
  const seen = new Set();
  for (const mood of [null, ...MOODS]) for (const weather of WEATHERS) for (let hour = 0; hour < 24; hour += 1) {
    const r = understandByRules({ text: mood ? null : '???', mood, hour, weather });
    assert.ok(MOODS.includes(r.mood));
    seen.add(r.brewId);
  }
  assert.equal(seen.size, BREWS.length);
});

test('shortlist puts matching songs first and is never empty', () => {
  for (const mood of MOODS) {
    const list = shortlist(SONGS, mood);
    assert.ok(list[0].moods.includes(mood) && list[1].moods.includes(mood));
  }
  assert.equal(shortlist(SONGS.slice(1, 2), 'focused').length, 1);
});

const answer = (value, extra = {}) => new Response(JSON.stringify({
  candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: typeof value === 'string' ? value : JSON.stringify(value) }] } }],
}), extra);
const gemini = (fetch, timeoutMs) => createBarista({ apiKey: 'secret-key', model: 'gemini-3.6-flash', fetch, timeoutMs });
const wish = { text: 'secret words, khush', mood: null, hour: 14, weather: 'clear' };

test('gemini: sends the key in a header and the text as data, and uses a valid answer', async () => {
  let sent;
  const targets = { energy: 0.4, positivity: 0.8, focus: 0.2, space: 0.6, vocals: 0.9 };
  const b = gemini(async (url, init) => { sent = { url, init }; return answer({ mood: 'romantic', brewId: 'latte', reason: ' Warm and\nsoft for you. ', targets }); });
  assert.deepEqual(await b.understand(wish), { mood: 'romantic', brewId: 'latte', reason: 'Warm and soft for you.', targets, source: 'gemini' });
  assert.equal(sent.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent');
  assert.equal(sent.init.headers['x-goog-api-key'], 'secret-key');
  const body = JSON.parse(sent.init.body);
  assert.ok(!body.systemInstruction.parts[0].text.includes('secret words'));
  assert.match(body.systemInstruction.parts[0].text, /task they still have to do.*outranks being tired/);
  assert.equal(JSON.parse(body.contents[0].parts[0].text).customerSaid, wish.text);
  const schema = body.generationConfig.responseFormat.text.schema;
  assert.ok(schema.required.includes('targets'));
  assert.deepEqual(schema.properties.targets.required, TARGETS);
  assert.equal((await b.understand({ ...wish, mood: 'sad' })).mood, 'sad');
});

test('gemini: every failure falls back to the rules and logs nothing private', async (t) => {
  const log = t.mock.method(console, 'warn', () => {});
  const hang = (url, { signal }) => new Promise((_, no) => { signal.addEventListener('abort', () => no(signal.reason)); });
  const failures = [
    async () => { throw new Error('secret words'); }, async () => new Response('secret words', { status: 429 }), async () => new Response('<html>'),
    async () => answer('not json'), async () => answer('null'), async () => new Response('{}'),
    async () => answer({ mood: 'angry', brewId: 'latte', reason: 'x' }), async () => answer({ mood: 'sad', brewId: 'mocha', reason: 'x' }), hang,
  ];
  for (const f of failures) {
    const keepAlive = setTimeout(() => {}, 1000);
    const r = await gemini(f, 30).understand(wish);
    clearTimeout(keepAlive);
    assert.equal(r.source, 'rules');
    assert.equal(r.mood, 'happy');
  }
  assert.equal(log.mock.callCount(), failures.length);
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map((c) => c.arguments)), /secret/);
});

test('gemini: targets are clamped, or read by the rules when unusable', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const base = { mood: 'focused', brewId: 'decaf', reason: 'Decaf keeps you on task.' };
  const ask = (targets) => gemini(async () => answer({ ...base, targets })).understand({ ...wish, text: 'thak gaya, assignment karna hai' });
  const near = await ask({ energy: 1.05, positivity: -0.05, focus: 0.9, space: 0.3, vocals: 0.1 });
  assert.equal(near.source, 'gemini');
  assert.deepEqual(near.targets, { energy: 1, positivity: 0, focus: 0.9, space: 0.3, vocals: 0.1 });
  const fromRules = readTargets({ text: 'thak gaya, assignment karna hai', mood: 'focused', brewId: 'decaf', hour: 14, weather: 'clear' });
  for (const bad of [undefined, null, 'high', { energy: 0.5 }, { energy: 80, positivity: 50, focus: 90, space: 20, vocals: 0 },
    { energy: '0.5', positivity: 0.5, focus: 0.5, space: 0.5, vocals: 0.5 }]) {
    const r = await ask(bad);
    assert.deepEqual([r.source, r.mood, r.brewId], ['gemini', 'focused', 'decaf']);
    assert.deepEqual(r.targets, fromRules);
  }
});

test('gemini: not asked when only a mood was tapped', async () => {
  const b = gemini(() => assert.fail('should not be called'));
  assert.equal((await b.understand({ text: null, mood: 'sad', hour: 1, weather: 'rain' })).source, 'rules');
});

test('the reason describes the brew as served', () => {
  const understood = { mood: 'sad', brewId: 'latte', reason: 'A warm Latte for a grey day.' };
  const served = (brewId, extra = {}) => servedReason({ understood, brewId, recipe: brewById(brewId).recipe, mood: 'sad', explored: false, ...extra });
  assert.equal(served('latte'), understood.reason);
  assert.match(served('decaf'), /Decaf, with no vocals/);
  assert.match(served('decaf', { explored: true }), /different/);
  const withVocals = structuredClone(brewById('decaf').recipe);
  withVocals.stems.vocals = 0.3;
  assert.doesNotMatch(served('decaf', { recipe: withVocals }), /no vocals/);
  const wrong = { ...understood, reason: 'An Espresso will lift you.' };
  assert.match(servedReason({ understood: wrong, brewId: 'latte', recipe: brewById('latte').recipe, mood: 'sad', explored: false }), /Latte/);
});
