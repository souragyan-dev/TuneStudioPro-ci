// Smart audio tools — all local DSP, no model downloads, no server:
// tempo / key / chord detection, harmonic-percussive stem separation,
// monophonic audio-to-MIDI transcription.

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export function mixToMono(channels) {
  const frames = channels[0].length;
  const out = new Float32Array(frames);
  const n = channels.length;
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < n; c++) sum += channels[c][i];
    out[i] = sum / n;
  }
  return out;
}

// ── FFT ──────────────────────────────────────────────────────────────────
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const tr = re[i]; re[i] = re[j]; re[j] = tr; const ti = im[i]; im[i] = im[j]; im[j] = ti; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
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
}

function ifft(re, im) {
  const n = re.length;
  for (let i = 0; i < n; i++) im[i] = -im[i];
  fft(re, im);
  for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= -n; }
}

function hann(n) {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

function stft(signal, frameSize = 2048, hop = 512) {
  const window = hann(frameSize);
  const frames = Math.max(1, Math.floor((signal.length - frameSize) / hop) + 1);
  const half = frameSize / 2;
  const mags = new Float32Array(frames * (half + 1));
  const phases = new Float32Array(frames * (half + 1));
  const re = new Float64Array(frameSize), im = new Float64Array(frameSize);
  for (let f = 0; f < frames; f++) {
    const start = f * hop;
    for (let i = 0; i < frameSize; i++) { re[i] = signal[start + i] * window[i]; im[i] = 0; }
    fft(re, im);
    for (let b = 0; b <= half; b++) {
      mags[f * (half + 1) + b] = Math.hypot(re[b], im[b]);
      phases[f * (half + 1) + b] = Math.atan2(im[b], re[b]);
    }
  }
  return { mags, phases, frames, bins: half + 1, frameSize, hop, window };
}

function istft(spec, mask, totalLength) {
  const { frames, bins, frameSize, hop, window, mags } = spec;
  const out = new Float32Array(totalLength + frameSize);
  const norm = new Float32Array(totalLength + frameSize);
  const re = new Float64Array(frameSize), im = new Float64Array(frameSize);
  for (let f = 0; f < frames; f++) {
    const g = mask ? mask[f] : null;
    re.fill(0); im.fill(0);
    for (let b = 0; b < bins; b++) {
      const m = g ? mags[f * bins + b] * g[b] : mags[f * bins + b];
      const phase = spec.phases[f * bins + b];
      re[b] = m * Math.cos(phase); im[b] = m * Math.sin(phase);
      if (b > 0 && b < bins - 1) { re[frameSize - b] = re[b]; im[frameSize - b] = -im[b]; }
    }
    ifft(re, im);
    const start = f * hop;
    for (let i = 0; i < frameSize; i++) {
      const w = window[i];
      out[start + i] += re[i] * w;
      norm[start + i] += w * w;
    }
  }
  const result = new Float32Array(totalLength);
  for (let i = 0; i < totalLength; i++) result[i] = norm[i] > 1e-6 ? out[i] / norm[i] : 0;
  return result;
}

// ── tempo / key / chords ─────────────────────────────────────────────────
export function analyzeTempo(channels, sampleRate) {
  const mono = mixToMono(channels);
  const spec = stft(mono, 1024, 256);
  const { frames, bins, mags } = spec;
  const flux = new Float32Array(frames);
  for (let f = 1; f < frames; f++) {
    let sum = 0;
    for (let b = 0; b < bins; b++) {
      const diff = mags[f * bins + b] - mags[(f - 1) * bins + b];
      if (diff > 0) sum += diff;
    }
    flux[f] = sum;
  }
  const fps = sampleRate / spec.hop;
  let bestBpm = 120, bestScore = -1;
  for (let bpm = 60; bpm <= 180; bpm += 0.25) {
    const lag = (60 / bpm) * fps;
    let score = 0;
    for (let k = 1; k <= 4; k++) {
      const offset = Math.round(k * lag);
      let part = 0;
      for (let f = 0; f + offset < frames; f++) part += flux[f] * flux[f + offset];
      score += part / k;
    }
    score /= Math.max(1, frames);
    // Gentle musical-tempo prior: without it 60 BPM scores the same as 120
    // because every second beat is also a beat.
    const octavesFrom120 = Math.log2(bpm / 120);
    score *= Math.exp(-0.5 * (octavesFrom120 / 0.65) ** 2);
    if (score > bestScore) { bestScore = score; bestBpm = bpm; }
  }
  return Math.round(bestBpm * 4) / 4;
}

function chromaOf(spec, fromFrame, toFrame, sampleRate) {
  const { bins, frameSize, mags } = spec;
  const chroma = new Float32Array(12);
  const binHz = sampleRate / frameSize;
  const minBin = Math.max(1, Math.floor(50 / binHz));
  const maxBin = Math.min(bins - 2, Math.ceil(2200 / binHz));
  const from = Math.max(0, fromFrame);
  const to = Math.min(spec.frames, toFrame);
  for (let f = from; f < to; f++) {
    const base = f * bins;
    // Only spectral peaks carry pitch information; the bins around them are
    // window leakage and would smear low notes into neighbouring semitones.
    for (let b = minBin; b <= maxBin; b++) {
      const peak = mags[base + b];
      if (peak <= 1e-7 || peak <= mags[base + b - 1] || peak < mags[base + b + 1]) continue;
      const left = Math.log(mags[base + b - 1] + 1e-12);
      const middle = Math.log(peak);
      const right = Math.log(mags[base + b + 1] + 1e-12);
      const denom = left - 2 * middle + right;
      const delta = Math.abs(denom) > 1e-9 ? 0.5 * (left - right) / denom : 0;
      const hz = (b + Math.max(-0.5, Math.min(0.5, delta))) * binHz;
      if (hz < 55 || hz > 2200) continue;
      const midi = Math.round(69 + 12 * Math.log2(hz / 440));
      chroma[((midi % 12) + 12) % 12] += peak;
    }
  }
  let norm = 0;
  for (let i = 0; i < 12; i++) norm += chroma[i] * chroma[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < 12; i++) chroma[i] /= norm;
  return chroma;
}

function correlate(a, b) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += a[i] * b[i];
  return sum;
}

