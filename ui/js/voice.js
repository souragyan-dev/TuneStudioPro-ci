// On-device voice / text command engine.
//
// FlowState-style "producer assist", but with no cloud AI and no API key: the
// transcript (from the browser's speech recogniser or typed into the command
// palette with Ctrl/Cmd+K) is parsed locally with deterministic rules in English,
// Persian, and Kurdish (Sorani, Kurmanji, plus Hawrami through the lexicon).
// Everything it does goes through the normal actions, so every voice command
// lands in the undo history.

import * as actions from './actions.js';
import { barTicks, TICKS_PER_QUARTER } from './store.js';
import { TUNING_PRESETS } from './tuning.js';

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export const CUSTOM_LEXICON_KEY = 'tune.voiceLexicon';

const NUMBER_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  یک: 1, دو: 2, سه: 3, چهار: 4, پنج: 5, شش: 6, هفت: 7, هشت: 8, نه: 9, ده: 10,
  یازده: 11, دوازده: 12, سیزده: 13, چهارده: 14, پانزده: 15, شانزده: 16, هفده: 17,
  هجده: 18, نوزده: 19, بیست: 20, سی: 30, چهل: 40, پنجاه: 50, شصت: 60, هفتاد: 70,
  هشتاد: 80, نود: 90, صد: 100,
  یه: 1, یەک: 1, یە: 1, یەرێ: 1, دوو: 2, دوە: 2, دوه: 2, دوۆێ: 2, سێ: 3, چوار: 4, پێنج: 5, پنج: 5, پەنج: 5, شەش: 6, شێش: 6, شش: 6, حەوت: 7, حەفت: 7, هەفت: 7, هەشت: 8, نۆ: 9, نەو: 9, دە: 10, دەه: 10,
  بیست: 20, بیس: 20, سی: 30, چل: 40, پەنجا: 50, پنجا: 50, شەست: 60, شەس: 60, حەوتا: 70, هەفتا: 70, هەشتا: 80, نەوەد: 90, نەوە: 90, سەد: 100, سەوو: 100, سا: 100,
};

