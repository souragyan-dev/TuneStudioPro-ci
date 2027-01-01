// Tune Studio Pro — block mixer.
// Shared by the AudioWorklet (realtime playback / recording) and the offline
// exporter, so that what you hear is exactly what gets written to disk.
// It mirrors engine/src/audio/RealtimeMixer.cpp: sample-accurate clip starts,
// clip gain + fades + envelopes + pitch, track volume, equal-power pan,
// mute/solo, automation, internal inserts (EQ / compressor), reverb sends,
// instrument tracks (synth / sampler), live notes and plugin delay compensation.

export const TICKS_PER_QUARTER = 960;

export function dbToGain(db) {
  return db <= -119 ? 0 : Math.pow(10, db / 20);
}

export function panGains(pan) {
  const p = Math.min(1, Math.max(-1, pan));
  const a = (p + 1) * 0.25 * Math.PI;
  return [Math.cos(a), Math.sin(a)];
}

// Dynamic effects that use the sidechain as their detector; every other plugin
// gets smooth sidechain ducking instead.
const SIDECHAIN_DETECTOR_TYPES = new Set([
  'comp', 'gate', 'deesser', 'transient', 'expander', 'multiband', 'dyneq', 'compo', 'compf',
]);

function ticksToSamples(ticks, bpm, sampleRate) {
  return Math.round((ticks * sampleRate * 60) / (bpm * TICKS_PER_QUARTER));
}

// ── biquad (RBJ cookbook), transposed direct form II ─────────────────────
class Biquad {
  constructor() {
    this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0;
    this.z1 = 0; this.z2 = 0;
  }

  setLowShelf(freq, gainDb, sr) {
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * freq) / sr;
    const cw = Math.cos(w0);
    const sw = Math.sin(w0);
    const alpha = (sw / 2) * Math.sqrt((A + 1 / A) * (1 / 0.9 - 1) + 2);
    const two = 2 * Math.sqrt(A) * alpha;
    const a0 = (A + 1) + (A - 1) * cw + two;
    this.b0 = (A * ((A + 1) - (A - 1) * cw + two)) / a0;
    this.b1 = (2 * A * ((A - 1) - (A + 1) * cw)) / a0;
    this.b2 = (A * ((A + 1) - (A - 1) * cw - two)) / a0;
    this.a1 = (-2 * ((A - 1) + (A + 1) * cw)) / a0;
    this.a2 = ((A + 1) + (A - 1) * cw - two) / a0;
  }

  setPeaking(freq, gainDb, q, sr) {
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * freq) / sr;
    const cw = Math.cos(w0);
    const sw = Math.sin(w0);
    const alpha = sw / (2 * q);
    const a0 = 1 + alpha / A;
    this.b0 = (1 + alpha * A) / a0;
    this.b1 = (-2 * cw) / a0;
    this.b2 = (1 - alpha * A) / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha / A) / a0;
  }

  setHighShelf(freq, gainDb, sr) {
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * freq) / sr;
    const cw = Math.cos(w0);
    const sw = Math.sin(w0);
    const alpha = (sw / 2) * Math.sqrt((A + 1 / A) * (1 / 0.9 - 1) + 2);
    const two = 2 * Math.sqrt(A) * alpha;
    const a0 = (A + 1) - (A - 1) * cw + two;
    this.b0 = (A * ((A + 1) + (A - 1) * cw + two)) / a0;
    this.b1 = (-2 * A * ((A - 1) + (A + 1) * cw)) / a0;
    this.b2 = (A * ((A + 1) + (A - 1) * cw - two)) / a0;
    this.a1 = (2 * ((A - 1) - (A + 1) * cw)) / a0;
    this.a2 = ((A + 1) - (A - 1) * cw - two) / a0;
  }

  /** RBJ 2nd-order high-pass (Butterworth at q = 0.7071). */
  setHighpass(freq, q, sr) {
    const w0 = (2 * Math.PI * freq) / sr;
    const cw = Math.cos(w0);
    const sw = Math.sin(w0);
    const alpha = sw / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = ((1 + cw) / 2) / a0;
    this.b1 = (-(1 + cw)) / a0;
    this.b2 = ((1 + cw) / 2) / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  /** RBJ 2nd-order low-pass (Butterworth at q = 0.7071). */
  setLowpass(freq, q, sr) {
    const w0 = (2 * Math.PI * freq) / sr;
    const cw = Math.cos(w0);
    const sw = Math.sin(w0);
    const alpha = sw / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = ((1 - cw) / 2) / a0;
    this.b1 = (1 - cw) / a0;
    this.b2 = ((1 - cw) / 2) / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  /** RBJ 2nd-order band-pass with 0 dB peak gain (q sets the bandwidth). */
  setBandpass(freq, q, sr) {
    const w0 = (2 * Math.PI * freq) / sr;
    const cw = Math.cos(w0);
    const sw = Math.sin(w0);
    const alpha = sw / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = alpha / a0;
    this.b1 = 0;
    this.b2 = -alpha / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    // flush subnormal decay tails to keep long sessions fast and click-free
    if (Math.abs(this.z1) < 1e-20 && Math.abs(this.z2) < 1e-20) { this.z1 = 0; this.z2 = 0; }
    return Math.abs(y) < 1e-18 ? 0 : y;
  }
}

// ── reverb (Freeverb-style) ──────────────────────────────────────────────
class Comb {
  constructor(size, feedback, damp) {
    this.buf = new Float32Array(Math.max(1, size));
    this.idx = 0;
    this.feedback = feedback;
    this.damp = damp;
    this.store = 0;
  }
  process(x) {
    const out = this.buf[this.idx];
    this.store = out * (1 - this.damp) + this.store * this.damp;
    if (Math.abs(this.store) < 1e-20) this.store = 0;
    this.buf[this.idx] = x + this.store * this.feedback;
    this.idx = (this.idx + 1) % this.buf.length;
    return out;
  }
}

class Allpass {
  constructor(size) {
    this.buf = new Float32Array(Math.max(1, size));
    this.idx = 0;
  }
  process(x) {
    const bufout = this.buf[this.idx];
    const out = -x + bufout;
    this.buf[this.idx] = x + bufout * 0.5;
    this.idx = (this.idx + 1) % this.buf.length;
    return out;
  }
}

const COMB_DELAYS = [1116, 1188, 1277, 1356, 1422, 1491];
const ALLPASS_DELAYS = [556, 441, 341];

class Reverb {
  constructor(sampleRate) {
    this.sr = 0;
    this.setSampleRate(sampleRate);
  }
  setSampleRate(sr) {
    if (this.sr === sr) return;
    this.sr = sr;
    const k = sr / 44100;
    const make = (extra) => ({
      combs: COMB_DELAYS.map((d) => new Comb(Math.round((d + extra) * k), 0.84, 0.28)),
      allpasses: ALLPASS_DELAYS.map((d) => new Allpass(Math.round((d + extra) * k))),
    });
    this.left = make(0);
    this.right = make(23);
  }
  process(sendL, sendR, frames, outL, outR, returnGain) {
    const wet = this.scratchWet && this.scratchWetL.length >= frames ? this.scratchWetL : (this.scratchWetL = new Float32Array(Math.max(256, frames)));
    const wetR = this.scratchWet && this.scratchWetR.length >= frames ? this.scratchWetR : (this.scratchWetR = new Float32Array(Math.max(256, frames)));
    this.scratchWet = true;
    const run = (chain, src, out) => {
      for (let i = 0; i < frames; i++) {
        const x = src[i] * 0.015;
        let acc = 0;
        for (const comb of chain.combs) acc += comb.process(x);
        for (const ap of chain.allpasses) acc = ap.process(acc);
        out[i] = acc * returnGain;
      }
    };
    run(this.left, sendL, wet);
    run(this.right, sendR, wetR);
    for (let i = 0; i < frames; i++) {
      outL[i] += wet[i];
      outR[i] += wetR[i];
    }
  }
}

// ── automation and clip envelopes ─────────────────────────────────────────
export function automationValueAt(points, tick) {
  if (!points || points.length === 0) return null;
  const last = points[points.length - 1];
  if (tick <= points[0].tick) return points[0].value;
  if (tick >= last.tick) return last.value;
  let prev = points[0];
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    if (tick <= p.tick) {
      const span = p.tick - prev.tick;
      if (span <= 0) return p.value;
      return prev.value + (p.value - prev.value) * ((tick - prev.tick) / span);
    }
    prev = p;
  }
  return last.value;
}

/** points: [{ t: 0..1 along the clip, gain }] */
export function envelopeAt(points, u) {
  if (!points || points.length === 0) return 1;
  if (u <= points[0].t) return points[0].gain;
  const last = points[points.length - 1];
  if (u >= last.t) return last.gain;
  let prev = points[0];
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    if (u <= p.t) {
      const span = p.t - prev.t;
      if (span <= 0) return p.gain;
      return prev.gain + (p.gain - prev.gain) * ((u - prev.t) / span);
    }
    prev = p;
  }
  return last.gain;
}

// microtonal tuning: per pitch-class cent offsets plus a reference pitch
function normalizeTuning(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const offsets = new Array(12).fill(0);
  if (Array.isArray(source.offsets)) {
    for (let i = 0; i < 12; i++) {
      const value = Number(source.offsets[i]);
      offsets[i] = Number.isFinite(value) ? Math.max(-100, Math.min(100, value)) : 0;
    }
  }
  const referenceHz = Number.isFinite(Number(source.referenceHz)) && Number(source.referenceHz) >= 400
    ? Number(source.referenceHz) : 440;
  return { referenceHz, offsets };
}

