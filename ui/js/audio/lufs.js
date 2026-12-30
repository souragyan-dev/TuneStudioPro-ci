// Loudness (ITU-R BS.1770 / EBU R128) and true-peak measurement.
// Used by the worklet for live meters and by the exporter for the delivery report.

function kWeightingCoeffs(sampleRate) {
  // Stage 1: high-shelf pre-filter. Stage 2: RLB high-pass. Parameters from BS.1770.
  const f0Shelf = 1681.974450955533;
  const G = 3.999843853973347;
  const Q1 = 0.7071752369554196;
  const K1 = Math.tan((Math.PI * f0Shelf) / sampleRate);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  const a01 = 1 + K1 / Q1 + K1 * K1;
  const shelf = {
    b0: (Vh + (Vb * K1) / Q1 + K1 * K1) / a01,
    b1: (2 * (K1 * K1 - Vh)) / a01,
    b2: (Vh - (Vb * K1) / Q1 + K1 * K1) / a01,
    a1: (2 * (K1 * K1 - 1)) / a01,
    a2: (1 - K1 / Q1 + K1 * K1) / a01,
  };
  const f0Hp = 38.13547087602444;
  const Q2 = 0.5003270373238773;
  const K2 = Math.tan((Math.PI * f0Hp) / sampleRate);
  const a02 = 1 + K2 / Q2 + K2 * K2;
  const hp = {
    b0: 1,
    b1: -2,
    b2: 1,
    a1: (2 * (K2 * K2 - 1)) / a02,
    a2: (1 - K2 / Q2 + K2 * K2) / a02,
  };
  return { shelf, hp };
}

class KFilter {
  constructor(coeffs) {
    this.c = coeffs;
    this.s1 = { z1: 0, z2: 0 };
    this.s2 = { z1: 0, z2: 0 };
  }
  reset() {
    this.s1.z1 = this.s1.z2 = 0;
    this.s2.z1 = this.s2.z2 = 0;
  }
  process(x) {
    const c1 = this.c.shelf;
    const y1 = c1.b0 * x + this.s1.z1;
    this.s1.z1 = c1.b1 * x - c1.a1 * y1 + this.s1.z2;
    this.s1.z2 = c1.b2 * x - c1.a2 * y1;
    const c2 = this.c.hp;
    const y2 = c2.b0 * y1 + this.s2.z1;
    this.s2.z1 = c2.b1 * y1 - c2.a1 * y2 + this.s2.z2;
    this.s2.z2 = c2.b2 * y1 - c2.a2 * y2;
    return y2;
  }
}

function loudnessFromEnergy(energy) {
  return -0.691 + 10 * Math.log10(Math.max(energy, 1e-12));
}

export class LufsMeter {
  constructor(sampleRate = 48000) {
    this.sr = sampleRate;
    this.binSamples = Math.max(1, Math.round(sampleRate * 0.1)); // 100 ms bins
    this.coeffs = kWeightingCoeffs(sampleRate);
    this.reset();
  }

  reset() {
    this.fL = new KFilter(this.coeffs);
    this.fR = new KFilter(this.coeffs);
    this.binL = 0;
    this.binR = 0;
    this.binFill = 0;
    this.bins = [];         // energy (sum of squares L+R) per 100 ms bin
    this.blockEnergies = []; // 400 ms block energies for integrated loudness
    this.blockSkip = 0;
  }

  processBlock(L, R, frames) {
    for (let i = 0; i < frames; i++) {
      const kl = this.fL.process(L[i]);
      const kr = this.fR.process(R ? R[i] : L[i]);
      this.binL += kl * kl;
      this.binR += kr * kr;
      this.binFill++;
      if (this.binFill >= this.binSamples) {
        this.pushBin(this.binL + this.binR);
        this.binL = 0;
        this.binR = 0;
        this.binFill = 0;
      }
    }
  }