export function normalizeCommand(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')   // Arabic diacritics and tatweel
    .replace(/[\u200c\u200d\u200e\u200f]/g, '')    // zero-width joiners and marks
    .replace(/[كڪ]/g, 'ک')                        // Arabic kaf → keheh (Persian / Kurdish)
    .replace(/[ىي]/g, 'ی')                        // Arabic yeh → yeh
    .replace(/ة/g, 'ه')
    .replace(/[أإآ]/g, 'ا')
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[،,.;!?؟«»"“”]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasPersian(text) {
  return /[\u0600-\u06FF]/.test(text || '');
}

/** Kurdish (Sorani / Hawrami) text carries these letters; Persian does not. */
export function detectLanguage(text) {
  const value = String(text || '');
  if (/[ەڕڵۆێڤ]/.test(value)) return 'ckb';
  if (/[\u0600-\u06FF]/.test(value)) return 'fa';
  return 'en';
}

/**
 * Phrase → canonical English command. Applied to the normalised transcript
 * before parsing. English technical words (drums, bass, export, decibel, line,
 * clip …) are never translated — only the verbs come from the language:
 * Sorani and Persian verbs are built in, and Hawrami (or any local wording)
 * comes from the custom lexicon the user edits in the voice panel.
 */
const PHRASE_ALIASES = [
  // ── Kurdish · Sorani verbs ────────────────────────────────────────────
  ['پەخش بکە', 'play'], ['پەخشکردن', 'play'], ['پەخش', 'play'], ['لێی بدە', 'play'], ['لێبدە', 'play'], ['ژەنین', 'play'],
  ['بوەستە', 'stop'], ['بوەستێنە', 'stop'], ['وەستان', 'stop'], ['ڕاگرە', 'stop'], ['ڕایگرە', 'stop'],
  ['وەستانی کاتی', 'pause'], ['پاوز', 'pause'],
  ['تۆمار بکە', 'record'], ['تۆمارکردن', 'record'], ['تۆمار', 'record'],
  ['بێ دەنگ بکە', 'mute'], ['بێدەنگ بکە', 'mute'], ['بێدەنگ', 'mute'], ['بێ دەنگ', 'mute'],
  ['بێدەنگ مەکە', 'unmute'], ['سۆلۆ مەکە', 'unsolo'],
  ['سۆلۆ بکە', 'solo'], ['سۆلۆ', 'solo'],
  ['بەرز بکەرەوە', 'turn up'], ['بەرز بکە', 'turn up'], ['بەرزتر', 'turn up'], ['بلندتر', 'turn up'], ['زیاد بکە', 'turn up'],
  ['کەم بکەرەوە', 'turn down'], ['کەم بکە', 'turn down'], ['نزم بکەرەوە', 'turn down'], ['نزم بکە', 'turn down'], ['نزمتر', 'turn down'], ['کەمتر', 'turn down'],
  ['چەپ', 'left'], ['ڕاست', 'right'], ['ناوەڕاست', 'center'],
  ['پاشەکەوت بکە', 'save'], ['پاشەکەوتکردن', 'save'], ['پاشەکەوت', 'save'],
  ['هەناردە بکە', 'export'], ['هەناردەکردن', 'export'], ['هەناردە', 'export'],
  ['گەڕاندنەوە', 'undo'], ['پاشگەزبوونەوە', 'undo'], ['بگەڕێوە', 'undo'],
  ['دووبارەکردنەوە', 'redo'],
  ['لووپ بکە', 'loop on'], ['لووپ', 'loop'], ['دووبارە بکە', 'loop on'],
  ['خێرایی', 'tempo'], ['خێرای', 'tempo'],
  ['بڕۆ بۆ سەرەتا', 'back to start'], ['دەستپێک', 'back to start'], ['سەرەتا', 'back to start'],
  ['بڕۆ بۆ', 'go to bar'], ['میزانی', 'bar'], ['میزان', 'bar'],
  ['تراکی نوێ زیاد بکە', 'add audio track'], ['تراکی نوێ', 'add audio track'],
  ['تراکی ساز', 'add instrument track'], ['تراکی سینت', 'add instrument track'],
  ['تراک بسڕەوە', 'delete track'], ['تراکەکە بسڕەوە', 'delete track'], ['بسڕەوە', 'delete track'],
  ['ئامادە بکە', 'arm'], ['جێگیر بکە', 'arm'],
  ['پارچە بکە', 'split'], ['ببڕە', 'split'], ['بڕینی', 'split'],
  ['کوانتایز', 'quantize'],
  ['میکسەر', 'mixer'], ['هێڵی کات', 'arrange'], ['تایملاین', 'arrange'],
  ['یارمەتی', 'help'],
  ['تراک', 'track'], ['لاین', 'lane'], ['لەین', 'lane'], ['line', 'lane'],
  ['ڕیڤێرب', 'reverb'], ['ریڤێرب', 'reverb'],
  ['کلیپەکە دووبارە بکە', 'duplicate clip'], ['کلیپ بسڕەوە', 'delete clip'],
  ['گەورەتر', 'zoom in'], ['بچووکتر', 'zoom out'],
  // ── Hawrami · exact wording from the user's written list (Parts 1–4) ──
  ['پەخشش کەرەۆە', 'play'], ['پەخشش کەرەوە', 'play'], ['پەخشش کەرە', 'play'], ['پەخش کەرە', 'play'], ['پەلیش کەرە', 'play'], ['پلیش کەرە', 'play'],
  ['مدرنەش', 'stop'], ['مدرنە', 'stop'], ['مدرە', 'pause'], ['پاوز کەرە', 'pause'],
  ['رکۆردش کەرە', 'record'], ['ڕێکۆردش کەرە', 'record'], ['ڕێکۆرد کەرە', 'record'], ['رێکۆرد کەرە', 'record'], ['رکوردش کەرە', 'record'],
  ['لوپەکەی', 'loop'], ['لووپەکەی', 'loop'], ['لوپەکە', 'loop'], ['لووپەکە', 'loop'], ['لوپ', 'loop'],
  ['رۆشن کەرە', 'on'], ['ڕۆشن کەرە', 'on'], ['روشن کەرە', 'on'],
  ['کۆشنەۆە', 'off'], ['کۆشنەوە', 'off'], ['گیسنەنە', 'off'], ['گیسنەنەوە', 'off'], ['خاموش کەرە', 'off'], ['کوژێنەرەوە', 'off'],
  ['گێڵەوە پەی ئەوەڵی', 'back to start'], ['گێڵەوە پەی ئەوەڵ', 'back to start'], ['گێڵەوە پەی ئەوەڵ', 'back to start'], ['بگەڕێوە بۆ ئەوەڵ', 'back to start'], ['بڕۆ بۆ ئەوەڵ', 'back to start'], ['برگرد به اول', 'back to start'],
  ['لوۆە پەی میزانوو', 'go to bar'], ['لوۆە پەی باروو', 'go to bar'], ['لوۆە پەی', 'go to bar'], ['بڕۆ بۆ میزانێ', 'go to bar'], ['بڕۆ بۆ بارێ', 'go to bar'], ['بڕۆ بۆ بار', 'go to bar'], ['بڕۆ بۆ', 'go to bar'], ['بڕۆ', 'go to bar'],
  ['تێمپۆکەی', 'tempo'], ['تەمپۆکەی', 'tempo'], ['تەمپۆکە', 'tempo'], ['تەمپۆ', 'tempo'], ['تمپۆکەی', 'tempo'],
  ['نەوەووشش', '96'],
  ['گێڵنەشۆ دماوە', 'undo'], ['گێڵەوە دماوە', 'undo'], ['گێڵەوە', 'undo'], ['گێڵنەشۆ', 'undo'], ['بۆدماوە', 'undo'], ['بگەڕێنەوە', 'undo'],
  ['دیسان وەشش کەرە', 'redo'], ['دیسان وەشش', 'redo'], ['دووبارە ئەنجام بدەوە', 'redo'], ['دووبارە کەرەوە', 'redo'],
  ['سەیوش کەرە', 'save'], ['سەیش کەرە', 'save'], ['سەیڤ کەرە', 'save'], ['سەیڤ', 'save'], ['سیف کەرە', 'save'],
  ['ئێکسپۆرت گێرە', 'export'], ['ئیکسپۆرت گێرە', 'export'], ['ئیکسپۆرت', 'export'], ['ئێکسپۆرت کەرە', 'export'], ['ئێکسپۆرت', 'export'], ['اکسپورت گیرە', 'export'],
  ['بەرەش سەر', 'turn up'], ['بەرە سەر', 'turn up'], ['بەرزش کەرە', 'turn up'], ['بەرز کەرە', 'turn up'], ['فرە کەرە', 'turn up'],
  ['بارەشەرە واری', 'turn down'], ['بارەرە واری', 'turn down'], ['بارەشەرە', 'turn down'], ['کەمش کەرە', 'turn down'], ['کەم کەرە', 'turn down'],
  ['مییوتش کەرە', 'mute'], ['مییوت کەرە', 'mute'], ['میوتش کەرە', 'mute'], ['میوت کەرە', 'mute'], ['میوت', 'mute'], ['بێدەنگ کەرە', 'mute'], ['دەنگو', 'mute'],
  ['میوتەکەش لابەرە', 'unmute'], ['میوتەکەی لابەرە', 'unmute'], ['میوتش لابەرە', 'unmute'], ['میوتەکە لابەرە', 'unmute'],
  ['دەنگەکەی بارەوە', 'unmute'], ['دەنگەکەی بگەڕێنەوە', 'unmute'], ['دەنگەکەی گەڕێنەوە', 'unmute'], ['دەنگەکە بگەڕێنەوە', 'unmute'], ['دەنگەکە گەڕێنەوە', 'unmute'],
  ['سۆلۆش کەرە', 'solo'], ['سۆلۆ کەرە', 'solo'],
  ['سۆلۆکەی لابەرە', 'unsolo'], ['سۆلۆکە لابەرە', 'unsolo'], ['سۆلۆکەی لەبار کەرە', 'unsolo'],
  ['چپ', 'left'], ['چەپ', 'left'], ['راس', 'right'], ['ڕاس', 'right'], ['راست', 'right'], ['ڕاست', 'right'], ['وەسەت', 'center'], ['دلێڕاسە', 'center'], ['ناوەڕاست', 'center'],
  ['نەرە پەی چەپی', 'left'], ['نەرە پەی چپی', 'left'], ['نەرە پەی راسی', 'right'], ['نەرە پەی ڕاسی', 'right'], ['نەرە پەی وەسەتی', 'center'],
  ['ریوربەکەی', 'reverb'], ['ڕیڤێربەکەی', 'reverb'], ['ڕیڤێربەکە', 'reverb'], ['ریڤێربەکە', 'reverb'], ['ریوربو', 'reverb'],
  ['ئیزافە کەرە', 'add'], ['ئیزافه کەرە', 'add'], ['زیاو کەرە', 'add'], ['زیال کەرە', 'add'], ['زیاد کەرە', 'add'],
  ['یوتەر', '1'], ['ترسکیە سەوتی', 'audio track'], ['ترسکیە ئێنسترومنت', 'instrument track'], ['ترسکیە', 'track'],
  ['ئێنسترومنت', 'instrument track'], ['ئینسترۆمێنت', 'instrument track'], ['ئینسترومن', 'instrument track'], ['اینسترومنت', 'instrument track'],
  ['ترژکێ', 'track'], ['ترژک', 'track'], ['تراکیە', 'track'], ['تراکێ', 'track'], ['تراک', 'track'], ['میدی', 'midi'],
  ['ئاتراکیە', 'track'], ['ئەو تراکیە', 'track'],
  ['حەزف کەرە', 'delete'], ['حەزفش کەرە', 'delete'], ['حەزف', 'delete'], ['حذف کەرە', 'delete'], ['لابەرە', 'remove'], ['لەبارە', 'remove'],
  ['بایپس کەرە', 'bypass'], ['بایپەس کەرە', 'bypass'], ['بایپاس کەرە', 'bypass'], ['بایپس کەر', 'bypass'], ['بایپەس کەر', 'bypass'],
  ['ئامادەش کەرە پەی رکۆردی', 'arm'], ['ئامادەش کەرە', 'arm'], ['ئامادە کەرە', 'arm'], ['ئامادە', 'arm'],
  ['بۆڕشش بە', 'split'], ['بڕەش', 'split'], ['بڕش بە', 'split'], ['قەت کەرە', 'split'], ['بڕە', 'split'],
  ['چاکلیپیە ئیزافە کەرەر', 'duplicate clip'], ['چاکلیپیە ئیزافە کەرە', 'duplicate clip'], ['کلیپیە ئیزافە کەرەر', 'duplicate clip'], ['کلیپیە ئیزافە کەرە', 'duplicate clip'], ['کلیپیە وەش کەرە', 'duplicate clip'], ['کلیپیەی ئیزافە کەرە', 'duplicate clip'], ['چن دانێ چا', ''],
  ['زیاو کەرەوە', 'add'], ['کەم کەرەوە', 'turn down'], ['بەرز کەرەوە', 'turn up'], ['حذف بکە', 'delete'], ['تکثیر بکە', 'duplicate'],
  ['کلیپەکەی لابەرە', 'delete clip'], ['کلیپەکەی', 'clip'], ['کلیپیە', 'clip'], ['کلیپەکە', 'clip'], ['کلیپ', 'clip'],
  ['دووبارە کەرە', 'duplicate'], ['تکثیر کەرە', 'duplicate'],
  ['کوانتایزش کەرە', 'quantize'], ['کوانتایزیش کەرە', 'quantize'], ['کوانتایز کەرە', 'quantize'],
  ['گەورەش کەرەوە', 'zoom in'], ['گەورە کەرە', 'zoom in'], ['گۆلانەش کەرەوە', 'zoom out'], ['گۆلانە کەرە', 'zoom out'], ['بچووک کەرە', 'zoom out'],
  ['میکسرەکەی باز کەرە', 'mixer'], ['میکسرەکەی کەرەوە', 'mixer'], ['میکسرەکەی', 'mixer'], ['میکسەرەکەی', 'mixer'], ['میکسەرەکە', 'mixer'], ['میکسەر', 'mixer'], ['میکسر', 'mixer'],
  ['تایم لاینەکەی', 'arrange'], ['تایم لانەکەی', 'arrange'], ['تایم لاین', 'arrange'], ['تایم لان', 'arrange'], ['تایلاینەکە', 'arrange'], ['تایملاینەکە', 'arrange'],
  ['لاینەکا', 'lanes'], ['لاینەکان', 'lanes'], ['لاینەکە', 'lanes'],
  ['باز کەرە', 'open'], ['بازکەرە', 'open'], ['بازکەرەوە', 'open'],
  ['حەسف کەرە', 'delete'], ['حسف کەرە', 'delete'],
  // ── Persian verb forms (English terms stay English) ───────────────────
  ['ببر بالا', 'turn up'], ['بیار بالا', 'turn up'], ['بالا ببر', 'turn up'], ['بالا ببرە', 'turn up'],
  ['ببر پایین', 'turn down'], ['بیار پایین', 'turn down'], ['پایین بیار', 'turn down'], ['پایین بکە', 'turn down'],
  ['اضافه کن', 'add'], ['اضافه بکە', 'add'], ['زیاد کن', 'turn up'], ['کم کن', 'turn down'], ['کەم کن', 'turn down'],
  ['باز کن', 'open'],
];

function readCustomLexicon() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CUSTOM_LEXICON_KEY);
    if (!raw) return [];
    const entries = JSON.parse(raw);
    if (!Array.isArray(entries)) return [];
    return entries
      .filter((entry) => entry && entry.phrase && entry.command)
      .map((entry) => [normalizeCommand(entry.phrase), normalizeCommand(entry.command)]);
  } catch (error) {
    return [];
  }
}

