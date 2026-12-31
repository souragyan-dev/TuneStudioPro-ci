// Built-in analyzer plugins — metering only, unity gain (1:1): they never touch
// the audio. The view feeds them the engine's live meter messages and/or the
// offline mix analysis, and they keep the running max / history / LRA state.
//
//   Tune PAZ    — spectrum + peak + RMS + balance + correlation analyzer
//   Tune LM-2   — loudness meter (LUFS-M/S/I, true peak, max holds), 1:1
//   Tune WLM    — stereo broadcast loudness meter with target and history

import { loudnessRange } from './mastering.js';

export const WLM_TARGETS = [
  { id: 'streaming', label: 'Streaming −14 LUFS', target: -14, tolerance: 1 },
  { id: 'podcast', label: 'Podcast −16 LUFS', target: -16, tolerance: 1 },
  { id: 'ebu', label: 'EBU R128 −23 LUFS', target: -23, tolerance: 0.5 },
  { id: 'cinema', label: 'Cinema −24 LUFS', target: -24, tolerance: 1 },
  { id: 'master', label: 'Mastered −9 LUFS', target: -9, tolerance: 1 },
];

export class AnalyzerMeter {
  constructor(name = 'meter') {
    this.name = name;
    this.reset();
  }

  reset() {
    this.lufsM = -Infinity;
    this.lufsS = -Infinity;
    this.lufsI = -Infinity;
    this.truePeak = 0;
    this.maxTruePeak = 0;
    this.peakL = 0;
    this.peakR = 0;
    this.rmsL = 0;
    this.rmsR = 0;
    this.maxMomentary = -Infinity;
    this.maxShortTerm = -Infinity;
    this.history = [];
    this.correlation = NaN;
    this.startedAt = 0;
    this.lastPoint = 0;
    this.offlineLra = 0;
  }

  /** Feeds one live meter message from the audio engine (browser or native). */
  updateLive(meters, now) {
    if (!meters) return;
    if (!this.startedAt) this.startedAt = now;
    if (Number.isFinite(meters.lufsM)) {
      this.lufsM = meters.lufsM;
      if (meters.lufsM > this.maxMomentary) this.maxMomentary = meters.lufsM;
    }
    if (Number.isFinite(meters.lufsS)) {
      this.lufsS = meters.lufsS;
      if (meters.lufsS > this.maxShortTerm) this.maxShortTerm = meters.lufsS;
      if (now - this.lastPoint >= 250) {
        this.history.push({ t: (now - this.startedAt) / 1000, s: meters.lufsS });
        if (this.history.length > 720) this.history.shift();
        this.lastPoint = now;
      }
    }
    if (Number.isFinite(meters.lufsI)) this.lufsI = meters.lufsI;
    if (Number.isFinite(meters.truePeak) && meters.truePeak > 0) {
      this.truePeak = meters.truePeak;
      if (meters.truePeak > this.maxTruePeak) this.maxTruePeak = meters.truePeak;
    }
    const l = meters.masterPeakL || 0;
    const r = meters.masterPeakR || 0;
    this.peakL = Math.max(l, this.peakL * 0.9);
    this.peakR = Math.max(r, this.peakR * 0.9);
    this.rmsL = Math.max(l * 0.45, this.rmsL * 0.95);
    this.rmsR = Math.max(r * 0.45, this.rmsR * 0.95);
  }

  /** Seeds the state from an offline analysis of the whole mix. */
  updateFromAnalysis(result) {
    if (!result) return;
    this.lufsI = result.lufsI;
    this.offlineLra = result.loudnessRange || 0;
    this.correlation = result.correlation;
    if (Number.isFinite(result.truePeakDb)) {
      const linear = Math.pow(10, result.truePeakDb / 20);
      this.truePeak = Math.max(this.truePeak, linear);
      this.maxTruePeak = Math.max(this.maxTruePeak, linear);
    }
    const peak = Math.pow(10, (result.samplePeakDb ?? -120) / 20);
    this.peakL = Math.max(this.peakL, peak);
    this.peakR = Math.max(this.peakR, peak);
    this.rmsL = Math.max(this.rmsL, peak * 0.45);
    this.rmsR = Math.max(this.rmsR, peak * 0.45);
    if (result.history?.length) {
      this.history = result.history.map((point) => ({ t: point.t, s: point.lufs }));
      let maxS = -Infinity;
      for (const point of this.history) if (point.s > maxS) maxS = point.s;
      if (Number.isFinite(maxS)) this.maxShortTerm = Math.max(this.maxShortTerm, maxS);
      let maxM = -Infinity;
      for (let i = 1; i < this.history.length; i++) {
        if (this.history[i].s > maxM) maxM = this.history[i].s;
      }
      if (Number.isFinite(maxM) && !Number.isFinite(this.maxMomentary)) this.maxMomentary = maxM;
    }
  }

  get truePeakDb() {
    return this.truePeak > 0 ? 20 * Math.log10(this.truePeak) : -Infinity;
  }

  get maxTruePeakDb() {
    return this.maxTruePeak > 0 ? 20 * Math.log10(this.maxTruePeak) : -Infinity;
  }

  get lra() {
    const fromHistory = loudnessRange(this.history.map((point) => ({ t: point.t, lufs: point.s })));
    return fromHistory > 0 ? fromHistory : this.offlineLra;
  }

  get peakDbL() { return this.peakL > 0 ? 20 * Math.log10(this.peakL) : -Infinity; }
  get peakDbR() { return this.peakR > 0 ? 20 * Math.log10(this.peakR) : -Infinity; }
  get rmsDbL() { return this.rmsL > 0 ? 20 * Math.log10(this.rmsL) : -Infinity; }
  get rmsDbR() { return this.rmsR > 0 ? 20 * Math.log10(this.rmsR) : -Infinity; }

  /** Stereo balance in dB: negative = left heavier, positive = right heavier. */
  get balanceDb() {
    const total = this.rmsL + this.rmsR;
    if (total < 1e-7) return 0;
    return 20 * Math.log10((this.rmsR + 1e-7) / (this.rmsL + 1e-7));
  }

  resetPeaks() {
    this.maxMomentary = Number.isFinite(this.lufsM) ? this.lufsM : -Infinity;
    this.maxShortTerm = Number.isFinite(this.lufsS) ? this.lufsS : -Infinity;
    this.maxTruePeak = this.truePeak;
    this.history = [];
    this.startedAt = 0;
    this.lastPoint = 0;
  }
}

/** Loudness compliance check against a broadcast / streaming target. */
export function targetStatus(integrated, target, tolerance) {
  if (!Number.isFinite(integrated)) return { ok: false, delta: NaN };
  const delta = target - integrated;
  return { ok: Math.abs(delta) <= tolerance, delta };
}
