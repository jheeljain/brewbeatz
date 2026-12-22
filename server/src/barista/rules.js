import { BREWS, MOODS, TARGETS, clampTargets } from '@brewbeatz/shared';

// Each entry: [mood it points to, mood when negated, weight, words and phrases].
// "not happy" points to sad, while "can't sleep" still points to calm.
const MOOD_WORDS = [
  ['happy', 'sad', 2, 'happy|khush|khushi|joyful|cheerful|great|awesome|amazing|smiling|celebrate|celebrating|celebration|birthday|excited|mazaa|maza|mast|masti|fun|not bad|खुश|खुशी|😊|😄|😁|🎉|🥳'],
  ['happy', 'sad', 1, 'good|nice|fine|okay|accha|acha|achha|badhiya|sunny|cant wait'],
  ['sad', 'happy', 2, 'sad|udaas|udas|dukhi|dukh|gham|depressed|heartbroken|heartbreak|breakup|broke up|dil toota|dil toot gaya|lonely|alone|akela|akeli|crying|cry|rona|ro raha|ro rahi|tears|miss you|missing|yaad aa rahi|upset|hurt|unhappy|gloomy|low|down|miserable|उदास|दुखी|अकेला|अकेली|😢|😭|💔|😞'],
  ['sad', 'happy', 1, 'bad|bura|kharab|bored|boring|bore|mann nahi lag|man nahi lag'],
  ['calm', 'calm', 2, 'calm|calm down|slow down|relax|relaxed|relaxing|chill|chilling|peace|peaceful|sukoon|sukun|shanti|shaant|shant|aaram|aram|sleep|sleeping|neend|nind|sona hai|unwind|quiet|soothing|meditate|meditation|नींद|शांति|सुकून|😴|😌'],
  ['calm', 'energetic', 2, 'tired|exhausted|sleepy|drained|thak|thaka|thaki|thak gaya|thak gayi|thaka hua|thakan|neend aa rahi|nind aa rahi|थक|थका|थकान'],
  ['calm', 'happy', 2, 'stress|stressed|stressful|anxious|anxiety|worried|nervous|overwhelmed|tension|pareshan|gussa|angry|परेशान|गुस्सा'],
  ['energetic', 'calm', 2, 'energetic|energy|energised|energized|pumped|hype|hyped|gym|workout|run|running|dance|dancing|party|naach|nachna|josh|power|motivated|motivation|fast|नाच|जोश|🔥|💪|💃'],
  ['focused', 'calm', 2, 'focus|focused|focusing|concentrate|concentrating|concentration|study|studying|studies|padhai|padhna|padh raha|padh rahi|exam|exams|homework|assignment|assignments|deadline|deadlines|coding|code|work|working|kaam|dhyan|productive|distracted|पढ़ाई|पढ़ना|काम|📚|💻'],
  ['romantic', null, 2, 'romantic|romance|pyaar|pyar|ishq|mohabbat|in love|date|date night|girlfriend|boyfriend|crush|valentine|anniversary|jaan|प्यार|इश्क|मोहब्बत|😍|🥰|❤|💕'],
  ['romantic', null, 1, 'love|dil'],
];
const BREW_WORDS = [
  ['espresso', 3, 'espresso|fast|gym|workout|running|dance|dancing|party|nachna|naach|punchy|loud|upbeat'],
  ['cold-brew', 3, 'slow|slowed|slowed down|deep|dreamy|spacious|reverb|sleep|sleeping|neend|nind|sona hai|late night|raat|midnight|नींद|रात'],
  ['pour-over', 3, 'pour over|build up|builds up|slowly build|one by one|gradual|gradually|acoustic|subah|morning|sunrise|सुबह|dheere dheere'],
  ['latte', 3, 'lofi|lo fi|cozy|cosy|warm|soft|chai|baarish|barish|rainy|blanket|बारिश'],
  ['decaf', 4, 'instrumental|no vocals|without vocals|no lyrics|without lyrics|no words|no singing|bina awaaz|only music|karaoke'],
  // A brew asked for by name beats everything else.
  ['espresso', 9, 'an espresso|espresso'], ['cold-brew', 9, 'cold brew'], ['pour-over', 9, 'pour over'], ['latte', 9, 'latte'], ['decaf', 9, 'decaf'],
];