export function customLexiconEntries() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const entries = JSON.parse(localStorage.getItem(CUSTOM_LEXICON_KEY) || '[]');
    return Array.isArray(entries) ? entries : [];
  } catch (error) {
    return [];
  }
}

export function saveCustomLexicon(lines) {
  const entries = [];
  for (const line of String(lines || '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const parts = trimmed.split('=');
    if (parts.length < 2) continue;
    const phrase = parts[0].trim();
    const command = parts.slice(1).join('=').trim();
    if (phrase && command) entries.push({ phrase, command });
  }
  try {
    localStorage.setItem(CUSTOM_LEXICON_KEY, JSON.stringify(entries));
  } catch (error) { /* storage may be unavailable */ }
  return entries;
}

function applyAliases(text, aliases) {
  let out = ` ${text} `;
  const sorted = [...aliases].sort((a, b) => b[0].length - a[0].length);
  for (const [phrase, replacement] of sorted) {
    if (!phrase) continue;
    const needle = ` ${phrase} `;
    if (out.includes(needle)) out = out.split(needle).join(` ${replacement} `);
  }

  // Kurdish words often carry a suffix ("تراکێ", "کلیپەکە"): strip it and look the
  // base word up again, but only for tokens that contain Kurdish-specific letters.
  const single = new Map();
  for (const [phrase, replacement] of aliases) {
    if (phrase && !phrase.includes(' ')) single.set(phrase, replacement);
  }
  if (single.size) {
    const tokens = out.trim().split(' ');
    let changed = false;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (!KURDISH_LETTERS.test(token) || single.has(token)) continue;
      const base = stemKurdishToken(token, single);
      if (base !== token && single.has(base)) { tokens[i] = single.get(base); changed = true; }
    }
    if (changed) out = ` ${tokens.join(' ')} `;
  }
  return out.replace(/\s+/g, ' ').trim();
}

const KURDISH_LETTERS = /[ەۆێڕڵڤ]/;
const KURDISH_SUFFIXES = ['ەکانی', 'ەکان', 'ەکەی', 'ەکە', 'ێک', 'ێ', 'کە', 'ە'];

/** Finds the longest prefix of a token (after removing Kurdish suffixes) that is a known word. */
function stemKurdishToken(token, single) {
  const seen = new Set();
  const queue = [token];
  let best = null;
  while (queue.length) {
    const current = queue.shift();
    if (seen.has(current)) continue;
    seen.add(current);
    if (single.has(current)) {
      if (!best || current.length > best.length) best = current;
      continue;
    }
    for (const suffix of KURDISH_SUFFIXES) {
      if (current.length > suffix.length + 1 && current.endsWith(suffix)) {
        queue.push(current.slice(0, -suffix.length));
      }
    }
  }
  return best || token;
}

/** Drops filler words so "save بکە" becomes "save" and anchored commands still match. */
function stripFillers(text) {
  const fillers = new Set(['بکە', 'بکەن', 'بکەوە', 'بکەرەوە', 'کەرە', 'کەرەوە', 'بکەرە', 'کەن', 'بە', 'پەی', 'دانێ', 'دانە', 'دماتەر', 'ی', 'please', 'لطفا', 'ئێستا', 'ئە']);
  return text.split(' ').filter((token) => token && !fillers.has(token)).join(' ').trim();
}

/** Reads a number from digits or words ("bar sixteen", "میزان ۱۶", "twenty"). */
export function readNumber(text) {
  const digit = text.match(/-?\d+(\.\d+)?/);
  if (digit) return { value: Number(digit[0]), index: digit.index, length: digit[0].length };
  const tokens = text.split(' ');
  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i];
    const trimmed = raw.replace(/[یێ]$/, '');
    const word = (raw in NUMBER_WORDS) ? raw : (trimmed in NUMBER_WORDS ? trimmed : raw);
    if (!(word in NUMBER_WORDS)) continue;
    let value = NUMBER_WORDS[word];
    // "one hundred twenty" / "صد و بیست" → combine up to two following tokens
    for (let j = i + 1; j < Math.min(tokens.length, i + 3); j++) {
      const next = tokens[j];
      if (next === 'and' || next === 'و') continue;
      if (!(next in NUMBER_WORDS)) break;
      const n = NUMBER_WORDS[next];
      if (value === 100 || value >= 100) value += n;
      else if (value >= 20 && n < 10) value += n;
      else break;
    }
    return { value, index: i, length: 1 };
  }
  return null;
}

// English track names stay as they are; these are only the ways the same English
// words are typed in Persian script, so "درامز" finds a track called "Drums".
const TRACK_ALIASES = [
  ['drum', ['درام', 'درامز', 'درامە', 'دەرام', 'درامها', 'کیک', 'kick', 'snare']],
  ['bass', ['باس', 'بیس', 'بەیس', 'بێس']],
  ['vocal', ['وکال', 'وکاڵ', 'ڤۆکال', 'ڤۆکاڵ', 'وکالز', 'خواننده', 'آواز']],
  ['pad', ['پد']],
  ['guitar', ['گیتار']],
  ['piano', ['پیانو']],
  ['key', ['کیبورد']],
  ['synth', ['سینت', 'سینتی']],
  ['perc', ['پرکاشن', 'کوبهای']],
  ['string', ['استرینگ']],
  ['brass', ['برنجی']],
  ['master', ['مستر']],
];