// ── inserts ───────────────────────────────────────────────────────────────
function createInsertState(slot, sr) {
  if (slot.type === 'eq') {
    return {
      type: 'eq',
      low: [new Biquad(), new Biquad()],
      mid: [new Biquad(), new Biquad()],
      high: [new Biquad(), new Biquad()],
    };
  }
  if (slot.type === 'comp') {
    return {
      type: 'comp',
      env: 0,
      attackCoeff: 1 - Math.exp(-1 / (0.01 * sr)),
      releaseCoeff: 1 - Math.exp(-1 / (0.12 * sr)),
    };
  }
  if (slot.type === 'gate') {
    return {
      type: 'gate',
      env: 1,
      holdLeft: 0,
      attackCoeff: 1 - Math.exp(-1 / (0.001 * sr)),
      releaseCoeff: 1 - Math.exp(-1 / (0.15 * sr)),
    };
  }
  if (slot.type === 'tilt') {
    return {
      type: 'tilt',
      low: [new Biquad(), new Biquad()],
      high: [new Biquad(), new Biquad()],
      applied: null,
    };
  }
  if (slot.type === 'delay') {
    const size = Math.round(sr * 2.1);
    return {
      type: 'delay',
      bufL: new Float32Array(size),
      bufR: new Float32Array(size),
      pos: 0,
      lpL: 0,
      lpR: 0,
    };
  }
  if (slot.type === 'chorus' || slot.type === 'flanger') {
    return { type: slot.type, bufL: null, bufR: null, pos: 0, phase: 0 };
  }
  if (slot.type === 'distortion') {
    return { type: 'distortion', lpL: 0, lpR: 0 };
  }
  if (slot.type === 'bitcrusher') {
    return { type: 'bitcrusher', holdL: 0, holdR: 0, count: 0 };
  }
  if (slot.type === 'phaser') {
    return { type: 'phaser', px1: new Float64Array(8), py1: new Float64Array(8), phase: 0, fbL: 0, fbR: 0 };
  }
  if (slot.type === 'deesser') {
    return {
      type: 'deesser',
      hp: [new Biquad(), new Biquad()],
      hpApplied: -1,
      envDb: 0,
      attackCoeff: 1 - Math.exp(-1 / (0.001 * sr)),
      releaseCoeff: 1 - Math.exp(-1 / (0.06 * sr)),
    };
  }
  if (slot.type === 'transient') {
    return {
      type: 'transient',
      fast: 0,
      slow: 0,
      fastAttack: 1 - Math.exp(-1 / (0.0005 * sr)),
      fastRelease: 1 - Math.exp(-1 / (0.03 * sr)),
      slowAttack: 1 - Math.exp(-1 / (0.015 * sr)),
      slowRelease: 1 - Math.exp(-1 / (0.18 * sr)),
    };
  }
  if (slot.type === 'expander') {
    return {
      type: 'expander',
      envDb: 0,
      attackCoeff: 1 - Math.exp(-1 / (0.002 * sr)),
      releaseCoeff: 1 - Math.exp(-1 / (0.12 * sr)),
    };
  }
  if (slot.type === 'multiband') {
    return {
      type: 'multiband',
      lp: [new Biquad(), new Biquad()],
      hp: [new Biquad(), new Biquad()],
      found: false,
      env: new Float64Array(3),
      attackCoeff: 1 - Math.exp(-1 / (0.005 * sr)),
      releaseCoeff: 1 - Math.exp(-1 / (0.1 * sr)),
    };
  }
  if (slot.type === 'stereodelay') {
    const size = Math.round(sr * 2.1);
    return { type: 'stereodelay', bufL: new Float32Array(size), bufR: new Float32Array(size), pos: 0 };
  }
  if (slot.type === 'plate') {
    const bases = [1733, 2063, 2477, 2903];
    const bufL = [], bufR = [], lenL = [], lenR = [];
    for (let k = 0; k < 4; k++) {
      const maxL = Math.ceil((bases[k] * 1.5 * sr) / 48000) + 8;
      const maxR = Math.ceil((bases[k] * 1.5 * 1.03 * sr) / 48000) + 8;
      bufL.push(new Float32Array(maxL));
      bufR.push(new Float32Array(maxR));
      lenL.push(maxL);
      lenR.push(maxR);
    }
    return {
      type: 'plate', bases, bufL, bufR, lenL, lenR,
      posL: [0, 0, 0, 0], posR: [0, 0, 0, 0],
      lpL: [0, 0, 0, 0], lpR: [0, 0, 0, 0],
      hL: new Float64Array(4), hR: new Float64Array(4),
      aL: new Float64Array(4), aR: new Float64Array(4),
      appliedSize: -1,
    };
  }
  if (slot.type === 'pitchshifter') {
    const w = Math.max(64, Math.round(sr * 0.04));
    const size = w + 8;
    return { type: 'pitchshifter', bufL: new Float32Array(size), bufR: new Float32Array(size), size, w, pos: 0, phase: 0 };
  }
  if (slot.type === 'dyneq') {
    return {
      type: 'dyneq',
      bp: [new Biquad(), new Biquad()],
      bpApplied: '',
      envDb: 0,
      attackCoeff: 1 - Math.exp(-1 / (0.003 * sr)),
      releaseCoeff: 1 - Math.exp(-1 / (0.08 * sr)),
    };
  }
  if (slot.type === 'lineareq') {
    const taps = 255;
    return {
      type: 'lineareq',
      taps,
      kernel: null,
      applied: '',
      histL: new Float64Array(taps),
      histR: new Float64Array(taps),
      pos: 0,
    };
  }
  if (slot.type === 'spring') {
    const size = Math.round(sr * 0.05);
    const apBufL = [], apBufR = [], apLen = [], apPosL = [], apPosR = [];
    for (const ms of [5.1, 7.3, 9.7, 12.1]) {
      const len = Math.max(8, Math.round((ms / 1000) * sr));
      apBufL.push(new Float32Array(len));
      apBufR.push(new Float32Array(len));
      apLen.push(len);
      apPosL.push(0);
      apPosR.push(0);
    }
    return {
      type: 'spring',
      bufL: new Float32Array(size), bufR: new Float32Array(size), bufSize: size, pos: 0,
      lpL: 0, lpR: 0,
      apBufL, apBufR, apLen, apPosL, apPosR,
    };
  }
  if (slot.type === 'compo' || slot.type === 'compf') {
    return {
      type: slot.type,
      env: 0,
      attackCoeff: 1 - Math.exp(-1 / (0.01 * sr)),
      releaseCoeff: 1 - Math.exp(-1 / (0.12 * sr)),
    };
  }
  if (slot.type === 'eqa') {
    return {
      type: 'eqa',
      low: [new Biquad(), new Biquad()],
      mid: [new Biquad(), new Biquad()],
      high: [new Biquad(), new Biquad()],
    };
  }
  if (slot.type === 'tapedelay') {
    const size = Math.round(sr * 2.1) + 8;
    return { type: 'tapedelay', bufL: new Float32Array(size), bufR: new Float32Array(size), pos: 0, lpL: 0, lpR: 0, phase: 0, flutter: 0 };
  }
  if (slot.type === 'bbdchorus') {
    const size = Math.ceil(((26 / 1000) * sr)) + 8;
    const hp = [new Biquad(), new Biquad()];
    const lp = [new Biquad(), new Biquad()];
    for (let c = 0; c < 2; c++) {
      hp[c].setHighpass(90, 0.7071, sr);
      lp[c].setLowpass(5500, 0.7071, sr);
    }
    return {
      type: 'bbdchorus',
      bufL: new Float32Array(size), bufR: new Float32Array(size), size, pos: 0, phase: 0,
      hp, lp,
    };
  }
  if (slot.type === 'overdrive') {
    return { type: 'overdrive', lpL: 0, lpR: 0 };
  }
  if (slot.type === 'chroma') {
    const bases = [1733, 2063, 2477, 2903];
    const bufL = [], bufR = [], lenL = [], lenR = [];
    for (let k = 0; k < 4; k++) {
      const maxL = Math.ceil((bases[k] * 1.6 * sr) / 48000) + 8;
      const maxR = Math.ceil((bases[k] * 1.6 * 1.03 * sr) / 48000) + 8;
      bufL.push(new Float32Array(maxL));
      bufR.push(new Float32Array(maxR));
      lenL.push(maxL);
      lenR.push(maxR);
    }
    const preSize = Math.round(sr * 0.25) + 4;
    return {
      type: 'chroma', bases, bufL, bufR, lenL, lenR,
      posL: [0, 0, 0, 0], posR: [0, 0, 0, 0],
      lpL: [0, 0, 0, 0], lpR: [0, 0, 0, 0],
      hL: new Float64Array(4), hR: new Float64Array(4),
      aL: new Float64Array(4), aR: new Float64Array(4),
      preL: new Float32Array(preSize), preR: new Float32Array(preSize), preSize, prePos: 0,
      appliedSize: -1,
    };
  }
  return { type: 'passthrough' };
}

/** Linear-phase EQ kernel: frequency-sampled RBJ magnitude response, Hann-windowed. */
function designLinearPhaseKernel(lowDb, midDb, highDb, sr, taps) {
  const half = (taps - 1) / 2;
  const ls = new Biquad();
  ls.setLowShelf(180, lowDb, sr);
  const pk = new Biquad();
  pk.setPeaking(1000, midDb, 0.9, sr);
  const hs = new Biquad();
  hs.setHighShelf(6500, highDb, sr);
  const mag = (bq, z1r, z1i, z2r, z2i) => {
    const nr = bq.b0 + bq.b1 * z1r + bq.b2 * z2r;
    const ni = bq.b1 * z1i + bq.b2 * z2i;
    const dr = 1 + bq.a1 * z1r + bq.a2 * z2r;
    const di = bq.a1 * z1i + bq.a2 * z2i;
    return Math.sqrt((nr * nr + ni * ni) / (dr * dr + di * di));
  };
  const h = new Float64Array(taps);
  let dc = 1;
  for (let n = 0; n < taps; n++) {
    let sum = 0;
    for (let k = 0; k <= half; k++) {
      const w = (2 * Math.PI * k) / taps;
      const z1r = Math.cos(-w), z1i = Math.sin(-w);
      const z2r = Math.cos(-2 * w), z2i = Math.sin(-2 * w);
      const m = mag(ls, z1r, z1i, z2r, z2i) * mag(pk, z1r, z1i, z2r, z2i) * mag(hs, z1r, z1i, z2r, z2i);
      if (k === 0) {
        dc = m;
        sum += m;
      } else if (k === half) {
        sum += m * Math.cos((2 * Math.PI * k * (n - half)) / taps);
      } else {
        sum += 2 * m * Math.cos((2 * Math.PI * k * (n - half)) / taps);
      }
    }
    const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (taps - 1));
    h[n] = (sum / taps) * win;
  }
  let sumH = 0;
  for (let n = 0; n < taps; n++) sumH += h[n];
  if (Math.abs(sumH) > 1e-9) {
    const scale = dc / sumH;
    for (let n = 0; n < taps; n++) h[n] *= scale;
  }
  return h;
}

function configureEq(state, params, sr) {
  const lowDb = params.lowDb ?? 0;
  const midDb = params.midDb ?? 0;
  const highDb = params.highDb ?? 0;
  for (let c = 0; c < 2; c++) {
    state.low[c].setLowShelf(180, lowDb, sr);
    state.mid[c].setPeaking(1000, midDb, 0.9, sr);
    state.high[c].setHighShelf(6500, highDb, sr);
  }
}

// ── instruments (stateless, so seeking and exporting stay sample accurate) ─
function waveValue(wave, phase) {
  if (wave === 'sine') return Math.sin(phase);
  if (wave === 'square') return Math.tanh(Math.sin(phase) * 4) * 0.72;
  if (wave === 'tri') {
    const t = (phase / (2 * Math.PI)) % 1;
    return 1 - 4 * Math.abs(t - 0.5);
  }
  const t = (phase / (2 * Math.PI)) % 1;      // saw
  return 2 * t - 1;
}

