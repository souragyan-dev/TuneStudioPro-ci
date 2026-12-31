// Microtonal tuning: tuning tables (12-TET, quarter-tone, Persian koron/sori
// scales and custom), note frequencies and microtonal MIDI output messages.
// Shared by both engines (through the project's `tuning` field) and the UI.

export const PITCH_CLASS_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

export const TUNING_PRESETS = [
  { id: '12tet', name: '12-TET (standard)', offsets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: '24tet', name: 'Quarter-tone (24-TET)', offsets: [0, 50, 0, 50, 0, 50, 0, 50, 0, 50, 0, 50] },
  { id: '24tet-down', name: 'Quarter-tone down (−50¢)', offsets: [0, -50, 0, -50, 0, -50, 0, -50, 0, -50, 0, -50] },
  { id: 'shur', name: 'Persian Shur (E koron)', offsets: [0, 0, 0, 0, -50, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'shur-sori', name: 'Shur + Sori (C sori, E koron)', offsets: [50, 0, 0, 0, -50, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'homayun', name: 'Persian Homayun (A koron)', offsets: [0, 0, 0, 0, 0, 0, 0, 0, 0, -50, 0, 0] },
  { id: 'custom', name: 'Custom', offsets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
];

export function clampCents(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-100, Math.min(100, Math.round(n)));
}

/** Normalises a project's tuning field (older projects may not have one). */
export function normalizeTuning(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const offsets = new Array(12).fill(0);
  if (Array.isArray(source.offsets)) {
    for (let i = 0; i < 12; i++) offsets[i] = clampCents(source.offsets[i] ?? 0);
  }
  const referenceHz = Number.isFinite(Number(source.referenceHz))
    ? Math.max(400, Math.min(480, Number(source.referenceHz)))
    : 440;
  const bendRange = Number.isFinite(Number(source.bendRange))
    ? Math.max(0.5, Math.min(24, Number(source.bendRange)))
    : 2;
  const preset = TUNING_PRESETS.find((p) => p.id === source.system);
  return {
    system: typeof source.system === 'string' ? source.system : '12tet',
    name: typeof source.name === 'string' && source.name ? source.name : (preset ? preset.name : 'Custom'),
    referenceHz,
    bendRange,
    offsets,
  };
}

export function tuningOf(project) {
  return normalizeTuning(project?.tuning);
}

/** Cents applied to a note: its pitch-class tuning offset plus the note's own bend. */
export function centsFor(pitch, tuning, noteCents = 0) {
  const t = normalizeTuning(tuning);
  const pc = ((Math.round(pitch) % 12) + 12) % 12;
  return t.offsets[pc] + clampCents(noteCents);
}

export function noteFrequency(pitch, tuning, noteCents = 0) {
  const t = normalizeTuning(tuning);
  const semis = pitch - 69 + centsFor(pitch, t, noteCents) / 100;
  return t.referenceHz * Math.pow(2, semis / 12);
}

/** Note name with its deviation, e.g. "E4 −50¢" or "A4". */
export function noteLabel(pitch, tuning, noteCents = 0) {
  const t = normalizeTuning(tuning);
  const pc = ((Math.round(pitch) % 12) + 12) % 12;
  const octave = Math.floor(Math.round(pitch) / 12) - 1;
  const cents = centsFor(pitch, t, noteCents);
  const suffix = cents === 0 ? '' : ` ${cents > 0 ? '+' : ''}${cents}¢`;
  return `${PITCH_CLASS_NAMES[pc]}${octave}${suffix}`;
}

/** 14-bit pitch-bend bytes [lsb, msb] for a deviation in cents. */
export function pitchBendBytes(cents, bendRange = 2) {
  const range = Math.max(0.5, Math.min(24, Number(bendRange) || 2));
  const norm = Math.max(-1, Math.min(1, cents / (range * 100)));
  const value = Math.max(0, Math.min(16383, Math.round(8192 + norm * 8191)));
  return [value & 0x7f, (value >> 7) & 0x7f];
}

/**
 * Microtonal MIDI output for one note: RPN 0 (pitch bend sensitivity), the
 * pitch bend for the deviation, then the note-on for the nearest 12-TET key.
 */
export function midiTuningMessages(pitch, tuning, { channel = 0, noteCents = 0, velocity = 100 } = {}) {
  const t = normalizeTuning(tuning);
  const cents = centsFor(pitch, t, noteCents);
  const base = Math.max(0, Math.min(127, Math.round(pitch + cents / 100)));
  const bendCents = cents - (base - pitch) * 100;
  const [lsb, msb] = pitchBendBytes(bendCents, t.bendRange);
  const ch = Math.max(0, Math.min(15, channel));
  const vel = Math.max(1, Math.min(127, Math.round(velocity)));
  return [
    { status: 0xb0 | ch, data: [101, 0] },          // RPN MSB = 0 (pitch bend sensitivity)
    { status: 0xb0 | ch, data: [100, 0] },          // RPN LSB = 0
    { status: 0xb0 | ch, data: [6, Math.round(t.bendRange)] }, // semitones
    { status: 0xb0 | ch, data: [38, 0] },           // cents
    { status: 0xb0 | ch, data: [101, 127] },        // RPN off
    { status: 0xb0 | ch, data: [100, 127] },
    { status: 0xe0 | ch, data: [lsb, msb] },
    { status: 0x90 | ch, data: [base, vel] },
  ];
}

/**
 * MPE lower-zone setup: sets the pitch-bend sensitivity (RPN 0) on each member
 * channel so a per-note bend can span a whole range of semitones.
 */
export function mpeZoneSetup({ memberChannels = 15, bendRange = 48 } = {}) {
  const semis = Math.max(1, Math.min(96, Math.round(bendRange)));
  const messages = [];
  for (let ch = 1; ch <= Math.max(1, Math.min(15, memberChannels)); ch++) {
    messages.push(
      { status: 0xb0 | ch, data: [101, 0] },
      { status: 0xb0 | ch, data: [100, 0] },
      { status: 0xb0 | ch, data: [6, semis] },
      { status: 0xb0 | ch, data: [38, 0] },
      { status: 0xb0 | ch, data: [101, 127] },
      { status: 0xb0 | ch, data: [100, 127] },
    );
  }
  return messages;
}