function aliasesFor(name) {
  const lower = String(name || '').toLowerCase();
  const out = [];
  for (const [key, list] of TRACK_ALIASES) {
    if (lower.includes(key)) out.push(...list);
  }
  return out;
}

function matchTrack(store, text) {
  const tracks = store.project.tracks;
  const byNumber = text.match(/(?:track|channel|ترک|کانال)\s*(\d+)/) || text.match(/(\d+)\s*(?:st|nd|rd|th)?\s*(?:track|channel|ترک)/);
  if (byNumber) {
    const track = tracks[Number(byNumber[1]) - 1];
    if (track) return track;
  }
  let best = null;
  let bestLength = 0;
  for (const track of tracks) {
    const name = String(track.name || '').toLowerCase();
    if (name.length >= 3 && text.includes(name) && name.length > bestLength) { best = track; bestLength = name.length; }
    for (const alias of aliasesFor(name)) {
      if (alias.length < 2 || !text.includes(alias)) continue;
      const score = alias.length + 1; // aliases win over an accidental short name match
      if (score > bestLength) { best = track; bestLength = score; }
    }
  }
  if (best) return best;
  const selected = store.findTrack(store.selection.trackId);
  return selected || tracks[0] || null;
}

// Built-in Tune plugins the voice commands recognise: Analog emulations and
// Digital effects, named the way Logic Pro / Tune Studio names them. Matching is
// longest phrase first so "analog chorus" wins over "chorus" and "tape delay"
// over "delay".
const PLUGIN_ALIASES = [
  ['eq', ['tune eq', 'equalizer', 'equaliser', 'eq', 'اکولایزر', 'ای کیو', 'ایکیو', 'اکیو']],
  ['lineareq', ['linear phase eq', 'linear eq', 'لاینر ای کیو', 'لاینر', 'اکولایزر خطی', 'فاز خطی']],
  ['eqa', ['tube equalizer', 'tube equaliser', 'tube eq', 'analog eq', 'اکولایزر تیوب', 'اکولایزر لامپ', 'اکولایزر انالوگ', 'ای کیو انالوگ', 'ای کیو تیوب']],
  ['tilt', ['tilt eq', 'tilt', 'تیلت']],
  ['dyneq', ['dynamic eq', 'داینامیک ای کیو', 'داینامیک اکولایزر']],
  ['comp', ['compressor', 'comp', 'کمپرسور']],
  ['compo', ['optical compressor', 'opto compressor', 'opto comp', 'opto', 'کمپرسور اپتو', 'اپتو']],
  ['compf', ['fet compressor', 'fet comp', 'fet', 'کمپرسور فت', 'فت']],
  ['multiband', ['multiband compressor', 'multiband', 'مولتی باند', 'مولتیباند', 'مالتی باند']],
  ['deesser', ['de esser', 'deesser', 'دی ایسر', 'دیسر']],
  ['gate', ['noise gate', 'gate', 'گیت نویز', 'گیت']],
  ['expander', ['expander', 'اکسپندر']],
  ['transient', ['transient shaper', 'transient', 'ترنزینت']],
  ['bbdchorus', ['analog chorus', 'bbd chorus', 'bbd', 'کورس انالوگ', 'کورس بی بی دی']],
  ['chorus', ['chorus', 'کورس']],
  ['flanger', ['flanger', 'فلنجر']],
  ['phaser', ['phaser', 'فیزر']],
  ['stereodelay', ['stereo delay', 'stereo echo', 'استریو دیلی', 'استریو اکو']],
  ['tapedelay', ['tape delay', 'tape echo', 'تیپ دیلی', 'تیپ اکو', 'نوار دیلی']],
  ['delay', ['delay', 'دیلی', 'دیلے', 'دلی']],
  ['distortion', ['distortion', 'دیستورشن', 'دیستورسن']],
  ['overdrive', ['tube overdrive', 'tube drive', 'overdrive', 'اوردرایو', 'تیوب درایو', 'درایو لامپ']],
  ['bitcrusher', ['bit crusher', 'bitcrusher', 'بیت کرش', 'بیت کراشر']],
  ['pitchshifter', ['pitch shifter', 'pitch shift', 'پیچ شیفتر', 'شیفتر پیچ']],
  ['plate', ['plate reverb', 'plate', 'ریورب پلیت', 'پلیت']],
  ['spring', ['spring reverb', 'spring', 'ریورب اسپرینگ', 'اسپرینگ']],
  ['chroma', ['digital reverb', 'chroma verb', 'chromaverb', 'chroma', 'ریورب دیجیتال', 'کروما', 'کروما ورب']],
];

const PLUGIN_PHRASES = [];
for (const [type, aliases] of PLUGIN_ALIASES) {
  for (const alias of aliases) PLUGIN_PHRASES.push([type, normalizeCommand(alias)]);
}
PLUGIN_PHRASES.sort((a, b) => b[1].length - a[1].length);

