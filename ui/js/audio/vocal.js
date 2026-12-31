// Vocal editing & repair (offline DSP): formant-aware pitch shifting (phase
// vocoder), spectral noise reduction, click removal, silence detection, take
// alignment by cross-correlation and a pitch-contour analysis structure in the
// spirit of ARA editors (stored in the project for future re-opening).

import { declickChannels } from './processing.js';

// ── FFT (in-place radix-2) ────────────────────────────────────────────────
function fft(re, im, inverse) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const vr = re[b] * cr - im[b] * ci;
        const vi = re[b] * ci + im[b] * cr;
        const ur = re[a];
        const ui = im[a];
        re[a] = ur + vr; im[a] = ui + vi;
        re[b] = ur - vr; im[b] = ui - vi;
        const nc = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nc;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }
}

function hannWindow(frame) {
  const win = new Float32Array(frame);
  for (let i = 0; i < frame; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / frame);
  return win;
}

function smoothEnvelope(mags, half = 10) {
  const bins = mags.length;
  const env = new Float32Array(bins);
  let sum = 0;
  let count = 0;
  for (let k = 0; k < Math.min(bins, half); k++) { sum += mags[k]; count += 1; }
  for (let k = 0; k < bins; k++) {
    const add = k + half < bins ? mags[k + half] : 0;
    const sub = k - half - 1 >= 0 ? mags[k - half - 1] : 0;
    sum += add - sub;
    count = Math.min(bins, k + half + 1) - Math.max(0, k - half);
    env[k] = sum / Math.max(1, count);
  }
  return env;
}

/**
 * Offline pitch shift (semitones) using a phase vocoder with bin remapping.
 * formant = 0..1 blends in spectral-envelope correction to keep formants.
 */
export function pitchShiftChannels(channels, sampleRate, semitones, { formant = 0 } = {}) {
  const ratio = Math.pow(2, semitones / 12);
  if (!Number.isFinite(ratio) || Math.abs(ratio - 1) < 1e-4) return channels.map((c) => c.slice());
  const frame = 1024;
  const hop = 256;
  const half = frame / 2;
  const bins = half + 1;
  const win = hannWindow(frame);
  const expected = new Float32Array(bins);
  for (let k = 0; k < bins; k++) expected[k] = (2 * Math.PI * k * hop) / frame;
  const useFormant = Math.max(0, Math.min(1, formant));

  return channels.map((src) => {
    const n = src.length;
    const out = new Float32Array(n);
    const norm = new Float32Array(n);
    const prevPhi = new Float32Array(bins);
    const accum = new Float32Array(bins);
    const re = new Float64Array(frame);
    const im = new Float64Array(frame);
    const yRe = new Float64Array(frame);
    const yIm = new Float64Array(frame);
    const mags = new Float32Array(bins);

    for (let start = 0; start + frame <= n; start += hop) {
      for (let i = 0; i < frame; i++) { re[i] = src[start + i] * win[i]; im[i] = 0; }
      fft(re, im, false);
      for (let k = 0; k < bins; k++) mags[k] = Math.hypot(re[k], im[k]);
      const env = useFormant > 0.001 ? smoothEnvelope(mags) : null;
      yRe.fill(0);
      yIm.fill(0);
      for (let k = 0; k < bins; k++) {
        const phi = Math.atan2(im[k], re[k]);
        let dphi = phi - prevPhi[k] - expected[k];
        dphi -= 2 * Math.PI * Math.round(dphi / (2 * Math.PI));
        const trueFreq = (expected[k] + dphi) / hop;
        prevPhi[k] = phi;
        let mag = mags[k];
        if (env) {
          const warped = env[Math.min(bins - 1, Math.round(k))] || 1e-6;
          const target = env[Math.min(bins - 1, Math.round(k * ratio))] || 1e-6;
          const gain = Math.pow(target / Math.max(warped, 1e-6), useFormant);
          mag *= Math.max(0.1, Math.min(8, gain));
        }
        const jf = k * ratio;
        const j0 = Math.floor(jf);
        for (let s = 0; s < 2; s++) {
          const j = j0 + s;
          if (j < 0 || j >= bins) continue;
          const frac = s === 0 ? 1 - (jf - j0) : jf - j0;
          if (frac <= 0) continue;
          accum[j] += hop * trueFreq * ratio;
          const m = mag * frac;
          yRe[j] += m * Math.cos(accum[j]);
          yIm[j] += m * Math.sin(accum[j]);
        }
      }
      for (let k = 1; k < half; k++) {
        yRe[frame - k] = yRe[k];
        yIm[frame - k] = -yIm[k];
      }
      fft(yRe, yIm, true);
      for (let i = 0; i < frame; i++) {
        const pos = start + i;
        out[pos] += yRe[i] * win[i];
        norm[pos] += win[i] * win[i];
      }
    }
    for (let i = 0; i < n; i++) if (norm[i] > 1e-6) out[i] /= norm[i];
    return out;
  });
}