  pushBin(energy) {
    this.bins.push(energy);
    if (this.bins.length > 40) this.bins.shift();
    // integrated: 400 ms blocks evaluated every 100 ms
    if (this.bins.length >= 4) {
      const last4 = this.bins.slice(this.bins.length - 4);
      const blockEnergy = (last4.reduce((a, b) => a + b, 0)) / (4 * this.binSamples);
      this.blockEnergies.push(blockEnergy);
      if (this.blockEnergies.length > 4000) this.blockEnergies.shift();
    }
  }

  energyFor(binCount) {
    if (this.bins.length < binCount) return 0;
    const recent = this.bins.slice(this.bins.length - binCount);
    const total = recent.reduce((a, b) => a + b, 0);
    return total / (binCount * this.binSamples);
  }

  /** Momentary loudness (400 ms). Returns -Infinity when not enough data. */
  momentary() {
    if (this.bins.length < 4) return -Infinity;
    return loudnessFromEnergy(this.energyFor(4));
  }

  /** Short-term loudness (3 s). */
  shortTerm() {
    if (this.bins.length < 30) return -Infinity;
    return loudnessFromEnergy(this.energyFor(30));
  }

  /** Integrated loudness with absolute (-70 LUFS) and relative (-10 LU) gating. */
  integrated() {
    const blocks = this.blockEnergies;
    if (blocks.length === 0) return -Infinity;
    const abs = blocks.filter((e) => loudnessFromEnergy(e) > -70);
    if (abs.length === 0) return -Infinity;
    const meanAbs = abs.reduce((a, b) => a + b, 0) / abs.length;
    const relThreshold = loudnessFromEnergy(meanAbs) - 10;
    const rel = abs.filter((e) => loudnessFromEnergy(e) > relThreshold);
    if (rel.length === 0) return -Infinity;
    const meanRel = rel.reduce((a, b) => a + b, 0) / rel.length;
    return loudnessFromEnergy(meanRel);
  }
}

// ── true peak (4x oversampled) ───────────────────────────────────────────
function buildPolyphase(taps = 12, phases = 4) {
  const filters = [];
  for (let p = 0; p < phases; p++) {
    const frac = p / phases;
    const coef = new Float32Array(taps);
    let sum = 0;
    for (let k = 0; k < taps; k++) {
      const x = k - (taps - 1) / 2 - frac;
      const sinc = Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * (k + 0.5)) / taps);
      coef[k] = sinc * window;
      sum += coef[k];
    }
    for (let k = 0; k < taps; k++) coef[k] /= sum;
    filters.push(coef);
  }
  return filters;
}

export class TruePeak {
  constructor(sampleRate = 48000) {
    this.sr = sampleRate;
    this.filters = buildPolyphase(12, 4);
    this.maxL = 0;
    this.maxR = 0;
    this.histL = new Float32Array(16);
    this.histR = new Float32Array(16);
    this.pos = 0;
  }

  reset() {
    this.maxL = 0;
    this.maxR = 0;
    this.histL.fill(0);
    this.histR.fill(0);
  }

  processChannel(hist, value) {
    hist[this.pos] = value;
    let peak = Math.abs(value);
    for (let p = 0; p < this.filters.length; p++) {
      const coef = this.filters[p];
      let acc = 0;
      for (let k = 0; k < coef.length; k++) {
        let idx = this.pos - k;
        if (idx < 0) idx += hist.length;
        acc += coef[k] * hist[idx];
      }
      const a = Math.abs(acc);
      if (a > peak) peak = a;
    }
    return peak;
  }

  process(L, R, frames) {
    for (let i = 0; i < frames; i++) {
      const pl = this.processChannel(this.histL, L[i]);
      const pr = this.processChannel(this.histR, R ? R[i] : L[i]);
      if (pl > this.maxL) this.maxL = pl;
      if (pr > this.maxR) this.maxR = pr;
      this.pos = (this.pos + 1) % this.histL.length;
    }
  }

  consumeMax() {
    const value = Math.max(this.maxL, this.maxR);
    this.maxL = 0;
    this.maxR = 0;
    return value;
  }
}

export function dbFromLinear(v) {
  return v > 0 ? 20 * Math.log10(v) : -Infinity;
}