function containsPhrase(text, phrase) {
  if (/^[a-z0-9 ]+$/.test(phrase)) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^| )${escaped}(?![a-z0-9])`).test(text);
  }
  return text.includes(phrase);
}

/** Finds the plugin type named in the command, or null. */
function matchPluginType(text) {
  const clean = text.replace(/-/g, ' ');
  for (const [type, alias] of PLUGIN_PHRASES) {
    if (containsPhrase(clean, alias)) return { type, alias };
  }
  return null;
}

const TUNING_RULES = [
  { id: '24tet-down', test: /(?:quarter[ -]?tone|24[ -]?tet|ربع[ -]?پرده).*(?:down|flat|lower|منفی|پایین)|(?:down|پایین).*(?:quarter|ربع)/ },
  { id: 'shur-sori', test: /sori|سوری/ },
  { id: 'shur', test: /\bshur\b|شور/ },
  { id: 'homayun', test: /homayun|homayoun|همایون/ },
  { id: '24tet', test: /quarter[ -]?tone|quartertone|24[ -]?tet|ربع[ -]?پرده/ },
  { id: '12tet', test: /12[ -]?tet|standard tuning|tuning standard|equal temperament|default tuning|کوک استاندارد|استاندارد|معمولی|دیفالت/ },
];

/** Finds the tuning preset named in the command, or null. */
function matchTuningPreset(text) {
  for (const rule of TUNING_RULES) {
    if (rule.test.test(text)) {
      const preset = TUNING_PRESETS.find((p) => p.id === rule.id);
      if (preset) return preset;
    }
  }
  return null;
}

/**
 * Reads a naming / renaming command in English, Persian or Hawrami, e.g.
 * "rename to Drums", «اسمش رو بذار Drums», «نامێش بنیە Drums» (اسمش را بگذار).
 * The name itself is whatever the user said — commonly a Persian or English
 * word such as Drums, Bass or Reverb. Returns the new name or null.
 */
function parseRename(rawText) {
  const raw = String(rawText || '').replace(/[«»"“”]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!raw) return null;
  const strip = (value) => String(value || '').replace(/^["'«»]+|["'«»]+$/g, '').trim();
  const numbered = raw.match(/^rename\s+(?:track\s+)?(\d+)\s+to\s+(.+)$/i);
  if (numbered) {
    const name = strip(numbered[2]);
    if (name) return { name, trackNumber: Number(numbered[1]) };
  }
  const patterns = [
    /^(?:rename(?:\s+(?:this|the|selected))?(?:\s+track)?(?:\s+to)?|name(?:\s+(?:this|it|the|selected))?(?:\s+track)?(?:\s+to)?)\s+(.+)$/i,
    /^(?:اسم|اسمش|اسمشو|اسمش\s+رو|اسمش\s+را|نامش|نامش\s+رو|نامش\s+را|اسم\s+این\s+ترک)\s*(?:رو|را)?\s*(?:عوض|تغییر)\s*(?:کن|بکن|بده)\s*(?:به|بە)?\s+(.+)$/,
    /^(?:اسم|اسمش|اسمشو|اسمش\s+رو|اسمش\s+را|نامش|نامش\s+رو|نامش\s+را|اسم\s+این\s+ترک)\s*(?:رو|را)?\s*(?:بذار|بگذار|بزار|بکن|کن)\s+(.+)$/,
    /^نام(?:ێش|یش|يش|ەش|ەیش|ی)\s*(?:بنیە|بنیه|بنێە|بنێ|بنی|بنە|بنه|دابنێە|دابنێ|بکە|بکه|کەرەوە|کەرە|کە)\s+(.+)$/,
    /^(?:نامێش|نامیش|ناميش|نامەکێش|نامەکیش|نامەیش|نامەش|نامی)\s*(?:فارە\s*کەرەش|فارە\s*کەرە|فارە\s*کەن|فارەکەرەش|فارەکەرە|فارە)\s*(?:بە\s+)?(.+)$/,
  ];
  for (const pattern of patterns) {
    const match = raw.match(pattern);
    if (match && match[1]) {
      const name = strip(match[1]);
      if (name) return { name };
    }
  }
  return null;
}

const HELP_TOPICS = [
  {
    keys: ['record', 'vocal', 'take', 'ضبط', 'خواننده', 'وکال', 'ضبط صدا'],
    en: 'Recording: select an audio track, press Arm (●), pick the input in Audio settings, enable Count-in if you want a bar of clicks, then press Record (R).',
    fa: 'ضبط: ترک صوتی را انتخاب کن، دکمهٔ ● (Arm) را بزن، در Audio settings ورودی را انتخاب کن، اگر شمارش می‌خواهی Count-in را روشن کن و بعد Record (R) را بزن.',
  },
  {
    keys: ['loop', 'cycle', 'لوپ', 'تکرار'],
    en: 'Loop: press L or say "loop on". The loop uses the loop start/end bars from the Inspector → Project (or drag the loop band in the ruler).',
    fa: 'لوپ: کلید L یا بگو «لوپ روشن». محدودهٔ لوپ از Inspector → Project تنظیم می‌شود (نوار لوپ روی خط‌کش).',
  },
  {
    keys: ['compressor', 'compress', 'کمپرسور', 'فشرده'],
    en: 'Compressor: add "Tune Comp" in the Inspector → Inserts. Threshold sets when compression starts, Ratio how hard, Makeup brings the level back. Watch the gain reduction on the track meter.',
    fa: 'کمپرسور: در Inspector → Inserts گزینهٔ Tune Comp را اضافه کن. Threshold نقطهٔ شروع، Ratio شدت فشرده‌سازی و Makeup جبران سطح است.',
  },
  {
    keys: ['export', 'mixdown', 'render', 'master', 'خروجی', 'اکسپورت', 'میکس‌داون', 'مستر'],
    en: 'Export: press the Export button (or say "export mixdown") for a 24-bit / 32-bit float WAV with a loudness report. Session → Delivery bundle adds stems, the review page and the project.',
    fa: 'خروجی: دکمهٔ Export (یا بگو «خروجی بگیر») فایل WAV با گزارش LUFS می‌دهد. در Session → Delivery bundle استم‌ها، صفحهٔ ریویو و پروژه هم بسته‌بندی می‌شود.',
  },
  {
    keys: ['midi', 'note', 'instrument', 'synth', 'میدی', 'نت', 'ساز'],
    en: 'MIDI: Browser → Inst adds Tune Synth or Tune Sampler. Edit notes in the MIDI tab under the timeline, play with the on-screen keys or a connected controller; notes played while recording are captured.',
    fa: 'میدی: از Browser → Inst یک Tune Synth یا سمپلر اضافه کن. نت‌ها را در تب MIDI زیر تایم‌لاین ویرایش کن؛ کیبورد روی صفحه یا کنترلر وصل‌شده هم کار می‌کند و در حال ضبط، نت‌ها ثبت می‌شوند.',
  },
  {
    keys: ['muddy', 'mix', 'eq', 'کثیف', 'میکس', 'اکولایزر'],
    en: 'If a mix sounds muddy, cut around 200–400 Hz on pads and guitars, high-pass everything that does not need lows, and compare with a reference track at the same loudness.',
    fa: 'اگر میکس گل‌آلود است، در محدودهٔ ۲۰۰ تا ۴۰۰ هرتز پدها و گیتارها را کم کن، هرچه به بم نیاز ندارد را High-pass کن و با ترک مرجع هم‌سطح مقایسه کن.',
  },
  {
    keys: ['reverb', 'space', 'ریورب', 'فضا'],
    en: 'Reverb: turn the RV send up on the track (M sends in the Inspector). The return level lives in Inspector → Project under Reverb return.',
    fa: 'ریورب: سند RV ترک را بالا ببر (در Inspector). سطح بازگشت در Inspector → Project قسمت Reverb return است.',
  },
  {
    keys: ['tuning', 'quarter tone', 'microtonal', 'کوک', 'ربع پرده', 'میکروتونال'],
    en: 'Tuning: say "tuning quarter tone", "tuning shur", "tuning shur sori", "tuning homayun" or "reference 432" — or open Audio → Tuning & Microtonal… to edit the twelve pitch classes and note bends.',
    fa: 'کوک: بگو «کوک ربع پرده»، «کوک شور»، «کوک شور سوری»، «کوک همایون» یا «رفرنس ۴۳۲» — یا از Audio → Tuning & Microtonal… دوازده نت و پیچ‌بند نت‌ها را ویرایش کن.',
  },
];

function answerQuestion(text, persian) {
  const lower = normalizeCommand(text);
  let best = null;
  let bestScore = 0;
  for (const topic of HELP_TOPICS) {
    let score = 0;
    for (const key of topic.keys) if (lower.includes(key)) score += key.length;
    if (score > bestScore) { bestScore = score; best = topic; }
  }
  if (!best) return null;
  return persian ? best.fa : best.en;
}

export const VOICE_HELP = [
  'play · pause · stop · record · loop on/off',
  'tempo 120 · go to bar 8 · back to start',
  'turn up / lower [track] by 3 dB · mute / solo [track] · unsolo',
  'pan [track] left 40 · add reverb to [track] · remove reverb from [track]',
  'add audio track · add instrument track · duplicate track · delete track 2 · arm bass',
  'split at playhead · duplicate clip · delete clip · quantize notes · pitch up 2',
  'add compressor · add opto compressor · add tape delay · add tube eq · add analog chorus · add digital reverb',
  'remove compressor · bypass compressor',
  'tuning quarter tone · tuning shur · tuning shur sori · tuning homayun · tuning standard · reference 432 · open tuning',
  'open mixer · arrange view · zoom in / zoom out',
  'rename to Drums · اسمش رو بذار Drums · نامێش بنیە Drums (Hawrami: put its name)',
  'undo · redo · save · export mixdown · what can I say',
  'و فارسی: «پخش کن»، «توقف»، «میزان ۸»، «تمپو ۱۲۰»، «صدای درامز رو ۳ دسی‌بل کم کن»، «باس رو میوت کن»، «ترک ساز جدید»، «کمپرسور اضافه کن»، «کوک ربع پرده»، «اسمش رو بذار Drums»، «لوپ روشن»، «میکسر»، «خروجی بگیر».',
  'و کوردی (English words stay as they are): «پەخش بکە»، «بوەستە»، «drums بەرز بکە»، «drums کم بکە»، «export بکە»، «drums بێدەنگ بکە»، «میزانی ٤»، «لووپ بکە»، «میکسەر»، «گەڕاندنەوە».',
  'هەورامی: «compressor ئیزافە کەرە» · «compressorەکەی حەزف کەرە» · «compressorەکەی بایپس کەرە» · «tuning quarter tone کەرە» · «tuningەکەی باز کەرە» · «نامێش بنیە Drums» · «نامێش فارە کەرەش بە Drums» · «نامەکێش فارە Drums»؛ هەر وشەیەکی تر لە «Lexicon…» زیاد بکە، بۆ نموونە «بەرز بکە = turn up».',
];

function clampDb(value) {
  return Math.max(-60, Math.min(6, value));
}

function trackLabel(track) {
  return track ? track.name : 'the selected track';
}

/**
 * Runs one command. Returns { ok, message } — `message` is what the voice panel shows.
 */
export function runVoiceCommand(rawText, ctx) {
  const { store, engine, app } = ctx;
  const original = String(rawText || '').trim();
  const normalized = normalizeCommand(original);
  const text = stripFillers(applyAliases(normalized, [...readCustomLexicon(), ...PHRASE_ALIASES]));
  const persian = hasPersian(original);
  const lang = detectLanguage(original);
  if (!text) {
    return { ok: false, message: lang === 'ckb' ? 'هیچم نەبیست.' : persian ? 'چیزی نشنیدم.' : 'I did not hear anything.' };
  }

  const say = (en, fa, ku) => ({ ok: true, message: lang === 'en' ? en : lang === 'fa' ? fa : (ku || en) });
  const fail = (en, fa, ku) => ({ ok: false, message: lang === 'en' ? en : lang === 'fa' ? fa : (ku || en) });

  // ── help ──────────────────────────────────────────────────────────────
  if (/^(help|what can i (say|do)|commands|list commands|راهنما|چه دستور|چی میتونم بگم|کمک)/.test(text)) {
    return { ok: true, help: true, message: persian ? 'دستورهای پشتیبانی‌شده:' : 'Commands I understand:' };
  }
  if (/^(how (do|can) i|what is|whats|why is|چطور|چگونه|چرا|چیه)/.test(text) || /؟|\?/.test(original)) {
    const answer = answerQuestion(original, persian);
    if (answer) return { ok: true, message: answer };
  }

  // ── naming / renaming a track (English, فارسی, هەورامی) ───────────────
  const rename = parseRename(original);
  if (rename) {
    const track = (rename.trackNumber && store.project.tracks[rename.trackNumber - 1])
      || store.findTrack(store.selection.trackId) || store.project.tracks[0] || null;
    if (!track) return fail('Add a track first.', 'اول یک ترک بساز.', 'سەرەتا تراکێ دروست بکە.');
    const cleanName = rename.name.slice(0, 64).trim();
    const oldName = track.name;
    actions.updateTrack(store, track.id, { name: cleanName }, 'Rename track');
    return say(`${oldName} renamed to ${cleanName}.`, `نام ترک از ${oldName} به ${cleanName} تغییر کرد.`, `ناوی ${oldName} بوو بە ${cleanName}.`);
  }

  // ── transport ─────────────────────────────────────────────────────────
  if (/^(play|start playing|پخش|شروع پخش|بزن بریم)$/.test(text) || /\bplay\b/.test(text) && !/playhead|play from/.test(text) && !/پخش/.test(text) && text.split(' ').length <= 2) {
    app.togglePlay();
    return say('Playing.', 'پخش شد.', 'پەخش دەکرێت.');
  }
  if (/\bplay from bar\b/.test(text) || /پخش از میزان/.test(text)) {
    const number = readNumber(text);
    if (number) {
      engine.seekTicks(Math.max(0, (number.value - 1)) * barTicks(store.project));
      app.togglePlay();
      return say(`Playing from bar ${number.value}.`, `پخش از میزان ${number.value}.`);
    }
  }
  if (/^(stop|stop playback|توقف|استپ)$/.test(text) || /\bstop\b/.test(text) && text.split(' ').length <= 2) {
    app.stop();
    return say('Stopped.', 'متوقف شد.', 'وەستا.');
  }
  if (/^(pause|مکث)$/.test(text)) {
    engine.pause();
    return say('Paused.', 'مکث شد.', 'وەستانی کاتی.');
  }
  if (/^(record|start recording|ضبط|ضبط کن|رکورد|شروع ضبط)$/.test(text)) {
    app.toggleRecord();
    return say('Recording…', 'ضبط شروع شد…', 'تۆمار دەکرێت…');
  }
  if (/(loop|لوپ).*(off|خاموش|no|stop)|^(no loop|loop off|لوپ خاموش)$/.test(text)) {
    actions.setLoop(store, { enabled: false });
    return say('Loop off.', 'لوپ خاموش شد.', 'لووپ ناکارا کرا.');
  }
  if (/^(loop|لوپ)$|(loop|لوپ).*(on|روشن|start|بزن)|(turn on|enable|روشن).*(loop|لوپ)/.test(text)) {
    actions.setLoop(store, { enabled: true });
    return say('Loop on.', 'لوپ روشن شد.', 'لووپ کارا کرا.');
  }
  if (/^(back to start|go to start|go home|برو اول|برو به اول|اول برو)$/.test(text)) {
    engine.seek(0);
    return say('Back to the start.', 'رفت به اول.', 'گەڕایەوە سەرەتا.');
  }
  if (/^(go to bar|jump to bar|bar|برو به میزان|برو میزان|برو به بار|میزان|بار)/.test(text)) {
    const number = readNumber(text);
    if (number && number.value >= 1) {
      engine.seekTicks((number.value - 1) * barTicks(store.project));
      return say(`At bar ${number.value}.`, `رفت به میزان ${number.value}.`, `چوو بۆ میزانی ${number.value}.`);
    }
    return fail('Which bar?', 'کدام میزان؟', 'کام میزان؟');
  }
  if (/tempo|bpm|تمپو|ضرب در دقیقه/.test(text)) {
    const number = readNumber(text);
    if (number) {
      actions.updateTempo(store, number.value);
      return say(`Tempo is ${Math.round(store.project.tempo.bpm)} BPM.`, `تمپو ${Math.round(store.project.tempo.bpm)} شد.`, `خێرایی بوو بە ${Math.round(store.project.tempo.bpm)} BPM.`);
    }
    return fail('Give me a tempo, for example "tempo 120".', 'عدد تمپو را بگو؛ مثلاً «تمپو ۱۲۰».', 'ژمارەی خێرایی بڵێ؛ بۆ نموونە «تمپو ١٢٠».');
  }
  if (/^(undo|undo that|بازگردان|آندو|برگردان)$/.test(text)) {
    if (store.undo()) return say('Undone.', 'برگشت عقب.', 'گەڕێندرایەوە.');
    return fail('Nothing to undo.', 'چیزی برای برگشت نیست.', 'هیچ شتێک نییە بۆ گەڕاندنەوە.');
  }
  if (/^(redo|دوباره|ریدو)$/.test(text)) {
    if (store.redo()) return say('Redone.', 'دوباره انجام شد.', 'دووبارە کرا.');
    return fail('Nothing to redo.', 'چیزی برای تکرار نیست.', 'هیچ شتێک نییە بۆ دووبارەکردنەوە.');
  }
  if (/^(save|save project|ذخیره|ذخیره کن)$/.test(text)) {
    app.saveProject();
    return say('Saving the project…', 'پروژه ذخیره می‌شود…', 'پڕۆژە پاشەکەوت دەکرێت…');
  }
  if (/export|mixdown|bounce|خروجی|اکسپورت/.test(text)) {
    app.exportMix();
    return say('Opening the export dialog.', 'پنجرهٔ خروجی باز شد.', 'پەنجەرەی هەناردە کرایەوە.');
  }
  if (/^(zoom in|بزرگ‌نمایی|زوم این)$/.test(text)) { app.zoom(1); return say('Zoomed in.', 'بزرگ‌تر شد.'); }
  if (/^(zoom out|کوچک‌نمایی|زوم اوت)$/.test(text)) { app.zoom(-1); return say('Zoomed out.', 'کوچک‌تر شد.'); }
  if (/^(open )?(mixer|mix view)|^(برو )?میکسر/.test(text)) { app.setView('mix'); return say('Mixer.', 'نمای میکسر.', 'میکسەر.'); }
  if (/^(arrange|arrange view|تایم‌لاین|آرنج|نمای تنظیم)/.test(text)) { app.setView('arrange'); return say('Arrange view.', 'نمای تایم‌لاین.', 'هێڵی کات.'); }

  // ── takes lanes ───────────────────────────────────────────────────────
  if (/\blanes?\b/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟', 'کام تراک؟');
    actions.toggleLanes(store, track.id);
    return say(`Take lanes on ${track.name}.`, `لاین‌های ${track.name} باز/بسته شد.`, `لاینەکانی ${track.name} گۆڕان.`);
  }

  // ── built-in plugins (Analog emulations and Digital effects) ──────────
  const cleanText = text.replace(/-/g, ' ');
  const plugin = matchPluginType(text);
  if (plugin) {
    const hasAdd = /\b(add|insert|put|load|activate)\b|اضافه|بذار|بگذار|فعال/.test(cleanText);
    const hasRemove = /\b(remove|delete|take off)\b|حذف|بردار|پاک/.test(cleanText);
    const hasBypass = /\b(bypass|disable|turn off)\b|بایپس|خاموش/.test(cleanText);
    const rest = cleanText.split(plugin.alias).join(' ').replace(/\s+/g, ' ').trim();
    const bare = !rest || rest === 'plugin' || rest === 'پلاگین';
    if (hasAdd || hasRemove || hasBypass || bare) {
      const track = matchTrack(store, text);
      if (!track) return fail('Which track?', 'کدام ترک؟', 'کام تراک؟');
      const matches = (track.inserts || []).filter((i) => i.type === plugin.type);
      const target = matches[matches.length - 1];
      if (hasRemove) {
        if (!target) return fail(`No matching plugin on ${track.name}.`, `روی ${track.name} این پلاگین نیست.`);
        actions.removeInsert(store, track.id, target.id);
        return say(`${target.name} removed from ${track.name}.`, `پلاگین ${target.name} از ${track.name} برداشته شد.`, `${target.name} لە ${track.name} لابرا.`);
      }
      if (hasBypass) {
        if (!target) return fail(`No matching plugin on ${track.name}.`, `روی ${track.name} این پلاگین نیست.`);
        actions.toggleInsertBypass(store, track.id, target.id);
        return say(`${target.name} ${target.bypassed ? 'enabled' : 'bypassed'}.`, `${target.name} ${target.bypassed ? 'روشن شد' : 'بای‌پس شد'}.`, `${target.name} ${target.bypassed ? 'کارا کرا' : 'بایپس کرا'}.`);
      }
      actions.addInsert(store, track.id, plugin.type);
      const updated = store.findTrack(track.id) || track;
      const inserted = updated.inserts?.[updated.inserts.length - 1];
      const name = inserted?.name || 'Plugin';
      return say(`${name} added to ${track.name}.`, `پلاگین ${name} روی ${track.name} اضافه شد.`, `پلاگینی ${name} لەسەر ${track.name} زیاد کرا.`);
    }
  }

  // ── tracks ────────────────────────────────────────────────────────────
  if (/(add|new|create).*(instrument|synth|midi).*track|(instrument|synth|midi).*track.*(add|new|create)|ترک (ساز|سینت|میدی)|ساز جدید|ساز اضافه/.test(text)) {
    const track = actions.addInstrumentTrack(store);
    return say(`${track.name} added.`, `ترک ${track.name} اضافه شد.`, `تراکی ${track.name} زیاد کرا.`);
  }
  if (/(add|new|create).*(audio )?track|track.*(add|new|create)|ترک (صوتی )?جدید|ترک جدید/.test(text)) {
    const number = readNumber(text);
    const count = number ? Math.max(1, Math.min(8, Math.round(number.value))) : 1;
    let track = null;
    for (let i = 0; i < count; i++) track = actions.addTrack(store);
    return say(`${count} track${count > 1 ? 's' : ''} added.`, `${count} ترک اضافه شد.`, `${count} تراک زیاد کرا.`);
  }
  if (/(delete|remove).*track|track.*(delete|remove)|ترک.*(حذف|پاک)/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟');
    const name = track.name;
    actions.deleteTrack(store, track.id);
    return say(`${name} deleted.`, `ترک ${name} حذف شد.`, `${name} سڕایەوە.`);
  }
  if (/(duplicate|copy).*track|تکثیر ترک|کپی ترک/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟');
    return say('Use Duplicate on a clip to copy its audio to the same track.', 'برای تکثیر صدا، کلیپ را انتخاب کن و بگو «تکثیر کلیپ».');
  }
  if (/^(arm|record enable)\b|\barm\b|ترک.*(آرم|آماده ضبط)|آرم/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟');
    actions.updateTrack(store, track.id, { armed: !track.armed }, 'Arm track');
    return say(`${track.name} armed.`, `ترک ${track.name} برای ضبط آماده شد.`);
  }

  // ── tuning (12-TET, quarter-tone, Persian, reference pitch) ───────────
  const tuningPreset = matchTuningPreset(cleanText);
  if (tuningPreset) {
    actions.setTuning(store, { system: tuningPreset.id, name: tuningPreset.name, offsets: tuningPreset.offsets.slice() }, `Tuning: ${tuningPreset.name}`);
    return say(`Tuning set to ${tuningPreset.name}.`, `کوک روی ${tuningPreset.name} رفت.`, `کوک بوو بە ${tuningPreset.name}.`);
  }
  const referenceMatch = cleanText.match(/(?:reference|a4|مرجع|فرکانس|رفرنس|ریفرنس|hertz|هرتز|tuning|کوک)\D*(\d{2,3}(?:\.\d+)?)/);
  if (referenceMatch) {
    const hz = Number(referenceMatch[1]);
    if (hz >= 400 && hz <= 480) {
      actions.setTuning(store, { referenceHz: hz }, 'Reference pitch');
      return say(`Reference pitch A4 = ${hz} Hz.`, `فرکانس مرجع A4 روی ${hz} هرتز رفت.`, `فرێکوێنسی ئەسڵی A4 بوو بە ${hz} Hz.`);
    }
  }
  if (/^(tuning|tuner)$/.test(cleanText) || cleanText === 'کوک'
    || /(?:tuning|tuner|کوک).*(?:open|window|panel|dialog|settings|باز|پنجره|تنظیمات)/.test(cleanText)
    || /(?:open|باز|پنجره).*(?:tuning|tuner|کوک)/.test(cleanText)) {
    app.openTuning();
    return say('Tuning window opened.', 'پنجرهٔ کوک باز شد.', 'پەنجەرەی کوک کرایەوە.');
  }

  // ── mix: mute / solo / pan / reverb ───────────────────────────────────
  if (/\b(unmute)\b|بی‌صدا نکن|از میوت دربیار/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟');
    actions.updateTrack(store, track.id, { mute: false }, 'Unmute');
    return say(`${track.name} unmuted.`, `صدای ${track.name} برگشت.`);
  }
  if (/\bmute\b|میوت|بی ?صدا/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟', 'کام تراک؟');
    actions.updateTrack(store, track.id, { mute: true }, 'Mute');
    return say(`${track.name} muted.`, `${track.name} بی‌صدا شد.`, `${track.name} بێدەنگ کرا.`);
  }
  if (/\bunsolo\b|از سولو دربیار/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟');
    actions.updateTrack(store, track.id, { solo: false }, 'Unsolo');
    return say(`${track.name} unsoloed.`, `سولوی ${track.name} برداشته شد.`);
  }
  if (/\bsolo\b|سولو/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟', 'کام تراک؟');
    actions.updateTrack(store, track.id, { solo: true }, 'Solo');
    return say(`${track.name} soloed.`, `${track.name} سولو شد.`, `${track.name} سۆلۆ کرا.`);
  }
  if (/(pan|پن).*(left|راست|right|center|centre|وسط|چپ)|\b(left|right|center)\b/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟');
    let pan = track.pan;
    if (/center|centre|وسط/.test(text)) pan = 0;
    else {
      const number = readNumber(text);
      const amount = number ? Math.min(100, Math.abs(number.value)) / 100 : 0.5;
      if (/left|چپ/.test(text)) pan = -amount;
      else if (/right|راست/.test(text)) pan = amount;
    }
    actions.commitParameter(store, track.id, 'pan', pan);
    return say(`${track.name} panned to ${Math.round(pan * 100)}.`, `پن ${track.name} روی ${Math.round(pan * 100)} رفت.`);
  }
  if (/reverb|ریورب/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟');
    const current = track.sends?.reverb ?? 0;
    if (/off|remove|none|خاموش|حذف|قطع/.test(text)) {
      actions.setSend(store, track.id, 'reverb', 0);
      return say(`Reverb removed from ${track.name}.`, `ریورب از ${track.name} برداشته شد.`);
    }
    const number = readNumber(text);
    let next = current;
    if (number && /%|percent|درصد|set|بذار|بگذار/.test(text)) next = Math.max(0, Math.min(1, Math.abs(number.value) / 100));
    else if (/up|more|louder|بیشتر|زیاد|بالا/.test(text)) next = Math.min(1, current + 0.15);
    else if (/down|less|کمتر|کم|پایین/.test(text)) next = Math.max(0, current - 0.15);
    else next = Math.min(1, current + 0.15);
    actions.setSend(store, track.id, 'reverb', next);
    return say(`Reverb send on ${track.name}: ${Math.round(next * 100)}%.`, `سند ریورب ${track.name}: ${Math.round(next * 100)}٪.`);
  }

  // ── mix: volume ───────────────────────────────────────────────────────
  if (/(turn up|louder|boost|raise|increase|\badd\b)|(بالا|زیاد|بیشتر|بلندتر)/.test(text) && !/reverb|tempo|پن|pan/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟');
    const delta = readDelta(text);
    const value = clampDb(track.volumeDb + delta);
    actions.commitParameter(store, track.id, 'volume', value);
    return say(`${track.name} at ${value.toFixed(1)} dB.`, `${track.name} روی ${value.toFixed(1)} دسی‌بل.`, `${track.name} بوو بە ${value.toFixed(1)} dB.`);
  }
  if (/(turn down|lower|quieter|reduce|decrease|down)|(کم|پایین|آرام‌تر|آهسته)/.test(text) && !/reverb|tempo|پن|pan|stop/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟');
    const delta = readDelta(text);
    const value = clampDb(track.volumeDb - delta);
    actions.commitParameter(store, track.id, 'volume', value);
    return say(`${track.name} at ${value.toFixed(1)} dB.`, `${track.name} روی ${value.toFixed(1)} دسی‌بل.`, `${track.name} بوو بە ${value.toFixed(1)} dB.`);
  }
  if (/set (the )?(volume|level)|volume (to )?|ولوم|منفی.*(db|decibel|دیسیبل|دیسێبل|دیسێبڵ|دیسیبڵ|دسیبل|دسیبڵ)/.test(text) || ((/منفی|مەنفی|minus/.test(text)) && readNumber(text))) {
    const track = matchTrack(store, text);
    const number = readNumber(text);
    if (!track || !number) return fail('Say something like "volume of bass to -6 dB".', 'مثلاً بگو «ولوم باس رو منفی ۶ دسی‌بل کن».');
    const negative = /minus|منفی|مەنفی|نێگەتیڤ/.test(text) && number.value > 0;
    const value = clampDb(negative ? -Math.abs(number.value) : number.value);
    actions.commitParameter(store, track.id, 'volume', value);
    return say(`${track.name} at ${value.toFixed(1)} dB.`, `${track.name} روی ${value.toFixed(1)} دسی‌بل.`, `${track.name} بوو بە ${value.toFixed(1)} dB.`);
  }

  // ── clips and notes ───────────────────────────────────────────────────
  if (/split|برش|دو نیم/.test(text)) {
    const done = actions.splitAtPlayhead(store);
    return done ? say('Clip split at the playhead.', 'کلیپ روی پلی‌هد برش خورد.')
      : fail('Move the playhead inside a clip first.', 'اول پلی‌هد را داخل یک کلیپ ببر.');
  }
  if (/(duplicate|copy).*clip|clip.*(duplicate|copy)|تکثیر کلیپ|کپی کلیپ/.test(text)) {
    if (!store.selection.clipIds.length) return fail('Select a clip first.', 'اول یک کلیپ انتخاب کن.');
    actions.duplicateSelectedClips(store);
    return say('Clip duplicated.', 'کلیپ تکثیر شد.');
  }
  if (/(delete|remove).*clip|clip.*(delete|remove)|حذف کلیپ|کلیپ رو پاک/.test(text)) {
    if (!store.selection.clipIds.length) return fail('Select a clip first.', 'اول یک کلیپ انتخاب کن.');
    actions.deleteSelectedClips(store);
    return say('Clip deleted.', 'کلیپ حذف شد.');
  }
  if (/quantize|کوانتایز/.test(text)) {
    const selected = store.findTrack(store.selection.trackId);
    const track = selected && selected.kind === 'instrument' ? selected : store.project.tracks.find((t) => t.kind === 'instrument');
    if (!track) return fail('No instrument track yet.', 'هنوز ترک ساز نداری.');
    actions.quantizeNotes(store, track.id, TICKS_PER_QUARTER / 4);
    return say(`Notes on ${track.name} quantized to 1/16.`, `نت‌های ${track.name} روی ۱/۱۶ کوانتایز شد.`);
  }
  if (/pitch (up|down)|پیچ (بالا|پایین)/.test(text)) {
    const clipId = store.selection.clipIds[0];
    if (!clipId) return fail('Select a clip first.', 'اول یک کلیپ انتخاب کن.');
    const found = store.findClip(clipId);
    const number = readNumber(text);
    const steps = number ? Math.min(24, Math.max(1, Math.round(number.value))) : 1;
    const up = /up|بالا/.test(text);
    const next = (found.clip.pitchSemitones || 0) + (up ? steps : -steps);
    actions.setClipPitch(store, clipId, next);
    return say(`Clip pitch ${next > 0 ? '+' : ''}${next} semitones.`, `پیچ کلیپ ${next} سمینوت شد.`);
  }

  // ── unknown ───────────────────────────────────────────────────────────
  return fail(
    `I did not get "${original}". Say "what can I say" for the command list.`,
    `دستور «${original}» را نفهمیدم. بگو «راهنما» تا فهرست دستورها را ببینی.`,
  );
}

function readDelta(text) {
  const db = text.match(/(\d+(?:\.\d+)?)\s*(db|decibels?|دس[یي]\s*ب[یي]ل|دیسیبل|دیسێبل|دیسێبڵ|دیسیبڵ|دسیبل|دسیبڵ)/i);
  if (db) return Math.min(24, Math.max(0.5, Number(db[1])));
  if (/(db|decibels?|دیسیبل|دیسێبل|دیسێبڵ|دیسیبڵ|دسیبل|دسیبڵ)/i.test(text)) {
    const number = readNumber(text);
    if (number) return Math.min(24, Math.max(0.5, Math.abs(number.value)));
  }
  const percent = text.match(/(\d+)\s*(%|percent|درصد)/);
  if (percent) return Math.min(24, Number(percent[1]) * 0.1);
  if (/a little|a bit|slightly|کمی|یه کم|یکم|کم/.test(text)) return 2;
  if (/a lot|much|خیلی|زیاد/.test(text)) return 6;
  return 3;
}
