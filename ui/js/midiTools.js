// MIDI tools: drum map, step sequencer patterns, humanize, transforms,
// arpeggiator, CC lanes, articulations, chord-chain helper and Web MIDI output.

import { TICKS_PER_QUARTER } from './store.js';

export const DRUM_MAP = [
  { id: 'kick', label: 'Kick', pitch: 36 },
  { id: 'snare', label: 'Snare', pitch: 38 },
  { id: 'rim', label: 'Rim', pitch: 37 },
  { id: 'clap', label: 'Clap', pitch: 39 },
  { id: 'hat', label: 'Closed Hat', pitch: 42 },
  { id: 'openhat', label: 'Open Hat', pitch: 46 },
  { id: 'tomLow', label: 'Low Tom', pitch: 45 },
  { id: 'tomMid', label: 'Mid Tom', pitch: 47 },
  { id: 'tomHigh', label: 'High Tom', pitch: 50 },
  { id: 'crash', label: 'Crash', pitch: 49 },
  { id: 'ride', label: 'Ride', pitch: 51 },
  { id: 'perc', label: 'Perc', pitch: 54 },
];

export const ARTICULATIONS = ['normal', 'staccato', 'accent', 'legato', 'ghost'];

/** Deterministic pseudo-random generator so tests and exports are repeatable. */
export function seededRandom(seed = 1) {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Turns a step pattern (e.g. { kick: [1,0,0,1], hat: [...] }) into notes. */
export function patternToNotes(pattern, { steps = 16, stepTicks = TICKS_PER_QUARTER / 4, startTick = 0, velocity = 0.85 } = {}) {
  const notes = [];
  for (const drum of DRUM_MAP) {
    const row = pattern[drum.id];
    if (!Array.isArray(row)) continue;
    for (let i = 0; i < steps && i < row.length; i++) {
      const value = row[i];
      if (!value) continue;
      notes.push({
        pitch: drum.pitch,
        tick: Math.max(0, Math.round(startTick + i * stepTicks)),
        lengthTicks: Math.max(20, Math.round(stepTicks * 0.5)),
        velocity: Math.min(1, Math.max(0.05, typeof value === 'number' && value > 1 ? value / 127 : velocity)),
      });
    }
  }
  notes.sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
  return notes;
}

/** Adds timing and velocity humanisation to notes (keeps ticks >= 0). */
export function humanizeNotes(notes, { timingTicks = 15, velocityRange = 0.12, seed = 7 } = {}) {
  const rnd = seededRandom(seed);
  return notes.map((note) => {
    const jitter = Math.round((rnd() * 2 - 1) * timingTicks);
    const vDelta = (rnd() * 2 - 1) * velocityRange;
    return {
      ...note,
      tick: Math.max(0, Math.round(note.tick + jitter)),
      velocity: Math.min(1, Math.max(0.05, Math.round(((note.velocity ?? 0.8) + vDelta) * 100) / 100)),
    };
  }).sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
}

/** MIDI transforms: transpose, legato, staccato, velocity scale and grid quantise. */
export function transformNotes(notes, op, value = 0, gridTicks = TICKS_PER_QUARTER / 4) {
  if (op === 'transpose') {
    const delta = Math.round(value);
    return notes.map((n) => ({ ...n, pitch: Math.max(0, Math.min(127, n.pitch + delta)) }));
  }
  if (op === 'legato') {
    const sorted = [...notes].sort((a, b) => a.tick - b.tick);
    return sorted.map((n, i) => {
      const next = sorted[i + 1];
      if (!next) return n;
      const gap = next.tick - n.tick;
      if (gap <= 0) return n;
      return { ...n, lengthTicks: Math.max(30, gap) };
    });
  }
  if (op === 'staccato') {
    return notes.map((n) => ({ ...n, lengthTicks: Math.max(30, Math.round(n.lengthTicks * 0.5)) }));
  }
  if (op === 'velocityScale') {
    const factor = Math.max(0.1, Math.min(3, Number(value) || 1));
    return notes.map((n) => ({ ...n, velocity: Math.min(1, Math.max(0.05, Math.round((n.velocity ?? 0.8) * factor * 100) / 100)) }));
  }
  if (op === 'quantize') {
    const grid = Math.max(10, Math.round(gridTicks));
    return notes.map((n) => ({ ...n, tick: Math.max(0, Math.round(n.tick / grid) * grid) }));
  }
  if (op === 'articulation') {
    return notes.map((n) => applyArticulation(n, value));
  }
  return notes.map((n) => ({ ...n }));
}

/** Applies an articulation (length/velocity shaping) to one note. */
export function applyArticulation(note, articulation) {
  const base = { ...note };
  switch (articulation) {
    case 'staccato': base.lengthTicks = Math.max(30, Math.round((note.lengthTicks || 120) * 0.45)); break;
    case 'accent': base.velocity = Math.min(1, (note.velocity ?? 0.8) + 0.2); break;
    case 'ghost': base.velocity = Math.max(0.05, (note.velocity ?? 0.8) * 0.5); break;
    case 'legato': base.lengthTicks = Math.max(30, Math.round((note.lengthTicks || 120) * 1.15)); break;
    default: break;
  }
  return base;
}

/** Generates an arpeggio from the given pitches. */
export function arpeggiate(pitches, {
  pattern = 'up', rateTicks = TICKS_PER_QUARTER / 4, lengthTicks = 4 * TICKS_PER_QUARTER,
  octaves = 1, gate = 0.8, velocity = 0.75, startTick = 0,
} = {}) {
  const pool = [];
  for (let oct = 0; oct < Math.max(1, Math.min(4, octaves)); oct++) {
    for (const pitch of pitches) pool.push(pitch + oct * 12);
  }
  pool.sort((a, b) => a - b);
  if (!pool.length) return [];
  let sequence = pool;
  if (pattern === 'down') sequence = [...pool].reverse();
  else if (pattern === 'updown') sequence = [...pool, ...pool.slice(1, -1).reverse()];
  else if (pattern === 'random') {
    const rnd = seededRandom(pitches.length * 31 + Math.round(rateTicks));
    sequence = [...pool].sort(() => rnd() - 0.5);
  }
  const notes = [];
  const step = Math.max(20, Math.round(rateTicks));
  const count = Math.max(1, Math.floor(lengthTicks / step));
  for (let i = 0; i < count; i++) {
    notes.push({
      tick: Math.max(0, Math.round(startTick + i * step)),
      pitch: sequence[i % sequence.length],
      lengthTicks: Math.max(20, Math.round(step * Math.min(1, Math.max(0.1, gate)))),
      velocity,
    });
  }
  return notes;
}

/** Common chord progressions per mode for the chord-chain assistant. */
export const CHORD_CHAINS = {
  minor: [
    { name: 'i – VI – III – VII', chords: ['Am', 'F', 'C', 'G'] },
    { name: 'i – iv – v – i', chords: ['Am', 'Dm', 'Em', 'Am'] },
    { name: 'i – VII – VI – VII', chords: ['Am', 'G', 'F', 'G'] },
  ],
  major: [
    { name: 'I – V – vi – IV', chords: ['C', 'G', 'Am', 'F'] },
    { name: 'I – vi – IV – V', chords: ['C', 'Am', 'F', 'G'] },
    { name: 'I – IV – V – I', chords: ['C', 'F', 'G', 'C'] },
  ],
  persian: [
    { name: 'Shur: i – iv – i – v', chords: ['Dm', 'Gm', 'Dm', 'Am'] },
    { name: 'Homayun: i – v – VI – iv', chords: ['Gm', 'Dm', 'Eb', 'Cm'] },
    { name: 'Segah: i – iv – v – i', chords: ['Cm', 'Fm', 'Gm', 'Cm'] },
  ],
};

/** Builds chord events for a progression over a number of bars. */
export function buildChordChain(progression, { bars = 8, barTicks = 4 * TICKS_PER_QUARTER, startTick = 0 } = {}) {
  const chords = progression.chords || progression;
  if (!chords || !chords.length) return [];
  const perChord = Math.max(1, Math.round(bars / chords.length));
  const events = [];
  for (let i = 0; i < chords.length; i++) {
    const tick = startTick + i * perChord * barTicks;
    if (tick >= startTick + bars * barTicks) break;
    events.push({ id: `ch-${i}`, name: chords[i], tick, lengthTicks: perChord * barTicks });
  }
  return events;
}

/** CC lane value at a tick (linear interpolation, 0..127). */
export function ccValueAt(points, tick) {
  if (!points || !points.length) return 0;
  if (tick <= points[0].tick) return points[0].value;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (tick <= b.tick) {
      const span = b.tick - a.tick;
      if (span <= 0) return b.value;
      const t = (tick - a.tick) / span;
      return Math.max(0, Math.min(127, a.value + (b.value - a.value) * t));
    }
  }
  return points[points.length - 1].value;
}

