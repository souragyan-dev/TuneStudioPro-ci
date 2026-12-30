// Media registry: built-in sample library (synthesised in JS, no audio assets in
// the repo), imported files, recordings, waveform peaks, and small IndexedDB
// helpers for autosave media.

export const SYNTH_RATE = 48000;

/** id → { id, name, kind, category, sampleRate, channels: Float32Array[], peaks: Float32Array[], seconds } */
export const mediaRegistry = new Map();

function makeBuffer(seconds, sr, channels = 1) {
  const frames = Math.max(1, Math.floor(seconds * sr));
  return Array.from({ length: channels }, () => new Float32Array(frames));
}

function highpass(buf) {
  let prev = 0;
  let prevOut = 0;
  for (let i = 0; i < buf.length; i++) {
    const out = 0.92 * (prevOut + buf[i] - prev);
    prev = buf[i];
    prevOut = out;
    buf[i] = out;
  }
  return buf;
}

// ── built-in sound source ────────────────────────────────────────────────
function synthKick(sr) {
  const out = makeBuffer(0.9, sr)[0];
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    const freq = 44 + 120 * Math.exp(-t * 30);
    phase += (2 * Math.PI * freq) / sr;
    let v = Math.sin(phase) * Math.exp(-t * 5.2);
    if (t < 0.004) v += (Math.random() * 2 - 1) * 0.35 * (1 - t / 0.004);
    out[i] = Math.tanh(v * 1.4) * 0.85;
  }
  return [out];
}

function synthSnare(sr) {
  const out = makeBuffer(0.36, sr)[0];
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    const tone = Math.sin(2 * Math.PI * 186 * t) * Math.exp(-t * 26) * 0.45;
    const noise = (Math.random() * 2 - 1) * Math.exp(-t * 15) * 0.7;
    out[i] = tone + noise;
  }
  highpass(out);
  for (let i = 0; i < out.length; i++) out[i] *= 0.8;
  return [out];
}

function synthHat(sr) {
  const out = makeBuffer(0.16, sr)[0];
  let noise = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    const white = Math.random() * 2 - 1;
    noise = 0.55 * (noise + white - 0.6 * (noise - (out[i - 1] || 0)));
    out[i] = white * Math.exp(-t * 95) * 0.55;
  }
  highpass(highpass(out));
  return [out];
}

function synthClap(sr) {
  const out = makeBuffer(0.4, sr)[0];
  const bursts = [0, 0.011, 0.022, 0.034];
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    let env = 0;
    for (const b of bursts) {
      if (t >= b) env += Math.exp(-(t - b) * 110);
    }
    env += t > 0.045 ? Math.exp(-(t - 0.045) * 16) * 0.45 : 0;
    out[i] = (Math.random() * 2 - 1) * Math.min(1, env) * 0.55;
  }
  highpass(out);
  return [out];
}

function synthSubBass(sr) {
  const seconds = 1.4;
  const out = makeBuffer(seconds, sr)[0];
  const freq = 55; // A1
  let phase = 0;
  let lp = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    phase += (2 * Math.PI * freq) / sr;
    const saw = ((phase / (2 * Math.PI)) % 1) * 2 - 1;
    const raw = saw * 0.55 + Math.sin(phase) * 0.6;
    lp += 0.045 * (raw - lp);
    const attack = Math.min(1, t / 0.006);
    const release = t > seconds - 0.08 ? Math.max(0, (seconds - t) / 0.08) : 1;
    out[i] = lp * attack * release * 0.85;
  }
  return [out];
}

function synthPad(sr) {
  const seconds = 8;
  const [left, right] = makeBuffer(seconds, sr, 2);
  const notes = [110, 130.81, 164.81, 220, 329.63];
  const phases = notes.map(() => Math.random() * Math.PI * 2);
  for (let i = 0; i < left.length; i++) {
    const t = i / sr;
    let l = 0;
    let r = 0;
    for (let n = 0; n < notes.length; n++) {
      const detune = 1 + (n % 2 ? 0.0016 : -0.0016);
      phases[n] += (2 * Math.PI * notes[n] * detune) / sr;
      const w = Math.sin(phases[n]) + 0.3 * Math.sin(phases[n] * 2.002);
      const pan = (n / (notes.length - 1)) * 1.4 - 0.7;
      const amp = 0.16 / (1 + n * 0.35);
      l += w * amp * (0.5 - pan * 0.5);
      r += w * amp * (0.5 + pan * 0.5);
    }
    const env = Math.min(1, t / 1.6) * Math.min(1, (seconds - t) / 1.2);
    left[i] = l * env * 0.8;
    right[i] = r * env * 0.8;
  }
  return [left, right];
}