/** Spectral noise reduction: per-bin Wiener-style gating against a noise profile. */
export function reduceNoiseChannels(channels, sampleRate, { reductionDb = 12 } = {}) {
  const frame = 1024;
  const hop = 256;
  const half = frame / 2;
  const bins = half + 1;
  const win = hannWindow(frame);
  const floor = Math.pow(10, -Math.max(0, Math.min(36, reductionDb)) / 20);

  return channels.map((src) => {
    const n = src.length;
    const out = new Float32Array(n);
    const norm = new Float32Array(n);
    const count = Math.max(1, Math.floor((n - frame) / hop));
    const re = new Float64Array(frame);
    const im = new Float64Array(frame);
    // noise profile: averaged magnitude spectrum of the quietest frames
    const frameEnergy = [];
    for (let f = 0; f < count; f++) {
      const start = f * hop;
      let energy = 0;
      for (let i = 0; i < frame; i += 8) energy += src[start + i] * src[start + i];
      frameEnergy.push({ f, energy });
    }
    frameEnergy.sort((a, b) => a.energy - b.energy);
    const quietCount = Math.max(1, Math.min(12, Math.floor(count * 0.15)));
    const quietFrames = frameEnergy.slice(0, quietCount);
    const noise = new Float32Array(bins);
    for (const { f } of quietFrames) {
      const start = f * hop;
      for (let i = 0; i < frame; i++) { re[i] = src[start + i] * win[i]; im[i] = 0; }
      fft(re, im, false);
      for (let k = 0; k < bins; k++) noise[k] += Math.hypot(re[k], im[k]) / quietCount;
    }
    for (let f = 0; f < count; f++) {
      const start = f * hop;
      for (let i = 0; i < frame; i++) { re[i] = src[start + i] * win[i]; im[i] = 0; }
      fft(re, im, false);
      for (let k = 0; k < bins; k++) {
        const mag = Math.hypot(re[k], im[k]);
        const nk = noise[k] * 1.6;
        const gain = mag <= nk ? floor : Math.max(floor, Math.sqrt(1 - (nk * nk) / Math.max(mag * mag, 1e-12)));
        re[k] *= gain;
        im[k] *= gain;
        if (k > 0 && k < half) {
          re[frame - k] = re[k];
          im[frame - k] = -im[k];
        }
      }
      fft(re, im, true);
      for (let i = 0; i < frame; i++) {
        out[start + i] += re[i] * win[i];
        norm[start + i] += win[i] * win[i];
      }
    }
    for (let i = 0; i < n; i++) if (norm[i] > 1e-6) out[i] /= norm[i];
    return out;
  });
}

export function removeClicksChannels(channels, threshold = 6) {
  return declickChannels(channels, threshold);
}

/** Audible regions separated by silence (threshold dBFS, minimum silence ms). */
export function findAudioRegions(channels, sampleRate, { thresholdDb = -45, minSilenceMs = 200 } = {}) {
  const threshold = Math.pow(10, thresholdDb / 20);
  const n = channels[0]?.length || 0;
  const minSilence = Math.max(1, Math.round((minSilenceMs / 1000) * sampleRate));
  const regions = [];
  let activeStart = -1;
  let silenceRun = 0;
  for (let i = 0; i < n; i++) {
    let loud = false;
    for (const ch of channels) {
      if (Math.abs(ch[i]) > threshold) { loud = true; break; }
    }
    if (loud) {
      if (activeStart < 0) activeStart = i;
      silenceRun = 0;
    } else if (activeStart >= 0) {
      silenceRun += 1;
      if (silenceRun >= minSilence) {
        regions.push({ start: activeStart, end: i - silenceRun + 1 });
        activeStart = -1;
        silenceRun = 0;
      }
    }
  }
  if (activeStart >= 0) regions.push({ start: activeStart, end: n });
  return regions.filter((r) => r.end > r.start);
}

/** Joins the audible regions, dropping silence between them. */
export function removeSilenceChannels(channels, sampleRate, options) {
  const regions = findAudioRegions(channels, sampleRate, options);
  if (!regions.length) return channels.map((c) => c.slice());
  const total = regions.reduce((sum, r) => sum + (r.end - r.start), 0);
  return channels.map((ch) => {
    const out = new Float32Array(total);
    let pos = 0;
    for (const r of regions) {
      out.set(ch.subarray(r.start, r.end), pos);
      pos += r.end - r.start;
    }
    return out;
  });
}

/**
 * Finds how far the take is shifted against the reference (cross-correlation
 * of the most energetic window) so stacked doubles can be lined up.
 */
