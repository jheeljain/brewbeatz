import { createGemini } from './gemini.js';
import { understandByRules } from './rules.js';

/**
 * understand({ text, mood, hour, weather }) -> { mood, brewId, reason|null, source: 'gemini'|'rules' }
 * Gemini is asked only when there is text to read; a tapped mood needs no AI.
 */
export function createBarista({ apiKey = '', model, fetch, timeoutMs } = {}) {
  const ask = apiKey ? createGemini({ apiKey, model, fetch, timeoutMs }) : null;
  return {
    kind: ask ? 'gemini' : 'rules',
    async understand(request) {
      if (ask && request.text) {
        try {
          return { ...await ask(request), source: 'gemini' };
        } catch (err) {
          console.warn(`Gemini Barista: ${err.why ?? 'failed'}; used the rules instead.`);
        }
      }
      return { ...understandByRules(request), reason: null, source: 'rules' };
    },
  };
}