function synthLoop120(sr) {
  const beat = Math.floor(sr * 0.5); // 120 bpm
  const bars = 2;
  const total = beat * 4 * bars;
  const out = new Float32Array(total);
  const kick = synthKick(sr)[0];
  const clap = synthClap(sr)[0];
  const hat = synthHat(sr)[0];
  const place = (buf, at, gain = 1) => {
    for (let i = 0; i < buf.length && at + i < total; i++) out[at + i] += buf[i] * gain;
  };
  for (let b = 0; b < 8; b++) place(kick, b * beat, 0.9);
  place(clap, 1 * beat, 0.75);
  place(clap, 3 * beat, 0.75);
  place(clap, 5 * beat, 0.7);
  place(clap, 7 * beat, 0.7);
  for (let i = 0; i < 16; i++) place(hat, Math.floor(i * beat * 0.5), i % 2 === 0 ? 0.55 : 0.3);
  let peak = 0;
  for (let i = 0; i < total; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) for (let i = 0; i < total; i++) out[i] = Math.tanh((out[i] / peak) * 1.2) * 0.9;
  return [out];
}

export const BUILTINS = [
  { id: 'builtin:kick', name: 'Deep Kick', category: 'Drums', seconds: 0.9, render: synthKick },
  { id: 'builtin:snare', name: 'Studio Snare', category: 'Drums', seconds: 0.36, render: synthSnare },
  { id: 'builtin:hat', name: 'Tight Hat', category: 'Drums', seconds: 0.16, render: synthHat },
  { id: 'builtin:clap', name: 'Layered Clap', category: 'Drums', seconds: 0.4, render: synthClap },
  { id: 'builtin:bass', name: 'Sub Bass A1', category: 'Bass', seconds: 1.4, render: synthSubBass },
  { id: 'builtin:pad', name: 'Luna Pad Am', category: 'Keys', seconds: 8, render: synthPad },
  { id: 'builtin:loop', name: 'Luna Loop 120', category: 'Loops', seconds: 4, render: synthLoop120 },
];

export function computePeaks(channels, buckets = 400) {
  const frames = channels[0].length;
  const per = Math.max(1, Math.ceil(frames / buckets));
  return channels.map((ch) => {
    const count = Math.ceil(frames / per);
    const out = new Float32Array(count * 2);
    for (let b = 0; b < count; b++) {
      let min = 0;
      let max = 0;
      const start = b * per;
      const end = Math.min(frames, start + per);
      for (let i = start; i < end; i++) {
        const v = ch[i];
        if (v < min) min = v;
        if (v > max) max = v;
      }
      out[b * 2] = min;
      out[b * 2 + 1] = max;
    }
    return out;
  });
}

export function registerEntry(id, name, channels, sampleRate, kind = 'file', category = 'Samples') {
  const entry = {
    id,
    name,
    kind,
    category,
    sampleRate,
    channels,
    peaks: computePeaks(channels),
    seconds: channels[0].length / sampleRate,
  };
  mediaRegistry.set(id, entry);
  return entry;
}

export async function resampleChannels(channels, fromRate, toRate) {
  if (fromRate === toRate) return channels;
  const length = Math.max(1, Math.ceil((channels[0].length * toRate) / fromRate));
  const ctx = new OfflineAudioContext(channels.length, length, toRate);
  const buffer = ctx.createBuffer(channels.length, channels[0].length, fromRate);
  channels.forEach((ch, i) => buffer.copyToChannel(ch, i));
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start();
  const rendered = await ctx.startRendering();
  const out = [];
  for (let c = 0; c < channels.length; c++) out.push(rendered.getChannelData(c));
  return out;
}

/** Synthesises (or returns the cached) built-in sound at the requested rate. */
export async function ensureBuiltin(builtinId, targetRate) {
  const def = BUILTINS.find((b) => b.id === builtinId);
  if (!def) return null;
  const cached = mediaRegistry.get(builtinId);
  if (cached && cached.sampleRate === targetRate) return cached;
  const channels = def.render(SYNTH_RATE);
  const resampled = await resampleChannels(channels, SYNTH_RATE, targetRate);
  return registerEntry(builtinId, def.name, resampled, targetRate, 'builtin', def.category);
}

/** Decodes an imported audio file to the project's sample rate. */
export async function importAudioFile(file, targetRate) {
  const bytes = await file.arrayBuffer();
  const ctx = new OfflineAudioContext(2, 1, targetRate);
  const decoded = await ctx.decodeAudioData(bytes);
  const channelCount = Math.min(2, decoded.numberOfChannels);
  const channels = [];
  for (let c = 0; c < channelCount; c++) channels.push(decoded.getChannelData(c).slice());
  const id = `file:${file.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${Math.random().toString(36).slice(2, 7)}`;
  return registerEntry(id, file.name, channels, decoded.sampleRate, 'file', 'Imported');
}

/** Registers recorded channels coming from the recorder worklet. */
export function registerRecording(channels, sampleRate, name) {
  const id = `rec:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return registerEntry(id, name, channels, sampleRate, 'record', 'Recordings');
}

// ── tiny IndexedDB store for autosave media ──────────────────────────────
const DB_NAME = 'tune-studio-pro';
const DB_STORE = 'media';

function idb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(DB_STORE)) request.result.createObjectStore(DB_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function idbPut(key, value) {
  try {
    const db = await idb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(value, key);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (error) {
    console.warn('idbPut failed', error);
  }
}

export async function idbGet(key) {
  try {
    const db = await idb();
    const value = await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return value;
  } catch (error) {
    return undefined;
  }
}