export function analyzeKey(channels, sampleRate) {
  const mono = mixToMono(channels);
  const spec = stft(mono, 4096, 2048);
  const chroma = chromaOf(spec, 0, spec.frames, sampleRate);
  let best = { key: 'C', mode: 'major', confidence: 0 };
  for (let root = 0; root < 12; root++) {
    let major = 0, minor = 0;
    const shiftedMajor = [], shiftedMinor = [];
    for (let i = 0; i < 12; i++) {
      shiftedMajor[(i + root) % 12] = MAJOR_PROFILE[i];
      shiftedMinor[(i + root) % 12] = MINOR_PROFILE[i];
    }
    major = correlate(chroma, shiftedMajor);
    minor = correlate(chroma, shiftedMinor);
    if (major > best.confidence) best = { key: NOTE_NAMES[root], mode: 'major', confidence: major };
    if (minor > best.confidence) best = { key: NOTE_NAMES[root], mode: 'minor', confidence: minor };
  }
  const suffix = best.mode === 'minor' ? 'm' : '';
  return { name: `${best.key}${suffix}`, key: best.key, mode: best.mode, confidence: best.confidence };
}

const CHORD_TEMPLATES = [
  [0, 4, 7], [0, 3, 7],                    // maj, min
  [0, 3, 6], [0, 4, 7, 10], [0, 3, 7, 10], // dim, dom7, min7
];

function chordNameFor(root, templateIndex) {
  const isMinor = templateIndex === 1 || templateIndex === 4;
  const suffix = templateIndex === 2 ? 'dim' : templateIndex === 3 ? '7' : templateIndex === 4 ? 'm7' : (isMinor ? 'm' : '');
  return `${NOTE_NAMES[root]}${suffix}`;
}

export function detectChords(channels, sampleRate, bpm, lengthSeconds) {
  const mono = mixToMono(channels);
  const spec = stft(mono, 4096, 2048);
  const framesPerSecond = sampleRate / spec.hop;
  const beatsPerBar = 4;
  const secondsPerBar = (60 / bpm) * beatsPerBar;
  const bars = Math.max(1, Math.round(lengthSeconds / secondsPerBar));
  const chords = [];
  for (let bar = 0; bar < bars; bar++) {
    const from = Math.floor(bar * secondsPerBar * framesPerSecond);
    const to = Math.floor((bar + 1) * secondsPerBar * framesPerSecond);
    const chroma = chromaOf(spec, from, to, sampleRate);
    let bestRoot = 0, bestTemplate = 0, bestScore = -1;
    for (let root = 0; root < 12; root++) {
      for (let t = 0; t < CHORD_TEMPLATES.length; t++) {
        const template = new Float32Array(12);
        for (const interval of CHORD_TEMPLATES[t]) template[(root + interval) % 12] = 1;
        const score = correlate(chroma, template);
        if (score > bestScore) { bestScore = score; bestRoot = root; bestTemplate = t; }
      }
    }
    const name = chordNameFor(bestRoot, bestTemplate);
    const previous = chords[chords.length - 1];
    if (previous && previous.name === name) previous.bars += 1;
    else chords.push({ bar, bars: 1, name });
  }
  return chords;
}