const NEGATORS = new Set('not no never without dont doesnt didnt isnt aint arent wasnt wont cant cannot couldnt hardly nahi nahin nhi mat नहीं मत'.split(' ').map(norm));
const HINDI_NEGATORS = new Set('nahi nahin nhi mat नहीं मत'.split(' ').map(norm)); // these follow the word: "khush nahi hoon"
const CANT = new Set(['cant', 'cannot', 'couldnt', 'not', ...HINDI_NEGATORS]);
const BREAKS = new Set(['.', 'but', 'lekin', 'par', 'magar', 'just', 'only', 'bas', 'although', 'though']);
const JOINERS = new Set(['or', 'nor', 'ya']);
const REACH = 4; // how many words a negator can look ahead

function norm(s) { return s.normalize('NFKC').toLowerCase(); }

/** phrase -> { moods: [mood, negated, weight][], brews: [brewId, weight][] } */
const VOCAB = new Map();
let longest = 1;
const entry = (phrase) => {
  const key = norm(phrase);
  longest = Math.max(longest, key.split(' ').length);
  if (!VOCAB.has(key)) VOCAB.set(key, { moods: [], brews: [] });
  return VOCAB.get(key);
};
for (const [mood, not, weight, words] of MOOD_WORDS) for (const w of words.split('|')) entry(w).moods.push([mood, not, weight]);
for (const [brew, weight, words] of BREW_WORDS) for (const w of words.split('|')) entry(w).brews.push([brew, weight]);
for (const w of ['cant stop']) entry(w); // known, but says nothing by itself

