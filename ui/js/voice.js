// On-device voice / text command engine.
//
// FlowState-style "producer assist", but with no cloud AI and no API key: the
// transcript (from the browser's speech recogniser or typed into the command
// palette with Ctrl/Cmd+K) is parsed locally with deterministic rules in English
// and Persian. Everything it does goes through the normal actions, so every
// voice command lands in the undo history.

import * as actions from './actions.js';
import { barTicks, TICKS_PER_QUARTER } from './store.js';

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

const NUMBER_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  یک: 1, دو: 2, سه: 3, چهار: 4, پنج: 5, شش: 6, هفت: 7, هشت: 8, نه: 9, ده: 10,
  یازده: 11, دوازده: 12, سیزده: 13, چهارده: 14, پانزده: 15, شانزده: 16, هفده: 17,
  هجده: 18, نوزده: 19, بیست: 20, سی: 30, چهل: 40, پنجاه: 50, شصت: 60, هفتاد: 70,
  هشتاد: 80, نود: 90, صد: 100,
};

export function normalizeCommand(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[،,.;!?؟]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasPersian(text) {
  return /[\u0600-\u06FF]/.test(text || '');
}

/** Reads a number from digits or words ("bar sixteen", "میزان ۱۶", "twenty"). */
export function readNumber(text) {
  const digit = text.match(/-?\d+(\.\d+)?/);
  if (digit) return { value: Number(digit[0]), index: digit.index, length: digit[0].length };
  const tokens = text.split(' ');
  for (let i = 0; i < tokens.length; i++) {
    const word = tokens[i];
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

// Persian instrument words that should find tracks named in English (and vice versa).
const TRACK_ALIASES = [
  ['drum', ['درام', 'درامز', 'درامها', 'کیک', 'kick', 'snare']],
  ['bass', ['باس', 'بیس']],
  ['vocal', ['وکال', 'وکالز', 'خواننده', 'آواز']],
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
  'open mixer · arrange view · zoom in / zoom out',
  'undo · redo · save · export mixdown · what can I say',
  'و فارسی: «پخش کن»، «توقف»، «میزان ۸»، «تمپو ۱۲۰»، «صدای درامز رو ۳ دسی‌بل کم کن»، «باس رو میوت کن»، «ترک ساز جدید»، «لوپ روشن»، «میکسر»، «خروجی بگیر».',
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
  const text = normalizeCommand(original);
  const persian = hasPersian(original);
  if (!text) return { ok: false, message: persian ? 'چیزی نشنیدم.' : 'I did not hear anything.' };

  const say = (en, fa) => ({ ok: true, message: persian ? fa : en });
  const fail = (en, fa) => ({ ok: false, message: persian ? fa : en });

  // ── help ──────────────────────────────────────────────────────────────
  if (/^(help|what can i (say|do)|commands|list commands|راهنما|چه دستور|چی میتونم بگم|کمک)/.test(text)) {
    return { ok: true, help: true, message: persian ? 'دستورهای پشتیبانی‌شده:' : 'Commands I understand:' };
  }
  if (/^(how (do|can) i|what is|whats|why is|چطور|چگونه|چرا|چیه)/.test(text) || /؟|\?/.test(original)) {
    const answer = answerQuestion(original, persian);
    if (answer) return { ok: true, message: answer };
  }

  // ── transport ─────────────────────────────────────────────────────────
  if (/^(play|start playing|پخش|شروع پخش|بزن بریم)$/.test(text) || /\bplay\b/.test(text) && !/playhead|play from/.test(text) && !/پخش/.test(text) && text.split(' ').length <= 2) {
    app.togglePlay();
    return say('Playing.', 'پخش شد.');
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
    return say('Stopped.', 'متوقف شد.');
  }
  if (/^(pause|مکث)$/.test(text)) {
    engine.pause();
    return say('Paused.', 'مکث شد.');
  }
  if (/^(record|start recording|ضبط|ضبط کن|رکورد|شروع ضبط)$/.test(text)) {
    app.toggleRecord();
    return say('Recording…', 'ضبط شروع شد…');
  }
  if (/(loop|لوپ).*(off|خاموش|no|stop)|^(no loop|loop off|لوپ خاموش)$/.test(text)) {
    actions.setLoop(store, { enabled: false });
    return say('Loop off.', 'لوپ خاموش شد.');
  }
  if (/^(loop|لوپ)$|(loop|لوپ).*(on|روشن|start|بزن)|(turn on|enable|روشن).*(loop|لوپ)/.test(text)) {
    actions.setLoop(store, { enabled: true });
    return say('Loop on.', 'لوپ روشن شد.');
  }
  if (/^(back to start|go to start|go home|برو اول|برو به اول|اول برو)$/.test(text)) {
    engine.seek(0);
    return say('Back to the start.', 'رفت به اول.');
  }
  if (/^(go to bar|jump to bar|bar|برو به میزان|برو میزان|برو به بار|میزان|بار)/.test(text)) {
    const number = readNumber(text);
    if (number && number.value >= 1) {
      engine.seekTicks((number.value - 1) * barTicks(store.project));
      return say(`At bar ${number.value}.`, `رفت به میزان ${number.value}.`);
    }
    return fail('Which bar?', 'کدام میزان؟');
  }
  if (/tempo|bpm|تمپو|ضرب در دقیقه/.test(text)) {
    const number = readNumber(text);
    if (number) {
      actions.updateTempo(store, number.value);
      return say(`Tempo is ${Math.round(store.project.tempo.bpm)} BPM.`, `تمپو ${Math.round(store.project.tempo.bpm)} شد.`);
    }
    return fail('Give me a tempo, for example "tempo 120".', 'عدد تمپو را بگو؛ مثلاً «تمپو ۱۲۰».');
  }
  if (/^(undo|undo that|بازگردان|آندو|برگردان)$/.test(text)) {
    if (store.undo()) return say('Undone.', 'برگشت عقب.');
    return fail('Nothing to undo.', 'چیزی برای برگشت نیست.');
  }
  if (/^(redo|دوباره|ریدو)$/.test(text)) {
    if (store.redo()) return say('Redone.', 'دوباره انجام شد.');
    return fail('Nothing to redo.', 'چیزی برای تکرار نیست.');
  }
  if (/^(save|save project|ذخیره|ذخیره کن)$/.test(text)) {
    app.saveProject();
    return say('Saving the project…', 'پروژه ذخیره می‌شود…');
  }
  if (/export|mixdown|bounce|خروجی|اکسپورت/.test(text)) {
    app.exportMix();
    return say('Opening the export dialog.', 'پنجرهٔ خروجی باز شد.');
  }
  if (/^(zoom in|بزرگ‌نمایی|زوم این)$/.test(text)) { app.zoom(1); return say('Zoomed in.', 'بزرگ‌تر شد.'); }
  if (/^(zoom out|کوچک‌نمایی|زوم اوت)$/.test(text)) { app.zoom(-1); return say('Zoomed out.', 'کوچک‌تر شد.'); }
  if (/^(open )?(mixer|mix view)|^(برو )?میکسر/.test(text)) { app.setView('mix'); return say('Mixer.', 'نمای میکسر.'); }
  if (/^(arrange|arrange view|تایم‌لاین|آرنج|نمای تنظیم)/.test(text)) { app.setView('arrange'); return say('Arrange view.', 'نمای تایم‌لاین.'); }

  // ── tracks ────────────────────────────────────────────────────────────
  if (/(add|new|create).*(instrument|synth|midi).*track|ترک (ساز|سینت|میدی)|ساز جدید/.test(text)) {
    const track = actions.addInstrumentTrack(store);
    return say(`${track.name} added.`, `ترک ${track.name} اضافه شد.`);
  }
  if (/(add|new|create).*(audio )?track|ترک (صوتی )?جدید|ترک جدید/.test(text)) {
    const track = actions.addTrack(store);
    return say(`${track.name} added.`, `ترک ${track.name} اضافه شد.`);
  }
  if (/(delete|remove).*track|ترک.*(حذف|پاک)/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟');
    const name = track.name;
    actions.deleteTrack(store, track.id);
    return say(`${name} deleted.`, `ترک ${name} حذف شد.`);
  }
  if (/(duplicate|copy).*track|تکثیر ترک|کپی ترک/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟');
    return say('Use Duplicate on a clip to copy its audio to the same track.', 'برای تکثیر صدا، کلیپ را انتخاب کن و بگو «تکثیر کلیپ».');
  }
  if (/^(arm|record enable)\b|ترک.*(آرم|آماده ضبط)|آرم/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟');
    actions.updateTrack(store, track.id, { armed: !track.armed }, 'Arm track');
    return say(`${track.name} armed.`, `ترک ${track.name} برای ضبط آماده شد.`);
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
    if (!track) return fail('Which track?', 'کدام ترک؟');
    actions.updateTrack(store, track.id, { mute: true }, 'Mute');
    return say(`${track.name} muted.`, `${track.name} بی‌صدا شد.`);
  }
  if (/\bunsolo\b|از سولو دربیار/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟');
    actions.updateTrack(store, track.id, { solo: false }, 'Unsolo');
    return say(`${track.name} unsoloed.`, `سولوی ${track.name} برداشته شد.`);
  }
  if (/\bsolo\b|سولو/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟');
    actions.updateTrack(store, track.id, { solo: true }, 'Solo');
    return say(`${track.name} soloed.`, `${track.name} سولو شد.`);
  }
  if (/(pan|پن).*(left|راست|right|center|centre|وسط|چپ)|^(left|right|center)$/.test(text)) {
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
  if (/(turn up|louder|boost|raise|increase)|(بالا|زیاد|بیشتر|بلندتر)/.test(text) && !/reverb|tempo|پن|pan/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟');
    const delta = readDelta(text);
    const value = clampDb(track.volumeDb + delta);
    actions.commitParameter(store, track.id, 'volume', value);
    return say(`${track.name} at ${value.toFixed(1)} dB.`, `${track.name} روی ${value.toFixed(1)} دسی‌بل.`);
  }
  if (/(turn down|lower|quieter|reduce|decrease|down)|(کم|پایین|آرام‌تر|آهسته)/.test(text) && !/reverb|tempo|پن|pan|stop/.test(text)) {
    const track = matchTrack(store, text);
    if (!track) return fail('Which track?', 'کدام ترک؟');
    const delta = readDelta(text);
    const value = clampDb(track.volumeDb - delta);
    actions.commitParameter(store, track.id, 'volume', value);
    return say(`${track.name} at ${value.toFixed(1)} dB.`, `${track.name} روی ${value.toFixed(1)} دسی‌بل.`);
  }
  if (/set (the )?(volume|level)|volume (to )?|ولوم/.test(text)) {
    const track = matchTrack(store, text);
    const number = readNumber(text);
    if (!track || !number) return fail('Say something like "volume of bass to -6 dB".', 'مثلاً بگو «ولوم باس رو منفی ۶ دسی‌بل کن».');
    const negative = /minus|منفی/.test(text) && number.value > 0;
    const value = clampDb(negative ? -Math.abs(number.value) : number.value);
    actions.commitParameter(store, track.id, 'volume', value);
    return say(`${track.name} at ${value.toFixed(1)} dB.`, `${track.name} روی ${value.toFixed(1)} دسی‌بل.`);
  }

  // ── clips and notes ───────────────────────────────────────────────────
  if (/split|برش|دو نیم/.test(text)) {
    const done = actions.splitAtPlayhead(store);
    return done ? say('Clip split at the playhead.', 'کلیپ روی پلی‌هد برش خورد.')
      : fail('Move the playhead inside a clip first.', 'اول پلی‌هد را داخل یک کلیپ ببر.');
  }
  if (/(duplicate|copy).*clip|تکثیر کلیپ|کپی کلیپ/.test(text)) {
    if (!store.selection.clipIds.length) return fail('Select a clip first.', 'اول یک کلیپ انتخاب کن.');
    actions.duplicateSelectedClips(store);
    return say('Clip duplicated.', 'کلیپ تکثیر شد.');
  }
  if (/(delete|remove).*clip|حذف کلیپ|کلیپ رو پاک/.test(text)) {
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
  const db = text.match(/(\d+(?:\.\d+)?)\s*(db|دس[یي]\s*بل)/i);
  if (db) return Math.min(24, Math.max(0.5, Number(db[1])));
  const percent = text.match(/(\d+)\s*(%|percent|درصد)/);
  if (percent) return Math.min(24, Number(percent[1]) * 0.1);
  if (/a little|a bit|slightly|کمی|یه کم|یکم|کم/.test(text)) return 2;
  if (/a lot|much|خیلی|زیاد/.test(text)) return 6;
  return 3;
}