/** Converts a CC lane into MIDI CC messages for offline use / hardware output. */
export function ccLaneMessages(lane, { channel = 0, stepTicks = TICKS_PER_QUARTER / 16 } = {}) {
  const points = (lane?.points || []).slice().sort((a, b) => a.tick - b.tick);
  if (!points.length) return [];
  const messages = [];
  const end = points[points.length - 1].tick;
  const step = Math.max(10, Math.round(stepTicks));
  let last = -1;
  for (let tick = points[0].tick; tick <= end; tick += step) {
    const value = Math.round(ccValueAt(points, tick));
    if (value !== last) {
      messages.push({ tick, status: 0xb0 | (channel & 0x0f), data: [lane.cc ?? 1, Math.max(0, Math.min(127, value))] });
      last = value;
    }
  }
  return messages;
}

/** Web MIDI output registry: lists hardware ports and sends raw messages. */
export const midiOut = {
  access: null,
  ports: [],

  async connect() {
    if (typeof navigator === 'undefined' || !navigator.requestMIDIAccess) return [];
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch (error) {
      return [];
    }
    this.ports = [...this.access.outputs.values()].map((p) => ({ id: p.id, name: p.name, port: p }));
    return this.ports;
  },

  send(portId, messages) {
    const target = portId ? this.ports.find((p) => p.id === portId) : this.ports[0];
    if (!target) return 0;
    for (const msg of messages) {
      try {
        target.port.send(msg.data ? [msg.status, ...msg.data] : msg);
      } catch (error) { /* port closed */ }
    }
    return messages.length;
  },
};