export function alignTake(reference, take, sampleRate, { searchMs = 400 } = {}) {
  const ref = reference[0];
  const tk = take[0];
  const n = Math.min(ref.length, tk.length);
  const window = Math.min(4096, Math.max(512, Math.floor(n / 8)));
  if (n < window * 2) return { lagSamples: 0, correlation: 0 };
  // energetic anchor in the reference
  let anchor = 0;
  let bestEnergy = -1;
  for (let pos = 0; pos + window <= n; pos += window) {
    let energy = 0;
    for (let i = 0; i < window; i += 4) energy += ref[pos + i] * ref[pos + i];
    if (energy > bestEnergy) { bestEnergy = energy; anchor = pos; }
  }
  const maxLag = Math.round((searchMs / 1000) * sampleRate);
  let bestLag = 0;
  let bestCorr = -Infinity;
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    const start = anchor + lag;
    if (start < 0 || start + window > n) continue;
    let dot = 0;
    let eRef = 0;
    let eTake = 0;
    for (let i = 0; i < window; i += 2) {
      const a = ref[anchor + i];
      const b = tk[start + i];
      dot += a * b;
      eRef += a * a;
      eTake += b * b;
    }
    const corr = dot / (Math.sqrt(eRef * eTake) + 1e-9);
    if (corr > bestCorr) { bestCorr = corr; bestLag = lag; }
  }
  return { lagSamples: bestLag, correlation: Number.isFinite(bestCorr) ? bestCorr : 0 };
}

/** Shifts/slices a take so it lines up with the reference by lagSamples. */
export function shiftChannels(channels, lagSamples) {
  if (!lagSamples) return channels.map((c) => c.slice());
  return channels.map((ch) => {
    const out = new Float32Array(ch.length);
    const offset = Math.max(0, lagSamples);
    const n = ch.length - Math.abs(lagSamples);
    for (let i = 0; i < n; i++) out[i + offset] = ch[i + Math.max(0, -lagSamples)];
    return out;
  });
}

/**
 * Pitch-contour + segment analysis (ARA-style structure): per-frame f0 by
 * autocorrelation plus voiced segments, stored with the project.
 */
export function analyzeAra(channels, sampleRate, { hop = 512, minHz = 60, maxHz = 1100 } = {}) {
  const mono = channels[0];
  const n = mono.length;
  const frame = Math.max(1024, hop * 4);
  const frames = [];
  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxLag = Math.min(Math.floor(frame / 2), Math.ceil(sampleRate / minHz));
  for (let start = 0; start + frame <= n; start += hop) {
    let energy = 0;
    for (let i = 0; i < frame; i++) energy += mono[start + i] * mono[start + i];
    const rms = Math.sqrt(energy / frame);
    let bestLag = 0;
    let bestScore = 0;
    let firstStrongLag = 0;
    if (rms > 1e-4) {
      for (let lag = minLag; lag <= maxLag; lag++) {
        let sum = 0;
        let e = 0;
        for (let i = 0; i + lag < frame; i += 2) {
          sum += mono[start + i] * mono[start + i + lag];
          e += mono[start + i] * mono[start + i];
        }
        const score = sum / (e + 1e-9);
        if (score > bestScore) { bestScore = score; bestLag = lag; }
      }
      // prefer the shortest lag that is nearly as strong (avoids octave jumps)
      for (let lag = minLag; lag <= bestLag; lag++) {
        let sum = 0;
        let e = 0;
        for (let i = 0; i + lag < frame; i += 2) {
          sum += mono[start + i] * mono[start + i + lag];
          e += mono[start + i] * mono[start + i];
        }
        const score = sum / (e + 1e-9);
        if (score >= bestScore * 0.95) { firstStrongLag = lag; break; }
      }
      if (firstStrongLag > 0) bestLag = firstStrongLag;
    }
    frames.push({
      tickSample: start,
      rms,
      hz: bestScore > 0.45 && bestLag > 0 ? sampleRate / bestLag : 0,
      confidence: Math.max(0, Math.min(1, bestScore)),
    });
  }
  const segments = [];
  let current = null;
  for (const frame of frames) {
    if (frame.hz > 0) {
      if (!current || Math.abs(Math.log2(frame.hz / current.hz)) > 0.25) {
        if (current) segments.push(current);
        current = { start: frame.tickSample, end: frame.tickSample + hop, hz: frame.hz, frames: 1 };
      } else {
        current.end = frame.tickSample + hop;
        current.hz = (current.hz * current.frames + frame.hz) / (current.frames + 1);
        current.frames += 1;
      }
    } else if (current) {
      segments.push(current);
      current = null;
    }
  }
  if (current) segments.push(current);
  const rounded = segments
    .filter((s) => s.end - s.start >= hop)
    .map((s) => ({ start: s.start, end: s.end, hz: Math.round(s.hz * 10) / 10, cents: 0 }));
  return { frames: frames.length, segments: rounded, created: Date.now() };
}
