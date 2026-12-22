import { createGemini } from './gemini.js';
import { readTargets, understandByRules } from './rules.js';

/**
 * understand({ text, mood, hour, weather }) -> { mood, brewId, reason|null, targets, source: 'gemini'|'rules' }
 * targets is always complete; when Gemini gives none usable, the rules read them for Gemini's mood and brew.
 * Gemini is asked only when there is text to read; a tapped mood needs no AI.
 */
export function createBarista({ apiKey = '', model, fetch, timeoutMs } = {}) {
  const ask = apiKey ? createGemini({ apiKey, model, fetch, timeoutMs }) : null;
  return {
    kind: ask ? 'gemini' : 'rules',
    async understand(request) {
      if (ask && request.text) {
        try {
          const answer = await ask(request);
          const targets = answer.targets ?? readTargets({ ...request, mood: answer.mood, brewId: answer.brewId });
          return { ...answer, targets, source: 'gemini' };
        } catch (err) {
          console.warn(`Gemini Barista: ${err.why ?? 'failed'}; used the rules instead.`);
        }
      }
      return { ...understandByRules(request), reason: null, source: 'rules' };
    },
  };
}