// ── stem separation (HPSS) ───────────────────────────────────────────────
function median(values) {
  values.sort((a, b) => a - b);
  return values[values.length >> 1];
}

/** Splits a stereo mix into percussive (drums) and harmonic layers, then bass / top. */
export function separateStems(channels, sampleRate) {
  const mono = mixToMono(channels);
  const spec = stft(mono, 2048, 512);
  const { frames, bins, mags } = spec;
  const timeSpan = 8;
  const freqSpan = 10;
  const percMask = new Float32Array(frames * bins);
  const harmMask = new Float32Array(frames * bins);
  const column = [];
  const row = [];
  for (let f = 0; f < frames; f++) {
    for (let b = 0; b < bins; b++) {
      column.length = 0;
      for (let k = Math.max(0, f - timeSpan); k <= Math.min(frames - 1, f + timeSpan); k++) column.push(mags[k * bins + b]);
      row.length = 0;
      for (let k = Math.max(0, b - freqSpan); k <= Math.min(bins - 1, b + freqSpan); k++) row.push(mags[f * bins + k]);
      const h = median(column) ** 2;
      const p = median(row) ** 2;
      const total = h + p + 1e-12;
      harmMask[f * bins + b] = h / total;
      percMask[f * bins + b] = p / total;
    }
  }

  const percussive = [];
  const harmonic = [];
  for (const channel of channels) {
    const chSpec = stft(channel, 2048, 512);
    percussive.push(istft(chSpec, percMask, channel.length));
    harmonic.push(istft(chSpec, harmMask, channel.length));
  }

  // harmonic → bass (below ~180 Hz, one-pole low-pass) and top (the rest)
  const bass = [];
  const top = [];
  for (const layer of harmonic) {
    const a = Math.exp((-2 * Math.PI * 180) / sampleRate);
    const b = new Float32Array(layer.length);
    const t = new Float32Array(layer.length);
    let prev = 0;
    for (let i = 0; i < layer.length; i++) {
      prev = layer[i] * (1 - a) + prev * a;
      b[i] = prev;
      t[i] = layer[i] - prev;
    }
    bass.push(b);
    top.push(t);
  }
  return { percussive, harmonic, bass, top, vocal: [centerVocal(channels, harmMask, sampleRate)] };
}

function highpass(layer, cutoff, sampleRate) {
  const a = Math.exp((-2 * Math.PI * cutoff) / sampleRate);
  const out = new Float32Array(layer.length);
  let low = 0;
  for (let i = 0; i < layer.length; i++) {
    low = layer[i] * (1 - a) + low * a;
    out[i] = layer[i] - low;
  }
  return out;
}

/** Center-panned harmonic content (mid channel, above 180 Hz) — a vocal / lead layer. */
function centerVocal(channels, harmMask, sampleRate) {
  const mid = mixToMono(channels);
  const midSpec = stft(mid, 2048, 512);
  const harmonic = istft(midSpec, harmMask, mid.length);
  return highpass(harmonic, 180, sampleRate);
}

// ── monophonic transcription (audio → MIDI notes) ────────────────────────
function detectPitch(signal, start, size, sampleRate) {
  const minLag = Math.floor(sampleRate / 1000);
  const maxLag = Math.min(size / 2, Math.floor(sampleRate / 50));
  let bestLag = 0, bestScore = 0;
  let rms = 0;
  for (let i = 0; i < size; i++) rms += signal[start + i] ** 2;
  rms = Math.sqrt(rms / size);
  if (rms < 0.01) return null;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let diff = 0;
    for (let i = 0; i < size - lag; i++) diff += Math.abs(signal[start + i] - signal[start + i + lag]);
    const score = 1 - diff / (size - lag);
    if (score > bestScore) { bestScore = score; bestLag = lag; }
  }
  if (bestLag === 0 || bestScore < 0.55) return null;
  return { midi: 69 + 12 * Math.log2(sampleRate / bestLag / 440), rms };
}