function renderNote(track, note, from, to, startSample, L, R, sr, tuning) {
  const pitch = note.pitch;
  const velocity = note.velocity ?? 0.8;
  const pc = ((pitch % 12) + 12) % 12;
  const cents = (tuning ? tuning.offsets[pc] : 0) + (note.cents || 0);
  const endSample = Math.min(note.endSample ?? Infinity, note.startSample + sr * 30);

  if (track.instrument.type === 'sampler') {
    const source = track.sampler;
    if (!source || !source[0]) return;
    const root = track.instrument.rootPitch ?? 60;
    const rate = Math.pow(2, (pitch - root + cents / 100) / 12);
    const srcLen = source[0].length;
    const sL = source[0];
    const sR = source.length > 1 ? source[1] : source[0];
    for (let p = from; p < to; p++) {
      const pos = (p - note.startSample) * rate;
      if (pos < 0) continue;
      const i0 = Math.floor(pos);
      if (i0 + 1 >= srcLen) break;
      const frac = pos - i0;
      const g = velocity * 0.9;
      const di = p - startSample;
      L[di] += (sL[i0] * (1 - frac) + sL[i0 + 1] * frac) * g;
      R[di] += (sR[i0] * (1 - frac) + sR[i0 + 1] * frac) * g;
    }
    return;
  }

  const inst = track.instrument;
  const wave = inst.wave || 'saw';
  const attack = Math.max(0.001, inst.attack ?? 0.01);
  const decay = 0.12;
  const sustain = Math.min(1, Math.max(0, inst.sustain ?? 0.7));
  const release = Math.max(0.005, inst.release ?? 0.25);
  const detune = inst.detune ?? 0.005;
  const referenceHz = tuning ? tuning.referenceHz : 440;
  const frequency = referenceHz * Math.pow(2, (pitch - 69 + cents / 100) / 12);
  const level = (inst.level ?? 0.22) * velocity;

  for (let p = from; p < to; p++) {
    const local = (p - note.startSample) / sr;
    const remaining = (endSample - p) / sr;
    let env = 1;
    if (local < attack) env = local / attack;
    else if (local < attack + decay) env *= 1 - (1 - sustain) * ((local - attack) / decay);
    else env *= sustain;
    if (remaining < release) env *= Math.max(0, remaining / release);
    if (env <= 0) continue;

    const p1 = 2 * Math.PI * frequency * (1 - detune) * local;
    const p2 = 2 * Math.PI * frequency * (1 + detune) * local;
    const p3 = 2 * Math.PI * frequency * 0.5 * local;
    const v = (waveValue(wave, p1) + 0.55 * waveValue(wave, p2) + 0.35 * waveValue('sine', p3)) * level * env;
    const di = p - startSample;
    L[di] += v;
    R[di] += v;
  }
}

// ── mixer ────────────────────────────────────────────────────────────────
export class Mixer {
  constructor(sampleRate = 48000) {
    this.sr = sampleRate;
    this.sources = new Map();
    this.tracks = [];
    this.masterVolume = 1;
    this.reverbReturn = dbToGain(-8);
    this.reverb = new Reverb(sampleRate);
    this.anySolo = false;
    this.trackPeaks = [];
    this.masterPeakL = 0;
    this.masterPeakR = 0;
    this.scratch = null;
    this.maxLatency = 0;
    this.liveNotes = new Map();   // trackId -> [{ pitch, velocity, startSample, endSample }]
    this.tuning = normalizeTuning(null);
    this.trackOrder = [];
    this.busBuffers = new Map();
    this.lastTrackPeaks = new Float32Array(0);
  }

  setSource(id, channels) {
    this.sources.set(id, channels);
  }

  /** Instant parameter change coming from the UI while a control is being dragged. */
  setLive(trackId, patch) {
    const track = this.tracks.find((t) => t.id === trackId);
    if (!track) return;
    if ('volumeDb' in patch) track.volumeDb = patch.volumeDb;
    if ('pan' in patch) track.pan = patch.pan;
    if ('send' in patch) track.send = patch.send;
    if ('inputGainDb' in patch) track.inputGain = dbToGain(patch.inputGainDb);
    if ('phaseInvert' in patch) track.phaseInvert = !!patch.phaseInvert;
    if ('hpfHz' in patch) track.hpfHz = Math.max(0, Number(patch.hpfHz) || 0);
    if ('mute' in patch) track.mute = !!patch.mute;
    if ('solo' in patch) {
      track.solo = !!patch.solo;
      this.anySolo = this.tracks.some((t2) => t2.solo);
    }
    if ('inserts' in patch) {
      for (const slot of patch.inserts) {
        const target = track.inserts.find((i) => i.slot.id === slot.id);
        if (!target || !slot.params) continue;
        for (const [name, value] of Object.entries(slot.params)) {
          target.baseParams[name] = value;
          if (!target.lanes.some(([n]) => n === name)) target.slot.params[name] = value;
        }
      }
    }
  }

  /** Live note from the on-screen keyboard or a MIDI controller. */
  noteOn(trackId, pitch, velocity, position) {
    if (!this.liveNotes.has(trackId)) this.liveNotes.set(trackId, []);
    this.liveNotes.get(trackId).push({ pitch, velocity: velocity ?? 0.8, startSample: position, endSample: null });
  }

  noteOff(trackId, pitch, position) {
    const notes = this.liveNotes.get(trackId);
    if (!notes) return;
    for (let i = notes.length - 1; i >= 0; i--) {
      if (notes[i].pitch === pitch && notes[i].endSample === null) {
        notes[i].endSample = Math.max(notes[i].startSample + 1, position);
        return;
      }
    }
  }

  clearLiveNotes() {
    this.liveNotes.clear();
  }

  setProject(project, sampleRate = this.sr) {
    if (sampleRate !== this.sr) {
      this.sr = sampleRate;
      this.reverb.setSampleRate(sampleRate);
    }
    const sr = this.sr;
    const bpm = project.tempo?.bpm ?? 120;
    this.ticksPerSample = (bpm * TICKS_PER_QUARTER) / (sr * 60);
    this.masterVolume = dbToGain(project.master?.volumeDb ?? 0);
    this.reverbReturn = dbToGain(project.master?.reverbReturnDb ?? -8);
    this.tuning = normalizeTuning(project.tuning);
    this.anySolo = project.tracks.some((t) => t.solo);

    this.tracks = project.tracks.map((track) => ({
      id: track.id,
      kind: track.kind || 'audio',
      mute: track.mute,
      solo: track.solo,
      volumeDb: track.volumeDb,
      pan: track.pan,
      inputGain: dbToGain(track.inputGainDb ?? 0),
      phaseInvert: !!track.phaseInvert,
      hpfHz: Math.max(0, Number(track.hpfHz) || 0),
      hpfApplied: -1,
      hpfL: new Biquad(),
      hpfR: new Biquad(),
      smoothInGain: null,
      send: track.sends?.reverb ?? 0,
      sendPreFader: !!track.sends?.preFader,
      outputBus: track.outputBus || null,
      vcaId: track.vcaId || null,
      delayMs: Math.max(0, Math.min(500, Number(track.delayMs) || 0)),
      sidechainId: track.sidechainId || null,
      isBusLike: track.kind === 'bus' || track.kind === 'fx' || track.kind === 'group',
      isVca: track.kind === 'vca',
      busId: null,
      vcaGain: 1,
      sidechainIndex: -1,
      delaySamples: Math.round((Math.max(0, Math.min(500, Number(track.delayMs) || 0)) / 1000) * sr),
      trackDelayState: null,
      automation: {
        volume: track.automation?.volume ?? { mode: 'off', points: [] },
        pan: track.automation?.pan ?? { mode: 'off', points: [] },
      },
      clips: track.clips.map((c) => ({
        source: c.source,
        gain: c.gain ?? 1,
        startSample: ticksToSamples(c.startTicks, bpm, sr),
        lengthSamples: ticksToSamples(c.lengthTicks, bpm, sr),
        offsetSamples: ticksToSamples(c.offsetTicks, bpm, sr),
        fadeInSamples: ticksToSamples(c.fadeInTicks ?? 0, bpm, sr),
        fadeOutSamples: ticksToSamples(c.fadeOutTicks ?? 0, bpm, sr),
        rate: Math.pow(2, (c.pitchSemitones ?? 0) / 12),
        envelope: c.envelope ?? null,
      })),
      notes: track.kind === 'instrument'
        ? (track.notes || []).map((n) => ({
            pitch: n.pitch,
            velocity: n.velocity ?? 0.8,
            cents: n.cents ?? 0,
            startSample: ticksToSamples(n.tick, bpm, sr),
            endSample: ticksToSamples(n.tick + n.lengthTicks, bpm, sr),
          }))
        : [],
      instrument: track.instrument || { type: 'synth', wave: 'saw' },
      sampler: track.instrument?.source ? this.sources.get(track.instrument.source) : null,
      inserts: (track.inserts || []).map((slot) => {
        const lanes = [];
        const prefix = `ins:${slot.id}:`;
        for (const [key, lane] of Object.entries(track.automation || {})) {
          if (!key.startsWith(prefix) || !lane || !lane.points || !lane.points.length) continue;
          if (lane.mode === 'off') continue;
          lanes.push([key.slice(prefix.length), lane.points]);
        }
        const base = { ...(slot.params || {}) };
        return {
          slot: { ...slot, params: { ...base } },
          baseParams: base,
          lanes,
          bypassed: !!slot.bypassed,
          latency: Math.max(0, slot.latencySamples || 0),
          sidechainOverride: Object.prototype.hasOwnProperty.call(slot, 'sidechainId'),
          sidechainId: Object.prototype.hasOwnProperty.call(slot, 'sidechainId') ? (slot.sidechainId || null) : undefined,
          sidechainIndex: -1,
          scEnv: 1,
          state: createInsertState(slot, sr),
        };
      }),
      latency: (track.inserts || []).reduce((sum, slot) => sum + (slot.bypassed ? 0 : Math.max(0, slot.latencySamples || 0)), 0),
      // de-zipper state: gain / pan ramp smoothly toward their targets
      smoothGain: null,
      smoothPanL: null,
      smoothPanR: null,
    }));

    this.maxLatency = this.tracks.reduce((max, t) => Math.max(max, t.latency), 0);
    this.trackDelay = this.tracks.map((t) => this.maxLatency - t.latency);
    this.delayBuffers = [];
    this.trackPeaks = new Float32Array(this.tracks.length);

    // routing: resolve bus targets, VCA gains and sidechain sources
    const busIds = new Set(this.tracks.filter((t) => t.isBusLike).map((t) => t.id));
    const vcaTracks = new Map(this.tracks.filter((t) => t.isVca).map((t) => [t.id, t]));
    for (const t of this.tracks) {
      t.busId = t.outputBus && busIds.has(t.outputBus) && t.outputBus !== t.id ? t.outputBus : null;
      const vca = t.vcaId ? vcaTracks.get(t.vcaId) : null;
      t.vcaGain = vca ? dbToGain(vca.volumeDb) : 1;
    }
    this.tracks.forEach((t, index) => {
      if (!t.sidechainId) return;
      const srcIndex = this.tracks.findIndex((other) => other.id === t.sidechainId);
      t.sidechainIndex = srcIndex >= 0 && srcIndex !== index ? srcIndex : -1;
    });
    // per-insert sidechain: an explicit insert.sidechainId overrides the
    // track's source; otherwise the track-level sidechain is used.
    this.tracks.forEach((t, index) => {
      for (const ins of t.inserts) {
        const sourceId = ins.sidechainOverride ? ins.sidechainId : t.sidechainId;
        ins.sidechainIndex = sourceId
          ? this.tracks.findIndex((other) => other.id === sourceId && other.id !== t.id)
          : -1;
      }
    });
    this.trackOrder = [];
    this.tracks.forEach((t, index) => { if (!t.isVca && !t.isBusLike) this.trackOrder.push(index); });
    this.tracks.forEach((t, index) => { if (!t.isVca && t.isBusLike) this.trackOrder.push(index); });
    this.busBuffers = new Map();
    for (const t of this.tracks) if (t.isBusLike) this.busBuffers.set(t.id, null);
    this.lastTrackPeaks = new Float32Array(this.tracks.length);
  }

