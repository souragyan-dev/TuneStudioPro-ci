// Offline audio processes applied to media. Non-destructive: every process creates
// a new media entry and re-points the clips that used the original source.

/** Peak-normalises to the given ceiling (dBFS). */
export function normalizeChannels(channels, targetDb = -1) {
  let peak = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]);
      if (a > peak) peak = a;
    }
  }
  if (peak <= 0) return channels.map((c) => c.slice());
  const gain = Math.pow(10, targetDb / 20) / peak;
  return channels.map((ch) => {
    const out = new Float32Array(ch.length);
    for (let i = 0; i < ch.length; i++) out[i] = ch[i] * gain;
    return out;
  });
}

/** Removes clicks and digital pops by predicting each sample from its neighbours. */
export function declickChannels(channels, threshold = 6) {
  return channels.map((src) => {
    const n = src.length;
    const out = new Float32Array(src);
    const prefix = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + Math.abs(src[i]);
    for (let i = 2; i < n - 2; i++) {
      const from = Math.max(0, i - 2048);
      const to = Math.min(n, i + 2048);
      const local = (prefix[to] - prefix[from]) / Math.max(1, to - from) + 1e-5;
      const predictedL = (out[i - 1] + out[i + 1]) / 2;
      if (Math.abs(out[i] - predictedL) > threshold * local) {
        out[i] = predictedL;
      }
    }
    return out;
  });
}

/** Finds the first and last audible frame (threshold in dBFS). */
export function findAudibleRange(channels, thresholdDb = -60) {
  const threshold = Math.pow(10, thresholdDb / 20);
  const n = channels[0].length;
  let start = 0;
  let end = n;
  const loud = (i) => {
    for (const ch of channels) if (Math.abs(ch[i]) > threshold) return true;
    return false;
  };
  while (start < n && !loud(start)) start++;
  while (end > start && !loud(end - 1)) end--;
  return { start, end: Math.max(start + 1, end) };
}

/** Cuts everything outside the audible range. */
export function trimSilenceChannels(channels, thresholdDb = -60) {
  const { start, end } = findAudibleRange(channels, thresholdDb);
  return channels.map((ch) => ch.slice(start, end));
}

/**
 * Time-stretch with overlap-add (Hann windows, 50 % overlap). Pitch is preserved.
 * ratio > 1 makes the sound longer. Good enough for comping and sketching;
 * a phase-coherent stretcher comes with the mastering tools.
 */
export function stretchChannels(channels, ratio) {
  const input = channels[0].length;
  const outLength = Math.max(1, Math.round(input * ratio));
  const frame = 2048;
  const hop = frame / 2;
  const window = new Float32Array(frame);
  for (let i = 0; i < frame; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / frame);

  const out = channels.map(() => new Float32Array(outLength));
  for (let outPos = 0; outPos < outLength; outPos += hop) {
    const srcPos = Math.floor(outPos / ratio);
    const available = Math.min(frame, input - srcPos);
    for (let i = 0; i < available; i++) {
      const o = outPos + i;
      if (o >= outLength) break;
      const w = window[i];
      for (let c = 0; c < channels.length; c++) out[c][o] += channels[c][srcPos + i] * w;
    }
  }
  return out;
}

/** Soft-clips peaks above the ceiling (simple safety limiter for delivery). */
export function limitChannels(channels, ceilingDb = -0.3) {
  const ceiling = Math.pow(10, ceilingDb / 20);
  return channels.map((ch) => {
    const out = new Float32Array(ch.length);
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i];
      out[i] = Math.abs(v) <= ceiling ? v : Math.sign(v) * (ceiling + (1 - ceiling) * Math.tanh((Math.abs(v) - ceiling) / (1 - ceiling + 1e-9)));
    }
    return out;
  });
}

export const PROCESSES = [
  { id: 'normalize', label: 'Normalise to -1 dBFS', scale: 1 },
  { id: 'declick', label: 'Remove clicks', scale: 1 },
  { id: 'trim', label: 'Trim silence', scale: 1 },
  { id: 'stretch2', label: 'Stretch ×2 (same pitch)', scale: 2 },
  { id: 'stretchHalf', label: 'Stretch ×½ (same pitch)', scale: 0.5 },
];
