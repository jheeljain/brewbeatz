// How often does the Barista read the mood right? Run: npm run score
// Unlike the tests, this is a score that can be low. Add messages from real people to messages.json, then label them
// BEFORE running it. Do not add words to rules.js just to pass these: that only hides the problem.
import { readFileSync } from 'node:fs';
import { createBarista } from '../src/barista/index.js';
import { loadEnv, readConfig } from '../src/config.js';

loadEnv();
const { geminiKey, geminiModel } = readConfig();
const messages = JSON.parse(readFileSync(new URL('./messages.json', import.meta.url), 'utf8'));
const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

async function score(name, barista, waitMs = 0) {
  const wrong = [];
  let fellBack = 0;
  for (const { text, accept } of messages) {
    const r = await barista.understand({ text, mood: null, hour: 15, weather: 'clear' });
    if (barista.kind === 'gemini' && r.source !== 'gemini') fellBack += 1;
    if (!accept.includes(r.mood)) wrong.push(`  "${text}" -> ${r.mood}, expected ${accept.join(' or ')}`);
    if (waitMs) await pause(waitMs);
  }
  const right = messages.length - wrong.length;
  console.log(`${name}: ${right} of ${messages.length} right (${Math.round((100 * right) / messages.length)}%)`);
  if (fellBack) console.log(`  Gemini did not answer ${fellBack} of them, so the keywords were used. This is not a clean Gemini score.`);
  return wrong;
}

const calm = messages.filter((m) => m.accept.includes('calm')).length;
console.log(`Always answering "calm": ${calm} of ${messages.length} right (${Math.round((100 * calm) / messages.length)}%)`);
let wrong = await score('Keyword Barista', createBarista());
if (geminiKey) {
  console.log('Asking Gemini, slowly enough for the free plan...');
  wrong = await score(`Gemini Barista (${geminiModel})`, createBarista({ apiKey: geminiKey, model: geminiModel }), 6500);
} else console.log('No GEMINI_API_KEY in .env, so Gemini was not scored.');
console.log(`\nMissed by the last one:\n${wrong.join('\n') || '  none'}`);