export function transcribeMelody(channels, sampleRate, bpm) {
  const mono = mixToMono(channels);
  const window = 2048;
  const hop = 512;
  const secondsPerFrame = hop / sampleRate;
  const frames = Math.max(0, Math.floor((mono.length - window) / hop));
  const raw = [];
  for (let f = 0; f < frames; f++) {
    const p = detectPitch(mono, f * hop, window, sampleRate);
    raw.push(p);
  }
  // median-smooth the pitch track to remove octave jumps
  for (let f = 0; f < raw.length; f++) {
    const around = [];
    for (let k = Math.max(0, f - 2); k <= Math.min(raw.length - 1, f + 2); k++) if (raw[k]) around.push(raw[k].midi);
    if (raw[f] && around.length >= 3) raw[f].midi = median(around);
  }

  const notes = [];
  let current = null;
  for (let f = 0; f < raw.length; f++) {
    const frame = raw[f];
    const midi = frame ? Math.round(frame.midi) : null;
    const timeTick = Math.round(((f * hop) / sampleRate) * bpm * 960 / 60);
    if (current && (midi === null || midi !== current.pitch)) {
      const lengthTicks = Math.max(120, timeTick - current.tick);
      if (lengthTicks >= 120) notes.push({ pitch: current.pitch, tick: current.tick, lengthTicks, velocity: current.velocity });
      current = null;
    }
    if (midi !== null && !current) {
      current = { pitch: midi, tick: timeTick, velocity: Math.min(1, 0.4 + frame.rms * 2) };
    }
  }
  if (current) {
    const lastTick = Math.round(((raw.length * hop) / sampleRate) * bpm * 960 / 60);
    notes.push({ pitch: current.pitch, tick: current.tick, lengthTicks: Math.max(120, lastTick - current.tick), velocity: current.velocity });
  }
  return notes;
}

/** Drum transcription: onset detection + kick / snare / hat classification. */
export function transcribeDrums(channels, sampleRate, bpm) {
  const signal = mixToMono(channels);
  const frame = 1024;
  const hop = 256;
  const frames = Math.max(0, Math.floor((signal.length - frame) / hop));
  const energy = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    const start = f * hop;
    // First difference = cheap high-pass: transients spike, sustained notes do not.
    for (let i = 1; i < frame; i++) {
      const d = signal[start + i] - signal[start + i - 1];
      sum += d * d;
    }
    energy[f] = Math.sqrt(sum / frame);
  }
  const notes = [];
  const minGap = Math.max(10, Math.round((0.07 * sampleRate) / hop));
  const binHz = sampleRate / 1024;
  let f = 0;
  while (f < frames - 3) {
    const e = energy[f];
    if (e < 0.004) { f += 1; continue; }
    let isLocalPeak = true;
    for (let k = Math.max(0, f - 2); k <= Math.min(frames - 1, f + 2); k++) {
      if (energy[k] > e) { isLocalPeak = false; break; }
    }
    if (!isLocalPeak) { f += 1; continue; }
    // Compare with the quiet just before: a new hit, not the tail of the last one.
    let before = 0;
    let count = 0;
    for (let k = Math.max(0, f - 14); k <= f - 3; k++) { before += energy[k] * energy[k]; count += 1; }
    before = count ? Math.sqrt(before / count) : 0;
    if (e < before * 1.8 + 0.002) { f += 1; continue; }

    const at = Math.max(0, (f - 1) * hop);
    const end = Math.min(signal.length, at + 1024);
    let pitch = 38;
    if (end - at >= 1024) {
      const spec = stft(signal.subarray(at, end), 1024, 1024);
      let low = 0, high = 0, total = 0;
      for (let b = 1; b < spec.bins; b++) {
        const mag = spec.mags[b];
        const hz = b * binHz;
        total += mag;
        if (hz < 200) low += mag;
        else if (hz > 3500) high += mag;
      }
      if (total > 1e-9) {
        if (low / total > 0.25) pitch = 36;
        else if (high / total > 0.55) pitch = 42;
      }
    }
    const tick = Math.max(0, Math.round(((at / sampleRate) * bpm * 960) / 60));
    const last = notes[notes.length - 1];
    if (!last || tick - last.tick >= 20) {
      notes.push({ pitch, tick, lengthTicks: 120, velocity: Math.min(1, 0.4 + e * 2) });
    }
    f += minGap;
  }
  return notes;
}

/** Analyses a media entry: tempo, key, chords and (optionally) melody notes. */
export function analyzeMedia(entry, bpmHint, withNotes = true) {
  const sr = entry.sampleRate;
  const bpm = bpmHint && bpmHint > 20 ? bpmHint : analyzeTempo(entry.channels, sr);
  const key = analyzeKey(entry.channels, sr);
  const chords = detectChords(entry.channels, sr, bpm, entry.seconds);
  const notes = withNotes ? transcribeMelody(entry.channels, sr, bpm) : [];
  return { bpm, key, chords, notes };
}