function tokenize(text) {
  const clean = norm(text).replace(/['’‘`]/g, '').replace(/\ufe0f/g, '');
  const raw = clean.match(/[\p{L}\p{M}\p{N}]+|\p{Extended_Pictographic}|[.,;:!?\n]/gu) ?? [];
  return raw.map((t) => {
    if (/^[.,;:!?\n]$/.test(t)) return '.';
    if (VOCAB.has(t) || !/(.)\1\1/u.test(t)) return t;
    const two = t.replace(/(.)\1{2,}/gu, '$1$1');  // "sleeeepy"
    const one = t.replace(/(.)\1{2,}/gu, '$1');    // "happyyy"
    return VOCAB.has(two) ? two : one;
  });
}

// A task still to be done outranks feeling tired; a finished one must not suggest concentrating.
const wordsRe = (list) => new RegExp(` (${norm(list)}) `, 'u');
const TASK = wordsRe('study|studying|studies|padhai|padhna|exam|exams|homework|assignment|assignments|deadline|deadlines|पढ़ाई|पढ़ना');
const LOOSE_TASK = wordsRe('work|kaam|coding|code|काम'); // a task only when it is said to be waiting
const RESTING = / (need|have|want) to (relax|rest|sleep|chill|unwind) /gu;
const RELEASED = wordsRe('no need to|dont need to|dont have to|tired of|tired from|break from|se thak');
const TO_DO = wordsRe('need to|have to|has to|got to|gotta|must|should|to finish|to do|to submit|to complete|due|pending|baki|baaki|left'
  + '|not finished|not done|havent finished|havent done|nahi hua|nahi hui|nahi kiya|khatam nahi|karna hai|karni hai|karne hai|karne hain|padhna hai|likhna hai|करना है|करनी है|पढ़ना है');
const DONE = wordsRe('finished|done|over|completed|submitted|after|went|was|were|khatam|khatm|ho gaya|ho gayi|ho gaye|ho chuka|ho chuki|kar liya|kar li|ke baad|tha|thi|the end|खत्म|हो गया|हो गई');
const CLAUSE_ENDS = new Set(['.', 'but', 'lekin', 'par', 'magar', 'and', 'aur', 'so']);

/** What a clause says about a task: 'todo' (must be done), 'mentioned', 'done' or null. */
function taskIn(words) {
  const clause = ` ${words.join(' ')} `.replace(RESTING, ' ');
  if (!TASK.test(clause) && !LOOSE_TASK.test(clause)) return null;
  if (RELEASED.test(clause)) return 'done';
  if (TO_DO.test(clause)) return 'todo';
  if (DONE.test(clause)) return 'done';
  return TASK.test(clause) ? 'mentioned' : null;
}

/** The task state of the clause each token stands in. */
function taskStates(tokens) {
  const states = [];
  let start = 0;
  for (let i = 0; i <= tokens.length; i += 1) {
    if (i < tokens.length && !CLAUSE_ENDS.has(tokens[i])) continue;
    states.push(...Array(i - start + 1).fill(taskIn(tokens.slice(start, i))));
    start = i + 1;
  }
  return states;
}

/** Turns text into a list of { hit, word } items, longest phrases first. */
function parse(text) {
  const tokens = tokenize(text);
  const tasks = taskStates(tokens);
  const items = [];
  for (let i = 0; i < tokens.length;) {
    let n = Math.min(longest, tokens.length - i);
    while (n > 0 && !VOCAB.has(tokens.slice(i, i + n).join(' '))) n -= 1;
    if (n) items.push({ hit: VOCAB.get(tokens.slice(i, i + n).join(' ')), negator: null, task: tasks[i] });
    else items.push({ word: tokens[i] });
    i += n || 1;
  }
  return items;
}

function markNegations(items) {
  items.forEach((item, i) => {
    if (!item.word || !NEGATORS.has(item.word)) return;
    if (HINDI_NEGATORS.has(item.word)) {
      const before = [items[i - 1], items[i - 2]];
      const target = before[0]?.hit ? before[0] : (before[0] && !BREAKS.has(before[0].word) && before[1]?.hit ? before[1] : null);
      if (target) { target.negator = item.word; return; }
    }
    if (['just', 'only'].includes(items[i + 1]?.word)) return; // "not just happy"
    for (let j = i + 1; j < items.length && j <= i + REACH; j += 1) {
      if (BREAKS.has(items[j].word)) return;
      if (!items[j].hit) continue;
      items[j].negator = item.word;
      while (JOINERS.has(items[j + 1]?.word) && items[j + 2]?.hit) { j += 2; items[j].negator = item.word; }
      return;
    }
  });
}

const zeros = (keys) => Object.fromEntries(keys.map((k) => [k, 0]));
const best = (scores) => Object.entries(scores).reduce((a, b) => (b[1] > a[1] ? b : a));

const isNight = (h) => h >= 22 || h < 5;
const isMorning = (h) => h >= 5 && h < 11;

function fallbackMood(hour, weather) {
  if (weather === 'storm' || weather === 'rain' || weather === 'fog') return 'calm';
  if (isNight(hour)) return 'calm';
  if (weather === 'snow') return 'romantic';
  if (isMorning(hour)) return 'happy';
  if (hour < 17) return 'focused';
  return weather === 'clear' ? 'energetic' : 'happy';
}

const MOOD_BREWS = {
  calm: { latte: 2, 'cold-brew': 2 },
  happy: { espresso: 2, 'pour-over': 1.6, latte: 1 },
  sad: { latte: 2, 'cold-brew': 1.9 },
  energetic: { espresso: 4 },
  focused: { decaf: 4 },
  romantic: { 'pour-over': 2, latte: 1.8 },
};

/** What the words say: mood and brew scores, plus whether a task is waiting, finished, or they are tired or want rest. */
function readSignals(text) {
  const moods = zeros(MOODS);
  const brews = zeros(BREWS.map((b) => b.id));
  const items = text ? parse(text) : [];
  markNegations(items);
  let todo = false;       // a task they say they must do
  let mentioned = false;  // a task they only bring up
  let finished = false;   // a task they say is done
  let wantsRest = false;
  let tired = false;
  for (const { hit, negator, task } of items) {
    if (!hit) continue;
    const isFocus = hit.moods.some(([m]) => m === 'focused');
    if (isFocus && task === 'done') { moods.happy += 1; finished = true; continue; }
    if (task === 'todo') todo = true;
    if (isFocus && task === 'mentioned' && !negator) mentioned = true;
    if (!negator && hit.moods.some(([m, not]) => m === 'calm' && not === 'calm')) wantsRest = true;
    if (!negator && hit.moods.some(([m, not]) => m === 'calm' && not === 'energetic')) tired = true;
    for (const [is, isNot, weight] of hit.moods) {
      const wantsFocus = is === 'focused' && CANT.has(negator); // "can't focus" asks for focus
      const points = !negator || wantsFocus ? is : isNot;
      // What someone is not says less than what they are.
      if (points) moods[points] += points === is ? weight : weight / 2;
    }
    for (const [brew, weight] of hit.brews) {
      const wantsSleep = hit.moods.some(([m, not]) => m === not); // "neend nahi aa rahi"
      brews[brew] += negator && !wantsSleep ? -weight : weight;
    }
  }
  const hasGoal = todo || (mentioned && !wantsRest);
  return { moods, brews, hasGoal, finished: finished && !hasGoal, wantsRest, tired };
}

// Where each mood starts: energy, positivity, focus, space, vocals.
const MOOD_TARGETS = {
  calm: [0.25, 0.55, 0.4, 0.7, 0.5],
  happy: [0.7, 0.85, 0.3, 0.4, 0.75],
  sad: [0.3, 0.25, 0.3, 0.6, 0.6],
  energetic: [0.9, 0.7, 0.3, 0.3, 0.7],
  focused: [0.4, 0.5, 0.85, 0.4, 0.15],
  romantic: [0.45, 0.7, 0.25, 0.55, 0.75],
};
// How each brew nudges them.
const BREW_NUDGES = {
  espresso: { energy: 0.15, space: -0.1 },
  'cold-brew': { energy: -0.15, space: 0.2 },
  'pour-over': { space: 0.05 },
  latte: { energy: -0.1, space: 0.05 },
  decaf: { focus: 0.1, vocals: -1 },
};

/** Targets from a mood and brew, adjusted by what the words said and by the hour and weather. */
function targetsFrom({ mood, brewId, hour, weather, signals }) {
  const t = Object.fromEntries(TARGETS.map((k, i) => [k, MOOD_TARGETS[mood][i]]));
  for (const [k, d] of Object.entries(BREW_NUDGES[brewId] ?? {})) t[k] += d;
  if (signals.tired) t.energy -= 0.15;
  if (signals.hasGoal) { t.focus = Math.max(t.focus, 0.8); t.vocals = Math.min(t.vocals, 0.2); }
  else if (signals.wantsRest || signals.finished) t.focus = Math.min(t.focus, 0.3);
  if (isNight(hour)) { t.energy -= 0.05; t.space += 0.05; }
  if (['rain', 'storm', 'fog'].includes(weather)) t.space += 0.05;
  return clampTargets(t);
}

/**
 * Targets for a mood and brew someone else chose (Gemini), using what the words say.
 * readTargets({ text, mood, brewId, hour, weather }) -> Targets
 */
export function readTargets({ text = null, mood, brewId, hour, weather }) {
  return targetsFrom({ mood, brewId, hour, weather, signals: readSignals(text) });
}

/** The Barista without AI: word scores, then the time of day and the weather. */
export function understandByRules({ text = null, mood = null, hour, weather }) {
  const signals = readSignals(text);
  const { moods, brews, hasGoal } = signals;
  if (hasGoal) moods.focused = Math.max(moods.focused, moods.calm + 1);

  const [topMood, score] = best(moods);
  const finalMood = mood ?? (score > 0 ? topMood : fallbackMood(hour, weather));

  for (const [brew, points] of Object.entries(MOOD_BREWS[finalMood])) brews[brew] += points;
  if (hasGoal && finalMood === 'focused') brews.decaf += 4; // sleepy or rainy words must not pick the brew
  if (isNight(hour)) brews['cold-brew'] += 0.6;
  else if (isMorning(hour)) brews['pour-over'] += 0.6;
  else if (hour >= 17) brews.latte += 0.1;
  if (['rain', 'snow', 'fog'].includes(weather)) brews.latte += 0.5;
  if (weather === 'storm') brews['cold-brew'] += 0.5;

  const brewId = best(brews)[0];
  return { mood: finalMood, brewId, targets: targetsFrom({ mood: finalMood, brewId, hour, weather, signals }) };
}
