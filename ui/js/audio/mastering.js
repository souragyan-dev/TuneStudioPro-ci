// Mastering engine: offline mix analysis (LUFS, loudness range, true peak,
// stereo correlation, spectrum, loudness history), TPDF dithering, AIFF
// encoding, WAV metadata (LIST/INFO) and reference-track comparison helpers.

import { LufsMeter } from './lufs.js';
import { encodeWav } from './wav.js';

// ── small utilities ──────────────────────────────────────────────────────
function db(value) {
  return value > 1e-12 ? 20 * Math.log10(value) : -Infinity;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── FFT (radix 2) used by the spectrum and spectrogram ───────────────────
function fftMag(samples, frameSize) {
  const re = new Float64Array(frameSize);
  const im = new Float64Array(frameSize);
  for (let i = 0; i < frameSize; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / frameSize);
    re[i] = (samples[i] || 0) * w;
  }
  for (let i = 1, j = 0; i < frameSize; i++) {
    let bit = frameSize >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const tr = re[i]; re[i] = re[j]; re[j] = tr; }
  }
  for (let len = 2; len <= frameSize; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < frameSize; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
  const half = frameSize / 2;
  const mag = new Float32Array(half);
  for (let b = 0; b < half; b++) mag[b] = Math.hypot(re[b], im[b]) / half;
  return mag;
}

export const SPECTRUM_BANDS = 64;

/** Log-spaced band edges (20 Hz … 20 kHz) as FFT bin ranges. */
function bandEdges(sampleRate, frameSize) {
  const binHz = sampleRate / frameSize;
  const half = frameSize / 2;
  const edges = [];
  for (let b = 0; b <= SPECTRUM_BANDS; b++) {
    const hz = 20 * Math.pow(1000, b / SPECTRUM_BANDS);
    edges.push(Math.min(half - 1, Math.max(1, Math.round(hz / binHz))));
  }
  return edges;
}

function averageSpectrum(mono, sampleRate, frameSize = 2048, frames = 160) {
  const edges = bandEdges(sampleRate, frameSize);
  const bands = new Float32Array(SPECTRUM_BANDS);
  let count = 0;
  const usable = mono.length - frameSize;
  if (usable <= 0) return bands;
  const hop = Math.max(1, Math.floor(usable / frames));
  for (let start = 0; start < usable && count < frames; start += hop) {
    const mag = fftMag(mono.subarray(start, start + frameSize), frameSize);
    for (let b = 0; b < SPECTRUM_BANDS; b++) {
      let sum = 0;
      const from = edges[b], to = Math.max(edges[b] + 1, edges[b + 1]);
      for (let k = from; k < to; k++) sum += mag[k] * mag[k];
      bands[b] += Math.sqrt(sum / (to - from));
    }
    count += 1;
  }
  if (count) for (let b = 0; b < SPECTRUM_BANDS; b++) bands[b] /= count;
  return bands;
}

/** Computes the energy spectrum (dB per log band) and a waterfall spectrogram. */
export function spectrumOf(channels, sampleRate) {
  const frames = channels[0].length;
  const mono = new Float32Array(frames);
  const n = channels.length;
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < n; c++) sum += channels[c][i];
    mono[i] = sum / n;
  }
  const spectrum = averageSpectrum(mono, sampleRate);
  const columns = 96;
  const spectrogram = [];
  const frameSize = 2048;
  const hop = Math.max(frameSize, Math.floor((frames - frameSize) / columns));
  const edges = bandEdges(sampleRate, frameSize);
  for (let col = 0; col < columns; col++) {
    const start = col * hop;
    const column = new Float32Array(SPECTRUM_BANDS);
    if (start + frameSize > frames) { spectrogram.push(column); continue; }
    const mag = fftMag(mono.subarray(start, start + frameSize), frameSize);
    for (let b = 0; b < SPECTRUM_BANDS; b++) {
      let max = 0;
      const from = edges[b], to = Math.max(edges[b] + 1, edges[b + 1]);
      for (let k = from; k < to; k++) if (mag[k] > max) max = mag[k];
      column[b] = 20 * Math.log10(max + 1e-9);
    }
    spectrogram.push(column);
  }
  return { spectrum, spectrogram, columns, bands: SPECTRUM_BANDS };
}