  /** Per-track delay line (track.delayMs) applied after the fader. */
  applyTrackDelay(track, L, R, frames) {
    const delay = track.delaySamples;
    if (delay <= 0) return;
    let state = track.trackDelayState;
    if (!state || state.L.length !== delay) {
      state = track.trackDelayState = { L: new Float32Array(delay), R: new Float32Array(delay), pos: 0 };
    }
    for (let i = 0; i < frames; i++) {
      const read = state.pos;
      const dl = state.L[read];
      const dr = state.R[read];
      state.L[read] = L[i];
      state.R[read] = R[i];
      state.pos = (read + 1) % delay;
      L[i] = dl;
      R[i] = dr;
    }
  }

  /** Circular delay line used by plugin delay compensation. */
  applyDelay(trackIndex, data, frames, channel) {
    const delay = this.trackDelay ? this.trackDelay[trackIndex] : 0;
    if (!delay) return;
    if (!this.delayBuffers) this.delayBuffers = [];
    const key = trackIndex * 2 + channel;
    let state = this.delayBuffers[key];
    if (!state || state.buf.length !== delay * 2) {
      state = this.delayBuffers[key] = { buf: new Float64Array(delay * 2), pos: 0 };
    }
    const size = state.buf.length;
    for (let i = 0; i < frames; i++) {
      const readPos = (state.pos - delay + size) % size;
      const delayed = state.buf[readPos];
      state.buf[state.pos] = data[i];
      state.pos = (state.pos + 1) % size;
      data[i] = delayed;
    }
  }

  ensureScratch(frames) {
    if (!this.scratch || this.scratch.n < frames) {
      const n = Math.max(frames, 256);
      this.scratch = {
        n,
        trackL: new Float64Array(n),
        trackR: new Float64Array(n),
        sendL: new Float64Array(n),
        sendR: new Float64Array(n),
      };
    }
    if (this.busBuffers) {
      for (const id of this.busBuffers.keys()) {
        let buf = this.busBuffers.get(id);
        if (!buf || buf[0].length < this.scratch.n) {
          buf = [new Float64Array(this.scratch.n), new Float64Array(this.scratch.n)];
          this.busBuffers.set(id, buf);
        }
      }
    }
    return this.scratch;
  }

