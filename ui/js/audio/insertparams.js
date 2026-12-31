// Parameter definitions for the internal Tune plugins: [name, label, min, max,
// default, formatter]. Shared by the plugin window, the automation lane editor
// and the preset library so every one of them agrees on ranges and labels.

import { fmtDb } from '../controls.js';

export const INSERT_PARAM_DEFS = {
  eq: [
    ['lowDb', 'Low 180 Hz', -15, 15, 0, (v) => `${fmtDb(v)} dB`],
    ['midDb', 'Mid 1 kHz', -15, 15, 0, (v) => `${fmtDb(v)} dB`],
    ['highDb', 'High 6.5 kHz', -15, 15, 0, (v) => `${fmtDb(v)} dB`],
  ],
  comp: [
    ['thresholdDb', 'Threshold', -50, 0, -18, (v) => `${fmtDb(v)} dB`],
    ['ratio', 'Ratio', 1, 20, 4, (v) => `${v.toFixed(1)}:1`],
    ['makeupDb', 'Makeup', 0, 24, 0, (v) => `+${v.toFixed(1)} dB`],
    ['attackMs', 'Attack', 0.1, 100, 10, (v) => (v < 1 ? `${v.toFixed(2)} ms` : `${Math.round(v)} ms`)],
  ],
  gate: [
    ['thresholdDb', 'Threshold', -70, 0, -40, (v) => `${fmtDb(v)} dB`],
    ['releaseMs', 'Release', 5, 1000, 150, (v) => `${Math.round(v)} ms`],
    ['holdMs', 'Hold', 0, 500, 0, (v) => `${Math.round(v)} ms`],
  ],
  tilt: [
    ['tiltDb', 'Tilt (bass ↔ treble)', -12, 12, 0, (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`],
  ],
  delay: [
    ['timeMs', 'Time', 1, 2000, 250, (v) => `${Math.round(v)} ms`],
    ['feedback', 'Feedback', 0, 0.95, 0.35, (v) => `${Math.round(v * 100)}%`],
    ['mix', 'Mix', 0, 1, 0.25, (v) => `${Math.round(v * 100)}%`],
    ['tone', 'Tone', 0, 1, 1, (v) => `${Math.round(v * 100)}%`],
  ],
  chorus: [
    ['rateHz', 'Rate', 0.05, 5, 0.8, (v) => `${v.toFixed(2)} Hz`],
    ['depthMs', 'Depth', 0, 10, 3, (v) => `${v.toFixed(1)} ms`],
    ['mix', 'Mix', 0, 1, 0.35, (v) => `${Math.round(v * 100)}%`],
  ],
  flanger: [
    ['rateHz', 'Rate', 0.05, 5, 0.25, (v) => `${v.toFixed(2)} Hz`],
    ['depthMs', 'Depth', 0, 8, 3, (v) => `${v.toFixed(1)} ms`],
    ['feedback', 'Feedback', 0, 0.9, 0.5, (v) => `${Math.round(v * 100)}%`],
  ],
  distortion: [
    ['driveDb', 'Drive', 0, 36, 12, (v) => `+${v.toFixed(1)} dB`],
    ['tone', 'Tone', 0, 1, 0.7, (v) => `${Math.round(v * 100)}%`],
    ['mix', 'Mix', 0, 1, 1, (v) => `${Math.round(v * 100)}%`],
  ],
  bitcrusher: [
    ['bits', 'Bits', 1, 16, 8, (v) => `${Math.round(v)} bit`],
    ['downsample', 'Downsample', 1, 32, 1, (v) => `÷${Math.round(v)}`],
    ['mix', 'Mix', 0, 1, 1, (v) => `${Math.round(v * 100)}%`],
  ],
  phaser: [
    ['rateHz', 'Rate', 0.05, 5, 0.5, (v) => `${v.toFixed(2)} Hz`],
    ['depth', 'Depth', 0, 1, 0.7, (v) => `${Math.round(v * 100)}%`],
    ['mix', 'Mix', 0, 1, 0.5, (v) => `${Math.round(v * 100)}%`],
  ],
  deesser: [
    ['freqHz', 'Freq', 1500, 12000, 6000, (v) => `${(v / 1000).toFixed(1)} kHz`],
    ['thresholdDb', 'Threshold', -40, 0, -18, (v) => `${fmtDb(v)} dB`],
    ['rangeDb', 'Range', 0, 24, 10, (v) => `${Math.round(v)} dB`],
  ],
  transient: [
    ['attackDb', 'Attack', -12, 12, 6, (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`],
    ['sustainDb', 'Sustain', -12, 12, 0, (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`],
  ],
  expander: [
    ['thresholdDb', 'Threshold', -70, 0, -40, (v) => `${fmtDb(v)} dB`],
    ['ratio', 'Ratio', 1, 10, 2, (v) => `${v.toFixed(1)}:1`],
    ['releaseMs', 'Release', 20, 1000, 120, (v) => `${Math.round(v)} ms`],
  ],
  multiband: [
    ['thresholdDb', 'Threshold', -50, 0, -18, (v) => `${fmtDb(v)} dB`],
    ['ratio', 'Ratio', 1, 10, 3, (v) => `${v.toFixed(1)}:1`],
    ['makeupDb', 'Makeup', 0, 12, 0, (v) => `+${v.toFixed(1)} dB`],
  ],
  stereodelay: [
    ['timeLeftMs', 'Left time', 1, 2000, 375, (v) => `${Math.round(v)} ms`],
    ['timeRightMs', 'Right time', 1, 2000, 500, (v) => `${Math.round(v)} ms`],
    ['feedback', 'Feedback', 0, 0.9, 0.4, (v) => `${Math.round(v * 100)}%`],
    ['mix', 'Mix', 0, 1, 0.35, (v) => `${Math.round(v * 100)}%`],
  ],
  plate: [
    ['size', 'Size', 0, 1, 0.5, (v) => `${Math.round(v * 100)}%`],
    ['damp', 'Damp', 0, 1, 0.4, (v) => `${Math.round(v * 100)}%`],
    ['mix', 'Mix', 0, 1, 0.25, (v) => `${Math.round(v * 100)}%`],
  ],
  pitchshifter: [
    ['semitones', 'Semitones', -12, 12, 0, (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} st`],
    ['mix', 'Mix', 0, 1, 1, (v) => `${Math.round(v * 100)}%`],
  ],
  dyneq: [
    ['freqHz', 'Freq', 80, 12000, 2500, (v) => (v >= 1000 ? `${(v / 1000).toFixed(2)} kHz` : `${Math.round(v)} Hz`)],
    ['thresholdDb', 'Threshold', -50, 0, -20, (v) => `${fmtDb(v)} dB`],
    ['rangeDb', 'Range', 0, 18, 8, (v) => `${Math.round(v)} dB`],
    ['q', 'Q', 0.3, 6, 1.4, (v) => v.toFixed(2)],
  ],
  lineareq: [
    ['lowDb', 'Low 180 Hz', -15, 15, 0, (v) => `${fmtDb(v)} dB`],
    ['midDb', 'Mid 1 kHz', -15, 15, 0, (v) => `${fmtDb(v)} dB`],
    ['highDb', 'High 6.5 kHz', -15, 15, 0, (v) => `${fmtDb(v)} dB`],
  ],
  spring: [
    ['decay', 'Decay', 0, 1, 0.5, (v) => `${Math.round(v * 100)}%`],
    ['tone', 'Tone', 0, 1, 0.5, (v) => `${Math.round(v * 100)}%`],
    ['mix', 'Mix', 0, 1, 0.25, (v) => `${Math.round(v * 100)}%`],
  ],
  compo: [
    ['thresholdDb', 'Threshold', -50, 0, -18, (v) => `${fmtDb(v)} dB`],
    ['ratio', 'Ratio', 1, 20, 4, (v) => `${v.toFixed(1)}:1`],
    ['makeupDb', 'Makeup', 0, 24, 2, (v) => `+${v.toFixed(1)} dB`],
    ['attackMs', 'Attack', 0.1, 100, 10, (v) => (v < 1 ? `${v.toFixed(2)} ms` : `${Math.round(v)} ms`)],
  ],
  compf: [
    ['thresholdDb', 'Threshold', -50, 0, -20, (v) => `${fmtDb(v)} dB`],
    ['ratio', 'Ratio', 1, 20, 6, (v) => `${v.toFixed(1)}:1`],
    ['makeupDb', 'Makeup', 0, 24, 2, (v) => `+${v.toFixed(1)} dB`],
    ['attackMs', 'Attack', 0.05, 50, 1, (v) => `${v.toFixed(2)} ms`],
  ],
  eqa: [
    ['lowDb', 'Low 180 Hz', -15, 15, 0, (v) => `${fmtDb(v)} dB`],
    ['midDb', 'Mid 1 kHz', -15, 15, 0, (v) => `${fmtDb(v)} dB`],
    ['highDb', 'High 6.5 kHz', -15, 15, 0, (v) => `${fmtDb(v)} dB`],
    ['drive', 'Drive', 0, 1, 0.2, (v) => `${Math.round(v * 100)}%`],
  ],
  tapedelay: [
    ['timeMs', 'Time', 1, 2000, 300, (v) => `${Math.round(v)} ms`],
    ['feedback', 'Feedback', 0, 0.95, 0.4, (v) => `${Math.round(v * 100)}%`],
    ['mix', 'Mix', 0, 1, 0.25, (v) => `${Math.round(v * 100)}%`],
    ['wow', 'Wow & flutter', 0, 1, 0.3, (v) => `${Math.round(v * 100)}%`],
  ],
  bbdchorus: [
    ['rateHz', 'Rate', 0.05, 6, 0.8, (v) => `${v.toFixed(2)} Hz`],
    ['depthMs', 'Depth', 0, 8, 3, (v) => `${v.toFixed(1)} ms`],
    ['mix', 'Mix', 0, 1, 0.45, (v) => `${Math.round(v * 100)}%`],
  ],
  overdrive: [
    ['driveDb', 'Drive', 0, 36, 18, (v) => `+${v.toFixed(1)} dB`],
    ['tone', 'Tone', 0, 1, 0.6, (v) => `${Math.round(v * 100)}%`],
    ['level', 'Level', 0, 1, 0.7, (v) => `${Math.round(v * 100)}%`],
    ['mix', 'Mix', 0, 1, 1, (v) => `${Math.round(v * 100)}%`],
  ],
  chroma: [
    ['size', 'Size', 0, 1, 0.6, (v) => `${Math.round(v * 100)}%`],
    ['damp', 'Damp', 0, 1, 0.3, (v) => `${Math.round(v * 100)}%`],
    ['mix', 'Mix', 0, 1, 0.25, (v) => `${Math.round(v * 100)}%`],
    ['predelayMs', 'Pre-delay', 0, 200, 20, (v) => `${Math.round(v)} ms`],
  ],
};

/** Looks up one parameter definition by plugin type and parameter name. */
export function insertParamDef(type, paramName) {
  return (INSERT_PARAM_DEFS[type] || []).find(([name]) => name === paramName) || null;
}