/** Short-term (3 s) loudness history in LUFS, one point every ~0.3 s. */
export function loudnessHistory(channels, sampleRate) {
  const meter = new LufsMeter(sampleRate);
  const L = channels[0];
  const R = channels[1] || channels[0];
  const chunk = Math.max(1, Math.round(sampleRate * 0.1));
  const history = [];
  const total = L.length;
  let point = 0;
  for (let pos = 0; pos < total; pos += chunk) {
    const n = Math.min(chunk, total - pos);
    meter.processBlock(L.subarray(pos, pos + n), R.subarray(pos, pos + n), n);
    point += 1;
    if (point % 3 === 0) {
      const st = meter.shortTerm();
      if (Number.isFinite(st)) history.push({ t: (pos + n) / sampleRate, lufs: st });
    }
  }
  return history;
}

/** EBU Tech 3342 loudness range from the short-term history. */
export function loudnessRange(history) {
  if (history.length < 4) return 0;
  const values = history.map((p) => p.lufs).filter((v) => v > -70);
  if (values.length < 4) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const relGate = mean - 20;
  const gated = values.filter((v) => v >= relGate).sort((a, b) => a - b);
  if (gated.length < 2) return 0;
  const pick = (q) => gated[Math.min(gated.length - 1, Math.max(0, Math.floor(q * (gated.length - 1))))];
  return Math.max(0, pick(0.95) - pick(0.1));
}

/** Stereo correlation (-1 anti-phase … +1 mono/identical) over the whole mix. */
export function stereoCorrelation(channels) {
  if (channels.length < 2) return 1;
  const L = channels[0], R = channels[1];
  let lr = 0, ll = 0, rr = 0;
  const step = Math.max(1, Math.floor(L.length / 400000));
  for (let i = 0; i < L.length; i += step) {
    lr += L[i] * R[i];
    ll += L[i] * L[i];
    rr += R[i] * R[i];
  }
  const denom = Math.sqrt(ll * rr);
  return denom > 1e-12 ? Math.max(-1, Math.min(1, lr / denom)) : 1;
}

/** Compact vectorscope points (L, R pairs) for the phase display. */
export function scopePoints(channels, count = 1400) {
  const L = channels[0], R = channels[1] || channels[0];
  const points = [];
  const step = Math.max(1, Math.floor(L.length / count));
  for (let i = 0; i < L.length && points.length < count; i += step) points.push([L[i], R[i]]);
  return points;
}

/**
 * Full mix analysis from already rendered channels plus render report values.
 * @param {Float32Array[]} channels
 * @param {number} sampleRate
 * @param {{lufsI?: number, truePeakDb?: number}} report
 */
export function analyzeChannels(channels, sampleRate, report = {}) {
  const L = channels[0];
  let samplePeak = 0;
  let clipped = 0;
  for (let c = 0; c < channels.length; c++) {
    for (let i = 0; i < channels[c].length; i++) {
      const a = Math.abs(channels[c][i]);
      if (a > samplePeak) samplePeak = a;
      if (a >= 0.9999) clipped += 1;
    }
  }
  const history = loudnessHistory(channels, sampleRate);
  const { spectrum, spectrogram, columns, bands } = spectrumOf(channels, sampleRate);
  return {
    sampleRate,
    seconds: L.length / sampleRate,
    lufsI: Number.isFinite(report.lufsI) ? report.lufsI : loudnessRangeToLufs(channels, sampleRate),
    truePeakDb: Number.isFinite(report.truePeakDb) ? report.truePeakDb : db(samplePeak),
    samplePeakDb: db(samplePeak),
    clipped,
    correlation: stereoCorrelation(channels),
    loudnessRange: loudnessRange(history),
    history,
    spectrum,
    spectrogram,
    columns,
    bands,
    scope: scopePoints(channels),
  };
}

function loudnessRangeToLufs(channels, sampleRate) {
  const meter = new LufsMeter(sampleRate);
  const L = channels[0], R = channels[1] || channels[0];
  const chunk = 4096;
  for (let pos = 0; pos < L.length; pos += chunk) {
    const n = Math.min(chunk, L.length - pos);
    meter.processBlock(L.subarray(pos, pos + n), R.subarray(pos, pos + n), n);
  }
  return meter.integrated();
}

// ── dithering and encoders ───────────────────────────────────────────────
/** Applies TPDF dither at the target bit depth (returns new channels). */
export function ditherChannels(channels, bits, seed = 0x51f15e) {
  const lsb = 1 / Math.pow(2, bits - 1);
  const rand = mulberry32(seed);
  return channels.map((channel) => {
    const out = new Float32Array(channel.length);
    for (let i = 0; i < channel.length; i++) {
      const noise = (rand() - rand()) * lsb;
      out[i] = Math.max(-1, Math.min(1, channel[i] + noise));
    }
    return out;
  });
}