  /** Renders [startSample, startSample + frames) into outL/outR (Float32Array). */
  processBlock(startSample, frames, outL, outR) {
    const sc = this.ensureScratch(frames);
    const { trackL, trackR, sendL, sendR } = sc;
    sendL.fill(0, 0, frames);
    sendR.fill(0, 0, frames);
    outL.fill(0, 0, frames);
    outR.fill(0, 0, frames);
    if (this.busBuffers) {
      for (const buf of this.busBuffers.values()) {
        if (buf) {
          buf[0].fill(0, 0, frames);
          buf[1].fill(0, 0, frames);
        }
      }
    }

    const ticksPerSample = this.ticksPerSample;
    const sr = this.sr;

    for (const ti of this.trackOrder) {
      const track = this.tracks[ti];
      const audible = !track.mute && (!this.anySolo || track.solo);
      trackL.fill(0, 0, frames);
      trackR.fill(0, 0, frames);
      if (!audible) continue;

      if (track.isBusLike) {
        const buf = this.busBuffers.get(track.id);
        if (buf) {
          for (let i = 0; i < frames; i++) {
            trackL[i] = buf[0][i];
            trackR[i] = buf[1][i];
          }
        }
      } else {
      // 1. audio clips
      for (const clip of track.clips) {
        const from = Math.max(startSample, clip.startSample);
        const to = Math.min(startSample + frames, clip.startSample + clip.lengthSamples);
        if (to <= from) continue;
        const src = this.sources.get(clip.source);
        if (!src || !src[0]) continue;
        const mono = src.length === 1;
        const sL = src[0];
        const sR = mono ? src[0] : src[1];
        const srcLen = sL.length;
        const clipEnd = clip.startSample + clip.lengthSamples;
        const g = clip.gain;
        const fadeIn = clip.fadeInSamples;
        const fadeOut = clip.fadeOutSamples;
        const len = Math.max(1, clip.lengthSamples);
        const envPoints = clip.envelope;
        const envStart = envPoints ? envelopeAt(envPoints, (from - clip.startSample) / len) : 1;
        const envEnd = envPoints ? envelopeAt(envPoints, (to - clip.startSample) / len) : 1;
        const rate = clip.rate || 1;

        for (let p = from; p < to; p++) {
          const rel = (p - clip.startSample) / len;
          let env = g * (envPoints ? envStart + (envEnd - envStart) * ((p - from) / Math.max(1, to - from)) : 1);
          if (fadeIn > 0 && (p - clip.startSample) < fadeIn) env *= (p - clip.startSample) / fadeIn;
          if (fadeOut > 0) {
            const remain = clipEnd - p;
            if (remain < fadeOut) env *= Math.max(0, remain / fadeOut);
          }
          void rel;
          const srcPos = clip.offsetSamples + (p - clip.startSample) * rate;
          const i0 = Math.floor(srcPos);
          if (i0 < 0 || i0 >= srcLen) continue;
          const frac = srcPos - i0;
          const i1 = Math.min(srcLen - 1, i0 + 1);
          const di = p - startSample;
          trackL[di] += (sL[i0] * (1 - frac) + sL[i1] * frac) * env;
          trackR[di] += (sR[i0] * (1 - frac) + sR[i1] * frac) * env;
        }
      }

      // 2. instrument notes (patterns + live input)
      if (track.kind === 'instrument') {
        const live = this.liveNotes.get(track.id) || [];
        const all = live.length ? track.notes.concat(live) : track.notes;
        for (const note of all) {
          const noteEnd = note.endSample ?? (note.startSample + sr * 30);
          if (noteEnd <= startSample || note.startSample >= startSample + frames) continue;
          const from = Math.max(startSample, note.startSample);
          const to = Math.min(startSample + frames, noteEnd);
          if (to > from) renderNote(track, note, from, to, startSample, trackL, trackR, sr, this.tuning);
        }
      }
      }

      // 2.5 channel input stage: input gain (de-zippered), polarity and HPF
      const inCoeff = 1 - Math.exp(-1 / (0.005 * sr));
      if (track.smoothInGain == null) track.smoothInGain = track.inputGain;
      const polarity = track.phaseInvert ? -1 : 1;
      if (track.hpfHz > 0) {
        if (track.hpfApplied !== track.hpfHz) {
          track.hpfL.setHighpass(track.hpfHz, 0.7071, sr);
          track.hpfR.setHighpass(track.hpfHz, 0.7071, sr);
          track.hpfApplied = track.hpfHz;
        }
        for (let i = 0; i < frames; i++) {
          track.smoothInGain += (track.inputGain - track.smoothInGain) * inCoeff;
          const g = track.smoothInGain * polarity;
          trackL[i] = track.hpfL.process(trackL[i] * g);
          trackR[i] = track.hpfR.process(trackR[i] * g);
        }
      } else {
        for (let i = 0; i < frames; i++) {
          track.smoothInGain += (track.inputGain - track.smoothInGain) * inCoeff;
          const g = track.smoothInGain * polarity;
          trackL[i] *= g;
          trackR[i] *= g;
          track.hpfL.z1 = track.hpfL.z2 = 0;
          track.hpfR.z1 = track.hpfR.z2 = 0;
        }
        track.hpfApplied = -1;
      }

      // 3. inserts
      for (const insert of track.inserts) {
        if (insert.bypassed) continue;
        if (insert.lanes.length) {
          const tick = startSample * ticksPerSample;
          for (const [name, points] of insert.lanes) {
            insert.slot.params[name] = automationValueAt(points, tick);
          }
        }
        const state = insert.state;
        const scPeak = insert.sidechainIndex >= 0 ? this.lastTrackPeaks[insert.sidechainIndex] : -1;
        if (state.type === 'eq') {
          configureEq(state, insert.slot.params || {}, sr);
          for (let i = 0; i < frames; i++) {
            const l = state.high[0].process(state.mid[0].process(state.low[0].process(trackL[i])));
            const r = state.high[1].process(state.mid[1].process(state.low[1].process(trackR[i])));
            trackL[i] = l;
            trackR[i] = r;
          }
        } else if (state.type === 'comp') {
          const params = insert.slot.params || {};
          const threshold = params.thresholdDb ?? -18;
          const ratio = Math.max(1, params.ratio ?? 4);
          const makeup = dbToGain(params.makeupDb ?? 0);
          const attackMs = Math.max(0.1, Math.min(200, params.attackMs ?? 10));
          state.attackCoeff = 1 - Math.exp(-1 / ((attackMs / 1000) * sr));
          const slope = 1 / ratio - 1;
          const knee = 6;
          for (let i = 0; i < frames; i++) {
            const peak = scPeak >= 0 ? scPeak : Math.max(Math.abs(trackL[i]), Math.abs(trackR[i]));
            const db = peak > 1e-7 ? 20 * Math.log10(peak) : -140;
            const over = db - threshold;
            let targetDb;
            if (over <= -knee / 2) targetDb = 0;
            else if (over >= knee / 2) targetDb = over * slope;
            else targetDb = (slope * (over + knee / 2) * (over + knee / 2)) / (2 * knee);
            const coeff = targetDb < state.env ? state.attackCoeff : state.releaseCoeff;
            state.env += (targetDb - state.env) * coeff;
            const gain = dbToGain(state.env) * makeup;
            trackL[i] *= gain;
            trackR[i] *= gain;
          }
        } else if (state.type === 'gate') {
          const params = insert.slot.params || {};
          const threshold = params.thresholdDb ?? -40;
          const releaseMs = Math.max(5, Math.min(2000, params.releaseMs ?? 150));
          const holdMs = Math.max(0, Math.min(1000, params.holdMs ?? 0));
          const holdSamples = Math.round((holdMs / 1000) * sr);
          state.releaseCoeff = 1 - Math.exp(-1 / ((releaseMs / 1000) * sr));
          for (let i = 0; i < frames; i++) {
            const peak = scPeak >= 0 ? scPeak : Math.max(Math.abs(trackL[i]), Math.abs(trackR[i]));
            const db = peak > 1e-7 ? 20 * Math.log10(peak) : -140;
            let target;
            if (db >= threshold) { state.holdLeft = holdSamples; target = 1; }
            else if (state.holdLeft > 0) { state.holdLeft -= 1; target = 1; }
            else target = 0;
            const coeff = target > state.env ? state.attackCoeff : state.releaseCoeff;
            state.env += (target - state.env) * coeff;
            trackL[i] *= state.env;
            trackR[i] *= state.env;
          }
        } else if (state.type === 'tilt') {
          const params = insert.slot.params || {};
          const tiltDb = params.tiltDb ?? 0;
          if (!state.applied || state.applied !== tiltDb) {
            for (let c = 0; c < 2; c++) {
              state.low[c].setLowShelf(1000, tiltDb, sr);
              state.high[c].setHighShelf(1000, -tiltDb, sr);
            }
            state.applied = tiltDb;
          }
          for (let i = 0; i < frames; i++) {
            trackL[i] = state.high[0].process(state.low[0].process(trackL[i]));
            trackR[i] = state.high[1].process(state.low[1].process(trackR[i]));
          }
        } else if (state.type === 'delay') {
          const params = insert.slot.params || {};
          const timeMs = Math.max(1, Math.min(2000, params.timeMs ?? 250));
          const feedback = Math.max(0, Math.min(0.95, params.feedback ?? 0.35));
          const mix = Math.max(0, Math.min(1, params.mix ?? 0.25));
          const tone = Math.max(0, Math.min(1, params.tone ?? 1));
          const cutoff = 800 * Math.pow(2, tone * 4.3);
          const lpA = Math.exp((-2 * Math.PI * cutoff) / sr);
          const delaySamples = Math.max(1, Math.round((timeMs / 1000) * sr));
          const size = state.bufL.length;
          for (let i = 0; i < frames; i++) {
            const readPos = (state.pos - delaySamples + size) % size;
            const wetL = state.bufL[readPos];
            const wetR = state.bufR[readPos];
            const dryL = trackL[i];
            const dryR = trackR[i];
            state.lpL = wetL * (1 - lpA) + state.lpL * lpA;
            state.lpR = wetR * (1 - lpA) + state.lpR * lpA;
            state.bufL[state.pos] = dryL + state.lpL * feedback;
            state.bufR[state.pos] = dryR + state.lpR * feedback;
            state.pos = (state.pos + 1) % size;
            trackL[i] = dryL * (1 - mix) + wetL * mix;
            trackR[i] = dryR * (1 - mix) + wetR * mix;
          }
        } else if (state.type === 'chorus' || state.type === 'flanger') {
          const params = insert.slot.params || {};
          const isFlanger = state.type === 'flanger';
          const rate = Math.max(0.02, Math.min(10, params.rateHz ?? (isFlanger ? 0.25 : 0.8)));
          const depthMs = Math.max(0, Math.min(12, params.depthMs ?? 3));
          const feedback = isFlanger ? Math.max(0, Math.min(0.9, params.feedback ?? 0.5)) : 0;
          const mix = isFlanger ? 0.5 : Math.max(0, Math.min(1, params.mix ?? 0.35));
          const baseMs = isFlanger ? 1.2 : 14;
          const size = Math.ceil(((baseMs + depthMs + 2) / 1000) * sr) + 4;
          if (!state.bufL || state.bufL.length !== size) {
            state.bufL = new Float32Array(size);
            state.bufR = new Float32Array(size);
            state.pos = 0;
            state.phase = 0;
          }
          const lfoInc = (2 * Math.PI * rate) / sr;
          for (let i = 0; i < frames; i++) {
            state.phase += lfoInc;
            if (state.phase > Math.PI * 2) state.phase -= Math.PI * 2;
            const msL = baseMs + depthMs * (0.5 + 0.5 * Math.sin(state.phase));
            const msR = baseMs + depthMs * (0.5 + 0.5 * Math.sin(state.phase + Math.PI / 2));
            const readL = (state.pos - Math.round((msL / 1000) * sr) + size) % size;
            const readR = (state.pos - Math.round((msR / 1000) * sr) + size) % size;
            const wetL = state.bufL[readL];
            const wetR = state.bufR[readR];
            const dryL = trackL[i];
            const dryR = trackR[i];
            state.bufL[state.pos] = dryL + wetL * feedback;
            state.bufR[state.pos] = dryR + wetR * feedback;
            state.pos = (state.pos + 1) % size;
            trackL[i] = dryL * (1 - mix) + wetL * mix;
            trackR[i] = dryR * (1 - mix) + wetR * mix;
          }
        } else if (state.type === 'distortion') {
          const params = insert.slot.params || {};
          const driveDb = Math.max(0, Math.min(36, params.driveDb ?? 12));
          const tone = Math.max(0, Math.min(1, params.tone ?? 0.7));
          const mix = Math.max(0, Math.min(1, params.mix ?? 1));
          const gain = Math.pow(10, driveDb / 20);
          const cutoff = 800 * Math.pow(2, tone * 4.3);
          const a = Math.exp((-2 * Math.PI * cutoff) / sr);
          for (let i = 0; i < frames; i++) {
            const dryL = trackL[i];
            const dryR = trackR[i];
            state.lpL = Math.tanh(dryL * gain) * (1 - a) + state.lpL * a;
            state.lpR = Math.tanh(dryR * gain) * (1 - a) + state.lpR * a;
            trackL[i] = dryL * (1 - mix) + state.lpL * mix;
            trackR[i] = dryR * (1 - mix) + state.lpR * mix;
          }
        } else if (state.type === 'bitcrusher') {
          const params = insert.slot.params || {};
          const bits = Math.max(1, Math.min(16, Math.round(params.bits ?? 8)));
          const downsample = Math.max(1, Math.min(64, Math.round(params.downsample ?? 1)));
          const mix = Math.max(0, Math.min(1, params.mix ?? 1));
          const steps = Math.pow(2, bits - 1);
          for (let i = 0; i < frames; i++) {
            if (state.count % downsample === 0) {
              state.holdL = Math.round(trackL[i] * steps) / steps;
              state.holdR = Math.round(trackR[i] * steps) / steps;
            }
            state.count += 1;
            trackL[i] = trackL[i] * (1 - mix) + state.holdL * mix;
            trackR[i] = trackR[i] * (1 - mix) + state.holdR * mix;
          }
        } else if (state.type === 'phaser') {
          const params = insert.slot.params || {};
          const rate = Math.max(0.02, Math.min(10, params.rateHz ?? 0.5));
          const depth = Math.max(0, Math.min(1, params.depth ?? 0.7));
          const mix = Math.max(0, Math.min(1, params.mix ?? 0.5));
          const feedback = 0.25;
          const lfoInc = (2 * Math.PI * rate) / sr;
          for (let i = 0; i < frames; i++) {
            state.phase += lfoInc;
            if (state.phase > Math.PI * 2) state.phase -= Math.PI * 2;
            const sweep = 0.5 + 0.5 * depth * Math.sin(state.phase);
            const freq = 200 * Math.pow(18, sweep);
            const t = Math.tan((Math.PI * freq) / sr);
            const a = (t - 1) / (t + 1);
            const dryL = trackL[i];
            const dryR = trackR[i];
            let xl = dryL + state.fbL * feedback;
            for (let s = 0; s < 4; s++) {
              const y = a * xl + state.px1[s] - a * state.py1[s];
              state.px1[s] = xl;
              state.py1[s] = y;
              xl = y;
            }
            state.fbL = xl;
            let xr = dryR + state.fbR * feedback;
            for (let s = 0; s < 4; s++) {
              const k = 4 + s;
              const y = a * xr + state.px1[k] - a * state.py1[k];
              state.px1[k] = xr;
              state.py1[k] = y;
              xr = y;
            }
            state.fbR = xr;
            trackL[i] = dryL * (1 - mix) + xl * mix;
            trackR[i] = dryR * (1 - mix) + xr * mix;
          }
        } else if (state.type === 'deesser') {
          const params = insert.slot.params || {};
          const freq = Math.max(1500, Math.min(12000, params.freqHz ?? 6000));
          const threshold = params.thresholdDb ?? -18;
          const rangeDb = Math.max(0, Math.min(24, params.rangeDb ?? 10));
          if (state.hpApplied !== freq) {
            state.hp[0].setHighpass(freq, 0.7071, sr);
            state.hp[1].setHighpass(freq, 0.7071, sr);
            state.hpApplied = freq;
          }
          for (let i = 0; i < frames; i++) {
            const dryL = trackL[i];
            const dryR = trackR[i];
            const hiL = state.hp[0].process(dryL);
            const hiR = state.hp[1].process(dryR);
            const peak = scPeak >= 0 ? scPeak : Math.max(Math.abs(hiL), Math.abs(hiR));
            const db = peak > 1e-7 ? 20 * Math.log10(peak) : -140;
            const over = db - threshold;
            const targetDb = over > 0 ? -Math.min(rangeDb, over) : 0;
            const coeff = targetDb < state.envDb ? state.attackCoeff : state.releaseCoeff;
            state.envDb += (targetDb - state.envDb) * coeff;
            const gain = dbToGain(state.envDb);
            trackL[i] = dryL * gain;
            trackR[i] = dryR * gain;
          }
        } else if (state.type === 'transient') {
          const params = insert.slot.params || {};
          const attackDb = Math.max(-12, Math.min(12, params.attackDb ?? 6));
          const sustainDb = Math.max(-12, Math.min(12, params.sustainDb ?? 0));
          const attackGain = dbToGain(attackDb);
          const sustainGain = dbToGain(sustainDb);
          for (let i = 0; i < frames; i++) {
            const peak = scPeak >= 0 ? scPeak : Math.max(Math.abs(trackL[i]), Math.abs(trackR[i]));
            const fc = peak > state.fast ? state.fastAttack : state.fastRelease;
            state.fast += (peak - state.fast) * fc;
            const sc = peak > state.slow ? state.slowAttack : state.slowRelease;
            state.slow += (peak - state.slow) * sc;
            const denom = Math.max(state.slow, 1e-6);
            const attackAmt = Math.max(0, Math.min(1, ((state.fast - state.slow) / denom) * 2));
            const sustainAmt = Math.max(0, Math.min(1, ((state.slow - state.fast) / denom) * 2));
            const g = Math.max(0.05, Math.min(4, 1 + (attackGain - 1) * attackAmt + (sustainGain - 1) * sustainAmt));
            trackL[i] *= g;
            trackR[i] *= g;
          }
        } else if (state.type === 'expander') {
          const params = insert.slot.params || {};
          const threshold = params.thresholdDb ?? -40;
          const ratio = Math.max(1, Math.min(10, params.ratio ?? 2));
          const releaseMs = Math.max(20, Math.min(1000, params.releaseMs ?? 120));
          state.releaseCoeff = 1 - Math.exp(-1 / ((releaseMs / 1000) * sr));
          for (let i = 0; i < frames; i++) {
            const peak = scPeak >= 0 ? scPeak : Math.max(Math.abs(trackL[i]), Math.abs(trackR[i]));
            const db = peak > 1e-7 ? 20 * Math.log10(peak) : -140;
            const under = threshold - db;
            const targetDb = under > 0 ? -under * (ratio - 1) : 0;
            const coeff = targetDb > state.envDb ? state.attackCoeff : state.releaseCoeff;
            state.envDb += (targetDb - state.envDb) * coeff;
            const gain = dbToGain(state.envDb);
            trackL[i] *= gain;
            trackR[i] *= gain;
          }
        } else if (state.type === 'multiband') {
          const params = insert.slot.params || {};
          const threshold = params.thresholdDb ?? -18;
          const ratio = Math.max(1, Math.min(10, params.ratio ?? 3));
          const makeup = dbToGain(params.makeupDb ?? 0);
          const slope = 1 / ratio - 1;
          if (!state.found) {
            for (let c = 0; c < 2; c++) {
              state.lp[c].setLowpass(250, 0.7071, sr);
              state.hp[c].setHighpass(4000, 0.7071, sr);
            }
            state.found = true;
          }
          const env = state.env;
          for (let i = 0; i < frames; i++) {
            const l = trackL[i];
            const r = trackR[i];
            const lowL = state.lp[0].process(l);
            const lowR = state.lp[1].process(r);
            const highL = state.hp[0].process(l);
            const highR = state.hp[1].process(r);
            let outL = 0;
            let outR = 0;
            for (let b = 0; b < 3; b++) {
              const bL = b === 0 ? lowL : b === 1 ? l - lowL - highL : highL;
              const bR = b === 0 ? lowR : b === 1 ? r - lowR - highR : highR;
              const pk = scPeak >= 0 ? scPeak : Math.max(Math.abs(bL), Math.abs(bR));
              const db = pk > 1e-7 ? 20 * Math.log10(pk) : -140;
              const over = db - threshold;
              const target = over > 0 ? over * slope : 0;
              const coeff = target < env[b] ? state.attackCoeff : state.releaseCoeff;
              env[b] += (target - env[b]) * coeff;
              const g = dbToGain(env[b]) * makeup;
              outL += bL * g;
              outR += bR * g;
            }
            trackL[i] = outL;
            trackR[i] = outR;
          }
        } else if (state.type === 'stereodelay') {
          const params = insert.slot.params || {};
          const timeL = Math.max(1, Math.min(2000, params.timeLeftMs ?? 375));
          const timeR = Math.max(1, Math.min(2000, params.timeRightMs ?? 500));
          const feedback = Math.max(0, Math.min(0.9, params.feedback ?? 0.4));
          const mix = Math.max(0, Math.min(1, params.mix ?? 0.35));
          const dL = Math.max(1, Math.round((timeL / 1000) * sr));
          const dR = Math.max(1, Math.round((timeR / 1000) * sr));
          const size = state.bufL.length;
          for (let i = 0; i < frames; i++) {
            const readL = (state.pos - dL + size) % size;
            const readR = (state.pos - dR + size) % size;
            const wetL = state.bufL[readL];
            const wetR = state.bufR[readR];
            const dryL = trackL[i];
            const dryR = trackR[i];
            state.bufL[state.pos] = 0.5 * (dryL + dryR) + wetR * feedback;
            state.bufR[state.pos] = wetL * feedback;
            state.pos = (state.pos + 1) % size;
            trackL[i] = dryL * (1 - mix) + wetL * mix;
            trackR[i] = dryR * (1 - mix) + wetR * mix;
          }
        } else if (state.type === 'plate') {
          const params = insert.slot.params || {};
          const size = Math.max(0, Math.min(1, params.size ?? 0.5));
          const damp = Math.max(0, Math.min(1, params.damp ?? 0.4));
          const mix = Math.max(0, Math.min(1, params.mix ?? 0.25));
          if (state.appliedSize !== size) {
            const scale = 0.5 + size;
            for (let k = 0; k < 4; k++) {
              const lenL = Math.round((state.bases[k] * scale * sr) / 48000);
              const lenR = Math.round(lenL * 1.03);
              state.lenL[k] = Math.max(8, Math.min(state.bufL[k].length, lenL));
              state.lenR[k] = Math.max(8, Math.min(state.bufR[k].length, lenR));
            }
            state.appliedSize = size;
          }
          const fb = 0.86 + 0.06 * size;
          const dampCoeff = damp * 0.92;
          const lpL = state.lpL;
          const lpR = state.lpR;
          const hL = state.hL;
          const hR = state.hR;
          const aL = state.aL;
          const aR = state.aR;
          for (let i = 0; i < frames; i++) {
            const dryL = trackL[i];
            const dryR = trackR[i];
            for (let k = 0; k < 4; k++) {
              const pL = state.posL[k];
              const pR = state.posR[k];
              lpL[k] = state.bufL[k][pL] * (1 - dampCoeff) + lpL[k] * dampCoeff;
              lpR[k] = state.bufR[k][pR] * (1 - dampCoeff) + lpR[k] * dampCoeff;
              aL[k] = lpL[k];
              aR[k] = lpR[k];
            }
            hL[0] = 0.5 * (aL[0] + aL[1] + aL[2] + aL[3]);
            hL[1] = 0.5 * (aL[0] - aL[1] + aL[2] - aL[3]);
            hL[2] = 0.5 * (aL[0] + aL[1] - aL[2] - aL[3]);
            hL[3] = 0.5 * (aL[0] - aL[1] - aL[2] + aL[3]);
            hR[0] = 0.5 * (aR[0] + aR[1] + aR[2] + aR[3]);
            hR[1] = 0.5 * (aR[0] - aR[1] + aR[2] - aR[3]);
            hR[2] = 0.5 * (aR[0] + aR[1] - aR[2] - aR[3]);
            hR[3] = 0.5 * (aR[0] - aR[1] - aR[2] + aR[3]);
            for (let k = 0; k < 4; k++) {
              const pL = state.posL[k];
              const pR = state.posR[k];
              state.bufL[k][pL] = dryL * 0.35 + hL[k] * fb;
              state.bufR[k][pR] = dryR * 0.35 + hR[k] * fb;
              state.posL[k] = (pL + 1) % state.lenL[k];
              state.posR[k] = (pR + 1) % state.lenR[k];
            }
            const wetL = 0.25 * (aL[0] + aL[1] + aL[2] + aL[3]);
            const wetR = 0.25 * (aR[0] + aR[1] + aR[2] + aR[3]);
            trackL[i] = dryL * (1 - mix) + wetL * mix;
            trackR[i] = dryR * (1 - mix) + wetR * mix;
          }
        } else if (state.type === 'pitchshifter') {
          const params = insert.slot.params || {};
          const semitones = Math.max(-12, Math.min(12, params.semitones ?? 0));
          const mix = Math.max(0, Math.min(1, params.mix ?? 1));
          if (Math.abs(semitones) >= 0.001) {
            const rate = Math.pow(2, semitones / 12);
            const W = state.w;
            const size = state.size;
            const step = (1 - rate) / W;
            const bufL = state.bufL;
            const bufR = state.bufR;
            let pos = state.pos;
            let phase = state.phase;
            for (let i = 0; i < frames; i++) {
              const dryL = trackL[i];
              const dryR = trackR[i];
              bufL[pos] = dryL;
              bufR[pos] = dryR;
              const d1 = 1 + phase * (W - 1);
              let ph2 = phase + 0.5;
              if (ph2 >= 1) ph2 -= 1;
              const d2 = 1 + ph2 * (W - 1);
              const g1 = Math.sin(Math.PI * phase);
              const g2 = Math.sin(Math.PI * ph2);
              let i0 = Math.floor(pos - d1);
              let frac = pos - d1 - i0;
              let a0 = ((i0 % size) + size) % size;
              let a1 = (a0 + 1) % size;
              const wet1L = bufL[a0] * (1 - frac) + bufL[a1] * frac;
              const wet1R = bufR[a0] * (1 - frac) + bufR[a1] * frac;
              i0 = Math.floor(pos - d2);
              frac = pos - d2 - i0;
              a0 = ((i0 % size) + size) % size;
              a1 = (a0 + 1) % size;
              const wet2L = bufL[a0] * (1 - frac) + bufL[a1] * frac;
              const wet2R = bufR[a0] * (1 - frac) + bufR[a1] * frac;
              const wetL = g1 * wet1L + g2 * wet2L;
              const wetR = g1 * wet1R + g2 * wet2R;
              trackL[i] = dryL * (1 - mix) + wetL * mix;
              trackR[i] = dryR * (1 - mix) + wetR * mix;
              pos = (pos + 1) % size;
              phase += step;
              if (phase < 0) phase += 1;
              else if (phase >= 1) phase -= 1;
            }
            state.pos = pos;
            state.phase = phase;
          }
        } else if (state.type === 'dyneq') {
          const params = insert.slot.params || {};
          const freq = Math.max(80, Math.min(12000, params.freqHz ?? 2500));
          const threshold = params.thresholdDb ?? -20;
          const rangeDb = Math.max(0, Math.min(18, params.rangeDb ?? 8));
          const q = Math.max(0.3, Math.min(6, params.q ?? 1.4));
          const key = `${freq}:${q}`;
          if (state.bpApplied !== key) {
            state.bp[0].setBandpass(freq, q, sr);
            state.bp[1].setBandpass(freq, q, sr);
            state.bpApplied = key;
          }
          for (let i = 0; i < frames; i++) {
            const dryL = trackL[i];
            const dryR = trackR[i];
            const bl = state.bp[0].process(dryL);
            const br = state.bp[1].process(dryR);
            const pk = scPeak >= 0 ? scPeak : Math.max(Math.abs(bl), Math.abs(br));
            const db = pk > 1e-7 ? 20 * Math.log10(pk) : -140;
            const over = db - threshold;
            const targetDb = over > 0 ? -Math.min(rangeDb, over) : 0;
            const coeff = targetDb < state.envDb ? state.attackCoeff : state.releaseCoeff;
            state.envDb += (targetDb - state.envDb) * coeff;
            const g = dbToGain(state.envDb);
            trackL[i] = dryL + bl * (g - 1);
            trackR[i] = dryR + br * (g - 1);
          }
        } else if (state.type === 'lineareq') {
          const params = insert.slot.params || {};
          const lowDb = params.lowDb ?? 0;
          const midDb = params.midDb ?? 0;
          const highDb = params.highDb ?? 0;
          const key = `${lowDb}:${midDb}:${highDb}`;
          if (state.applied !== key) {
            state.kernel = designLinearPhaseKernel(lowDb, midDb, highDb, sr, state.taps);
            state.applied = key;
          }
          const k = state.kernel;
          const taps = state.taps;
          const histL = state.histL;
          const histR = state.histR;
          let pos = state.pos;
          for (let i = 0; i < frames; i++) {
            histL[pos] = trackL[i];
            histR[pos] = trackR[i];
            let accL = 0;
            let accR = 0;
            let idx = pos;
            for (let t = 0; t < taps; t++) {
              accL += histL[idx] * k[t];
              accR += histR[idx] * k[t];
              idx -= 1;
              if (idx < 0) idx = taps - 1;
            }
            trackL[i] = accL;
            trackR[i] = accR;
            pos += 1;
            if (pos >= taps) pos = 0;
          }
          state.pos = pos;
        } else if (state.type === 'spring') {
          const params = insert.slot.params || {};
          const decay = Math.max(0, Math.min(1, params.decay ?? 0.5));
          const tone = Math.max(0, Math.min(1, params.tone ?? 0.5));
          const mix = Math.max(0, Math.min(1, params.mix ?? 0.25));
          const fb = 0.4 + 0.52 * decay;
          const damp = 0.75 - 0.7 * tone;
          const apG = 0.6;
          const size = state.bufSize;
          let pos = state.pos;
          for (let i = 0; i < frames; i++) {
            const dryL = trackL[i];
            const dryR = trackR[i];
            let inL = dryL;
            let inR = dryR;
            for (let k = 0; k < 4; k++) {
              const len = state.apLen[k];
              const apL = state.apBufL[k];
              const apR = state.apBufR[k];
              let pL = state.apPosL[k];
              const readL = apL[(pL + 1) % len];
              const outL = -apG * inL + readL;
              apL[pL] = inL + apG * outL;
              state.apPosL[k] = (pL + 1) % len;
              inL = outL;
              let pR = state.apPosR[k];
              const readR = apR[(pR + 1) % len];
              const outR = -apG * inR + readR;
              apR[pR] = inR + apG * outR;
              state.apPosR[k] = (pR + 1) % len;
              inR = outR;
            }
            const rawL = state.bufL[pos];
            const rawR = state.bufR[pos];
            state.lpL = rawL * (1 - damp) + state.lpL * damp;
            state.lpR = rawR * (1 - damp) + state.lpR * damp;
            state.bufL[pos] = inL + state.lpL * fb;
            state.bufR[pos] = inR + state.lpR * fb;
            pos += 1;
            if (pos >= size) pos = 0;
            trackL[i] = dryL * (1 - mix) + state.lpL * mix;
            trackR[i] = dryR * (1 - mix) + state.lpR * mix;
          }
          state.pos = pos;
        } else if (state.type === 'compo') {
          // Analog opto compressor: program-dependent release + tube saturation
          const params = insert.slot.params || {};
          const threshold = params.thresholdDb ?? -18;
          const ratio = Math.max(1, Math.min(20, params.ratio ?? 4));
          const makeup = dbToGain(params.makeupDb ?? 0);
          const attackMs = Math.max(0.1, Math.min(200, params.attackMs ?? 10));
          state.attackCoeff = 1 - Math.exp(-1 / ((attackMs / 1000) * sr));
          const slope = 1 / ratio - 1;
          const knee = 6;
          const keyPeak = scPeak;
          for (let i = 0; i < frames; i++) {
            const peak = keyPeak >= 0 ? keyPeak : Math.max(Math.abs(trackL[i]), Math.abs(trackR[i]));
            const db = peak > 1e-7 ? 20 * Math.log10(peak) : -140;
            const over = db - threshold;
            let targetDb;
            if (over <= -knee / 2) targetDb = 0;
            else if (over >= knee / 2) targetDb = over * slope;
            else targetDb = (slope * (over + knee / 2) * (over + knee / 2)) / (2 * knee);
            if (targetDb < state.env) {
              state.env += (targetDb - state.env) * state.attackCoeff;
            } else {
              const releaseMs = 120 + 380 * Math.min(1, -state.env / 12);
              state.releaseCoeff = 1 - Math.exp(-1 / ((releaseMs / 1000) * sr));
              state.env += (targetDb - state.env) * state.releaseCoeff;
            }
            const g = dbToGain(state.env) * makeup;
            trackL[i] = Math.tanh(1.1 * trackL[i] * g) / 1.1;
            trackR[i] = Math.tanh(1.1 * trackR[i] * g) / 1.1;
          }
        } else if (state.type === 'compf') {
          // Analog FET compressor: very fast attack, hard knee, aggressive saturation
          const params = insert.slot.params || {};
          const threshold = params.thresholdDb ?? -18;
          const ratio = Math.max(1, Math.min(20, params.ratio ?? 4));
          const makeup = dbToGain(params.makeupDb ?? 0);
          const attackMs = Math.max(0.05, Math.min(50, params.attackMs ?? 1));
          state.attackCoeff = 1 - Math.exp(-1 / ((attackMs / 1000) * sr));
          state.releaseCoeff = 1 - Math.exp(-1 / (0.08 * sr));
          const slope = 1 / ratio - 1;
          const knee = 3;
          const keyPeak = scPeak;
          for (let i = 0; i < frames; i++) {
            const peak = keyPeak >= 0 ? keyPeak : Math.max(Math.abs(trackL[i]), Math.abs(trackR[i]));
            const db = peak > 1e-7 ? 20 * Math.log10(peak) : -140;
            const over = db - threshold;
            let targetDb;
            if (over <= -knee / 2) targetDb = 0;
            else if (over >= knee / 2) targetDb = over * slope;
            else targetDb = (slope * (over + knee / 2) * (over + knee / 2)) / (2 * knee);
            const coeff = targetDb < state.env ? state.attackCoeff : state.releaseCoeff;
            state.env += (targetDb - state.env) * coeff;
            const g = dbToGain(state.env) * makeup;
            trackL[i] = Math.tanh(1.6 * trackL[i] * g) / 1.6;
            trackR[i] = Math.tanh(1.6 * trackR[i] * g) / 1.6;
          }
        } else if (state.type === 'eqa') {
          // Analog vintage tube EQ: same curves as the digital EQ + drive saturation
          const params = insert.slot.params || {};
          const lowDb = params.lowDb ?? 0;
          const midDb = params.midDb ?? 0;
          const highDb = params.highDb ?? 0;
          const drive = Math.max(0, Math.min(1, params.drive ?? 0));
          for (let c = 0; c < 2; c++) {
            state.low[c].setLowShelf(180, lowDb, sr);
            state.mid[c].setPeaking(1000, midDb, 0.9, sr);
            state.high[c].setHighShelf(6500, highDb, sr);
          }
          const k = 1 + 2 * drive;
          const saturate = drive > 0.0001;
          for (let i = 0; i < frames; i++) {
            let l = state.high[0].process(state.mid[0].process(state.low[0].process(trackL[i])));
            let r = state.high[1].process(state.mid[1].process(state.low[1].process(trackR[i])));
            if (saturate) {
              l = Math.tanh(k * l) / k;
              r = Math.tanh(k * r) / k;
            }
            trackL[i] = l;
            trackR[i] = r;
          }
        } else if (state.type === 'tapedelay') {
          // Analog tape delay: wow & flutter, tape saturation and HF loss in the loop
          const params = insert.slot.params || {};
          const timeMs = Math.max(1, Math.min(2000, params.timeMs ?? 300));
          const feedback = Math.max(0, Math.min(0.95, params.feedback ?? 0.4));
          const mix = Math.max(0, Math.min(1, params.mix ?? 0.25));
          const wow = Math.max(0, Math.min(1, params.wow ?? 0.3));
          const base = (timeMs / 1000) * sr;
          const lpA = Math.exp((-2 * Math.PI * 4500) / sr);
          const size = state.bufL.length;
          const lfoInc = (2 * Math.PI * 0.5) / sr;
          const flInc = (2 * Math.PI * 6.3) / sr;
          for (let i = 0; i < frames; i++) {
            state.phase += lfoInc;
            if (state.phase > Math.PI * 2) state.phase -= Math.PI * 2;
            state.flutter += flInc;
            if (state.flutter > Math.PI * 2) state.flutter -= Math.PI * 2;
            const wob = wow * (0.004 * Math.sin(state.phase) + 0.0015 * Math.sin(state.flutter));
            const d = Math.max(1, base * (1 + wob));
            const readF = state.pos - d + size;
            const baseFloor = Math.floor(readF);
            const frac = readF - baseFloor;
            const i0 = ((baseFloor % size) + size) % size;
            const i1 = (i0 + 1) % size;
            const wetL = state.bufL[i0] * (1 - frac) + state.bufL[i1] * frac;
            const wetR = state.bufR[i0] * (1 - frac) + state.bufR[i1] * frac;
            const dryL = trackL[i];
            const dryR = trackR[i];
            state.lpL = wetL * (1 - lpA) + state.lpL * lpA;
            state.lpR = wetR * (1 - lpA) + state.lpR * lpA;
            state.bufL[state.pos] = dryL + (Math.tanh(1.3 * state.lpL) / 1.3) * feedback;
            state.bufR[state.pos] = dryR + (Math.tanh(1.3 * state.lpR) / 1.3) * feedback;
            state.pos = (state.pos + 1) % size;
            trackL[i] = dryL * (1 - mix) + wetL * mix;
            trackR[i] = dryR * (1 - mix) + wetR * mix;
          }
        } else if (state.type === 'bbdchorus') {
          // Analog BBD chorus ensemble: three modulated taps, band-limited, saturated
          const params = insert.slot.params || {};
          const rate = Math.max(0.05, Math.min(6, params.rateHz ?? 0.8));
          const depthMs = Math.max(0, Math.min(8, params.depthMs ?? 3));
          const mix = Math.max(0, Math.min(1, params.mix ?? 0.45));
          const size = state.size;
          const lfoInc = (2 * Math.PI * rate) / sr;
          const taps = [[8, 0], [11.5, (2 * Math.PI) / 3], [15, (4 * Math.PI) / 3]];
          for (let i = 0; i < frames; i++) {
            state.phase += lfoInc;
            if (state.phase > Math.PI * 2) state.phase -= Math.PI * 2;
            const dryL = trackL[i];
            const dryR = trackR[i];
            state.bufL[state.pos] = dryL;
            state.bufR[state.pos] = dryR;
            let wetL = 0;
            let wetR = 0;
            for (let t = 0; t < 3; t++) {
              const ph = state.phase + taps[t][1];
              const msL = taps[t][0] + depthMs * (0.5 + 0.5 * Math.sin(ph));
              const msR = taps[t][0] + depthMs * (0.5 + 0.5 * Math.sin(ph + Math.PI));
              const rL = (state.pos - Math.round((msL / 1000) * sr) + size) % size;
              const rR = (state.pos - Math.round((msR / 1000) * sr) + size) % size;
              wetL += state.bufL[rL];
              wetR += state.bufR[rR];
            }
            wetL = Math.tanh(1.2 * state.lp[0].process(state.hp[0].process(wetL / 3))) / 1.2;
            wetR = Math.tanh(1.2 * state.lp[1].process(state.hp[1].process(wetR / 3))) / 1.2;
            trackL[i] = dryL * (1 - mix) + wetL * mix;
            trackR[i] = dryR * (1 - mix) + wetR * mix;
            state.pos = (state.pos + 1) % size;
          }
        } else if (state.type === 'overdrive') {
          // Analog tube overdrive: asymmetric soft clipping + tone + level
          const params = insert.slot.params || {};
          const driveDb = Math.max(0, Math.min(36, params.driveDb ?? 18));
          const tone = Math.max(0, Math.min(1, params.tone ?? 0.6));
          const level = Math.max(0, Math.min(1, params.level ?? 0.7));
          const mix = Math.max(0, Math.min(1, params.mix ?? 1));
          const gain = Math.pow(10, driveDb / 20);
          const outGain = 0.2 + 1.3 * level;
          const cutoff = 800 * Math.pow(2, tone * 4.3);
          const a = Math.exp((-2 * Math.PI * cutoff) / sr);
          for (let i = 0; i < frames; i++) {
            const dryL = trackL[i];
            const dryR = trackR[i];
            const uL = dryL * gain;
            const uR = dryR * gain;
            const cL = uL >= 0 ? Math.tanh(uL) : Math.tanh(uL * 1.3) / 1.3;
            const cR = uR >= 0 ? Math.tanh(uR) : Math.tanh(uR * 1.3) / 1.3;
            state.lpL = cL * (1 - a) + state.lpL * a;
            state.lpR = cR * (1 - a) + state.lpR * a;
            trackL[i] = dryL * (1 - mix) + state.lpL * outGain * mix;
            trackR[i] = dryR * (1 - mix) + state.lpR * outGain * mix;
          }
        } else if (state.type === 'chroma') {
          // Digital algorithmic reverb: FDN with pre-delay
          const params = insert.slot.params || {};
          const size = Math.max(0, Math.min(1, params.size ?? 0.6));
          const damp = Math.max(0, Math.min(1, params.damp ?? 0.3));
          const mix = Math.max(0, Math.min(1, params.mix ?? 0.25));
          const preMs = Math.max(0, Math.min(200, params.predelayMs ?? 20));
          if (state.appliedSize !== size) {
            const scale = 0.55 + size * 0.9;
            for (let k = 0; k < 4; k++) {
              const lenL = Math.round((state.bases[k] * scale * sr) / 48000);
              const lenR = Math.round(lenL * 1.03);
              state.lenL[k] = Math.max(8, Math.min(state.bufL[k].length, lenL));
              state.lenR[k] = Math.max(8, Math.min(state.bufR[k].length, lenR));
            }
            state.appliedSize = size;
          }
          const preSamples = Math.max(1, Math.round((preMs / 1000) * sr));
          const fb = 0.84 + 0.1 * size;
          const dampCoeff = damp * 0.88;
          const lpL = state.lpL, lpR = state.lpR, hL = state.hL, hR = state.hR, aL = state.aL, aR = state.aR;
          for (let i = 0; i < frames; i++) {
            const dryL = trackL[i];
            const dryR = trackR[i];
            const readPre = (state.prePos - preSamples + state.preSize) % state.preSize;
            const preL = state.preL[readPre];
            const preR = state.preR[readPre];
            state.preL[state.prePos] = dryL;
            state.preR[state.prePos] = dryR;
            state.prePos = (state.prePos + 1) % state.preSize;
            for (let k = 0; k < 4; k++) {
              lpL[k] = state.bufL[k][state.posL[k]] * (1 - dampCoeff) + lpL[k] * dampCoeff;
              lpR[k] = state.bufR[k][state.posR[k]] * (1 - dampCoeff) + lpR[k] * dampCoeff;
              aL[k] = lpL[k];
              aR[k] = lpR[k];
            }
            hL[0] = 0.5 * (aL[0] + aL[1] + aL[2] + aL[3]);
            hL[1] = 0.5 * (aL[0] - aL[1] + aL[2] - aL[3]);
            hL[2] = 0.5 * (aL[0] + aL[1] - aL[2] - aL[3]);
            hL[3] = 0.5 * (aL[0] - aL[1] - aL[2] + aL[3]);
            hR[0] = 0.5 * (aR[0] + aR[1] + aR[2] + aR[3]);
            hR[1] = 0.5 * (aR[0] - aR[1] + aR[2] - aR[3]);
            hR[2] = 0.5 * (aR[0] + aR[1] - aR[2] - aR[3]);
            hR[3] = 0.5 * (aR[0] - aR[1] - aR[2] + aR[3]);
            for (let k = 0; k < 4; k++) {
              const pL = state.posL[k], pR = state.posR[k];
              state.bufL[k][pL] = preL * 0.35 + hL[k] * fb;
              state.bufR[k][pR] = preR * 0.35 + hR[k] * fb;
              state.posL[k] = (pL + 1) % state.lenL[k];
              state.posR[k] = (pR + 1) % state.lenR[k];
            }
            const wetL = 0.25 * (aL[0] + aL[1] + aL[2] + aL[3]);
            const wetR = 0.25 * (aR[0] + aR[1] + aR[2] + aR[3]);
            trackL[i] = dryL * (1 - mix) + wetL * mix;
            trackR[i] = dryR * (1 - mix) + wetR * mix;
          }
        }
        // Sidechain on every plugin: dynamics above use the key as their
        // detector; all other effects duck smoothly to the sidechain signal.
        if (scPeak >= 0 && !SIDECHAIN_DETECTOR_TYPES.has(state.type)) {
          const target = 1 / (1 + 2.5 * scPeak);
          const coeff = target < insert.scEnv ? 0.45 : 0.08;
          insert.scEnv += (target - insert.scEnv) * coeff;
          for (let i = 0; i < frames; i++) {
            trackL[i] *= insert.scEnv;
            trackR[i] *= insert.scEnv;
          }
        }
      }

      // 4. volume + pan, with automation interpolated across the block
      const volLane = track.automation.volume;
      const panLane = track.automation.pan;
      const tickStart = startSample * ticksPerSample;
      const tickEnd = (startSample + frames) * ticksPerSample;
      const volStart = volLane.mode !== 'off' && volLane.points.length ? automationValueAt(volLane.points, tickStart) : null;
      const volEnd = volLane.mode !== 'off' && volLane.points.length ? automationValueAt(volLane.points, tickEnd) : null;
      const panStart = panLane.mode !== 'off' && panLane.points.length ? automationValueAt(panLane.points, tickStart) : null;
      const panEnd = panLane.mode !== 'off' && panLane.points.length ? automationValueAt(panLane.points, tickEnd) : null;

      const gStart = dbToGain(volStart ?? track.volumeDb) * track.vcaGain;
      const gEnd = dbToGain(volEnd ?? track.volumeDb) * track.vcaGain;
      const [l0, r0] = panGains(panStart ?? track.pan);
      const [l1, r1] = panGains(panEnd ?? track.pan);
      const inv = 1 / frames;
      const send = track.send;
      if (send > 0 && track.sendPreFader) {
        for (let i = 0; i < frames; i++) {
          sendL[i] += trackL[i] * send;
          sendR[i] += trackR[i] * send;
        }
      }
      const smoothCoeff = 1 - Math.exp(-1 / (0.005 * sr)); // 5 ms de-zipper
      if (track.smoothGain == null) {
        track.smoothGain = gStart;
        track.smoothPanL = l0;
        track.smoothPanR = r0;
      }

      for (let i = 0; i < frames; i++) {
        const t = i * inv;
        const targetG = gStart + (gEnd - gStart) * t;
        const targetL = l0 + (l1 - l0) * t;
        const targetR = r0 + (r1 - r0) * t;
        track.smoothGain += (targetG - track.smoothGain) * smoothCoeff;
        track.smoothPanL += (targetL - track.smoothPanL) * smoothCoeff;
        track.smoothPanR += (targetR - track.smoothPanR) * smoothCoeff;
        trackL[i] *= track.smoothPanL * track.smoothGain;
        trackR[i] *= track.smoothPanR * track.smoothGain;
      }

      // 5. plugin delay compensation + track delay: every path lines up
      this.applyDelay(ti, trackL, frames, 0);
      this.applyDelay(ti, trackR, frames, 1);
      if (track.delaySamples > 0) this.applyTrackDelay(track, trackL, trackR, frames);

      const busBuf = track.busId ? this.busBuffers.get(track.busId) : null;
      const dstL = busBuf ? busBuf[0] : outL;
      const dstR = busBuf ? busBuf[1] : outR;
      let peak = 0;
      for (let i = 0; i < frames; i++) {
        const l = trackL[i];
        const r = trackR[i];
        dstL[i] += l;
        dstR[i] += r;
        if (send > 0 && !track.sendPreFader) {
          sendL[i] += l * send;
          sendR[i] += r * send;
        }
        const a = Math.abs(l);
        const b = Math.abs(r);
        if (a > peak) peak = a;
        if (b > peak) peak = b;
      }
      this.lastTrackPeaks[ti] = peak;
      if (peak > this.trackPeaks[ti]) this.trackPeaks[ti] = peak;
    }

    // 6. reverb return
    this.reverb.process(sendL, sendR, frames, outL, outR, this.reverbReturn);

    // 7. master (gain changes are de-zippered over ~5 ms)
    let peakL = 0;
    let peakR = 0;
    const masterCoeff = 1 - Math.exp(-1 / (0.005 * sr));
    if (this.smoothMaster == null) this.smoothMaster = this.masterVolume;
    for (let i = 0; i < frames; i++) {
      this.smoothMaster += (this.masterVolume - this.smoothMaster) * masterCoeff;
      const l = outL[i] * this.smoothMaster;
      const r = outR[i] * this.smoothMaster;
      outL[i] = l;
      outR[i] = r;
      const al = Math.abs(l);
      const ar = Math.abs(r);
      if (al > peakL) peakL = al;
      if (ar > peakR) peakR = ar;
    }
    if (peakL > this.masterPeakL) this.masterPeakL = peakL;
    if (peakR > this.masterPeakR) this.masterPeakR = peakR;
  }
}