function writeExtended80(view, offset, value) {
  // 80-bit IEEE extended float (used for the AIFF sample rate)
  const exponent = Math.floor(Math.log2(value));
  const mantissa = value / Math.pow(2, exponent);
  view.setUint16(offset, exponent + 16383, false);
  const hi = Math.floor(mantissa * 2147483648);
  view.setUint32(offset + 2, hi >>> 0, false);
  view.setUint32(offset + 6, 0, false);
}

/** AIFF encoder (16 or 24-bit big-endian PCM). */
export function encodeAiff(channels, sampleRate, bitDepth = 24) {
  const channelCount = channels.length;
  const frames = channels[0].length;
  const bytesPerSample = bitDepth / 8;
  const dataBytes = frames * channelCount * bytesPerSample;
  const buffer = new ArrayBuffer(54 + dataBytes);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const ascii = (offset, text) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
  ascii(0, 'FORM');
  view.setUint32(4, 46 + dataBytes, false);
  ascii(8, 'AIFF');
  ascii(12, 'COMM');
  view.setUint32(16, 18, false);
  view.setUint16(20, channelCount, false);
  view.setUint32(22, frames, false);
  view.setUint16(26, bitDepth, false);
  writeExtended80(view, 28, sampleRate);
  ascii(38, 'SSND');
  view.setUint32(42, 8 + dataBytes, false);
  view.setUint32(46, 0, false);
  view.setUint32(50, 0, false);
  let offset = 54;
  for (let frame = 0; frame < frames; frame++) {
    for (let c = 0; c < channelCount; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][frame] || 0));
      if (bitDepth === 24) {
        let v = Math.round(s * 8388607);
        if (v < 0) v += 0x1000000;
        bytes[offset++] = (v >> 16) & 0xff;
        bytes[offset++] = (v >> 8) & 0xff;
        bytes[offset++] = v & 0xff;
      } else {
        view.setInt16(offset, Math.round(s * 32767), false);
        offset += 2;
      }
    }
  }
  return new Uint8Array(buffer);
}

const INFO_KEYS = { title: 'INAM', artist: 'IART', album: 'IPRD', year: 'ICRD', comment: 'ICMT', isrc: 'ISRC', genre: 'IGNR' };

/** WAV with a LIST/INFO metadata chunk in front of the audio data. */
export function encodeWavWithInfo(channels, sampleRate, bitDepth, metadata = {}) {
  const wav = encodeWav(channels, sampleRate, bitDepth);
  const entries = Object.entries(INFO_KEYS)
    .map(([key, id]) => [id, String(metadata?.[key] || '').trim()])
    .filter(([, value]) => value.length);
  if (!entries.length) return wav;
  const encoder = new TextEncoder();
  const subChunks = [];
  let infoSize = 4; // 'INFO'
  for (const [id, value] of entries) {
    const raw = encoder.encode(value);
    const size = raw.length + 1;
    const padded = size + (size % 2);
    const chunk = new Uint8Array(8 + padded);
    for (let i = 0; i < 4; i++) chunk[i] = id.charCodeAt(i);
    new DataView(chunk.buffer).setUint32(4, size, true);
    chunk.set(raw, 8);
    subChunks.push(chunk);
    infoSize += 8 + padded;
  }
  const infoHeader = new Uint8Array(12);
  infoHeader.set([0x4c, 0x49, 0x53, 0x54], 0); // LIST
  new DataView(infoHeader.buffer).setUint32(4, infoSize, true);
  infoHeader.set([0x49, 0x4e, 0x46, 0x4f], 8); // INFO
  const dataPart = wav.subarray(44);
  const listSize = 12 + subChunks.reduce((a, c) => a + c.length, 0);
  const out = new Uint8Array(wav.length + listSize);
  out.set(wav.subarray(0, 44), 0);
  let p = 44;
  out.set(infoHeader, p); p += 12;
  for (const chunk of subChunks) { out.set(chunk, p); p += chunk.length; }
  out.set(dataPart, p);
  const view = new DataView(out.buffer);
  view.setUint32(4, out.length - 8, true);
  return out;
}

/** Gain (dB) needed to bring currentLufs to targetLufs. */
export function matchingGain(currentLufs, targetLufs) {
  if (!Number.isFinite(currentLufs) || !Number.isFinite(targetLufs)) return 0;
  return Math.max(-24, Math.min(24, targetLufs - currentLufs));
}
