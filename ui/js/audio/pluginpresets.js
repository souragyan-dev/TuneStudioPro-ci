// Preset library for the internal Tune plugins: factory presets for every
// plugin type plus user presets kept on this device (localStorage).

const STORAGE_KEY = 'tune.insertPresets.v1';

export const FACTORY_PRESETS = {
  eq: [
    { name: 'Flat', params: { lowDb: 0, midDb: 0, highDb: 0 } },
    { name: 'Vocal Air', params: { lowDb: -1, midDb: 0, highDb: 3 } },
    { name: 'Bass Warm', params: { lowDb: 3, midDb: -1, highDb: 0 } },
    { name: 'Telephone', params: { lowDb: -9, midDb: 5, highDb: -9 } },
  ],
  comp: [
    { name: 'Gentle Glue', params: { thresholdDb: -14, ratio: 2, makeupDb: 1 } },
    { name: 'Vocal Comp', params: { thresholdDb: -20, ratio: 4, makeupDb: 3 } },
    { name: 'Drum Smash', params: { thresholdDb: -24, ratio: 8, makeupDb: 4 } },
  ],
  gate: [
    { name: 'Tight', params: { thresholdDb: -32, releaseMs: 80 } },
    { name: 'Soft', params: { thresholdDb: -45, releaseMs: 300 } },
  ],
  tilt: [
    { name: 'Warm', params: { tiltDb: 4 } },
    { name: 'Bright', params: { tiltDb: -4 } },
  ],
  delay: [
    { name: 'Slapback', params: { timeMs: 90, feedback: 0.15, mix: 0.22 } },
    { name: 'Quarter Echo', params: { timeMs: 500, feedback: 0.35, mix: 0.25 } },
    { name: 'Dub', params: { timeMs: 375, feedback: 0.65, mix: 0.4 } },
  ],
  chorus: [
    { name: 'Subtle Wide', params: { rateHz: 0.5, depthMs: 2.5, mix: 0.25 } },
    { name: '80s Chorus', params: { rateHz: 0.8, depthMs: 4.5, mix: 0.5 } },
  ],
  flanger: [
    { name: 'Jet', params: { rateHz: 0.15, depthMs: 3, feedback: 0.75 } },
    { name: 'Slow Sweep', params: { rateHz: 0.08, depthMs: 5, feedback: 0.45 } },
  ],
  distortion: [
    { name: 'Warm Drive', params: { driveDb: 6, tone: 0.6, mix: 1 } },
    { name: 'Crunch', params: { driveDb: 18, tone: 0.7, mix: 1 } },
    { name: 'Fuzz', params: { driveDb: 30, tone: 0.4, mix: 1 } },
  ],
  bitcrusher: [
    { name: '8-bit', params: { bits: 8, downsample: 2, mix: 1 } },
    { name: 'Lo-fi', params: { bits: 5, downsample: 4, mix: 0.8 } },
  ],
  phaser: [
    { name: 'Slow Sweep', params: { rateHz: 0.25, depth: 0.8, mix: 0.5 } },
    { name: 'Vibe', params: { rateHz: 1.2, depth: 0.6, mix: 0.4 } },
  ],
  deesser: [
    { name: 'Vocal Sibilance', params: { freqHz: 6500, thresholdDb: -22, rangeDb: 8 } },
    { name: 'Heavy S', params: { freqHz: 5500, thresholdDb: -26, rangeDb: 14 } },
  ],
  transient: [
    { name: 'Punchy Drums', params: { attackDb: 8, sustainDb: -3 } },
    { name: 'Soft Transients', params: { attackDb: -6, sustainDb: 0 } },
    { name: 'Sustain Boost', params: { attackDb: 0, sustainDb: 5 } },
  ],
  expander: [
    { name: 'Tight Drums', params: { thresholdDb: -36, ratio: 4, releaseMs: 80 } },
    { name: 'Light', params: { thresholdDb: -45, ratio: 2, releaseMs: 200 } },
  ],
  multiband: [
    { name: 'Master Glue', params: { thresholdDb: -16, ratio: 2.5, makeupDb: 1.5 } },
    { name: 'Loud & Tight', params: { thresholdDb: -20, ratio: 4, makeupDb: 3 } },
  ],
  stereodelay: [
    { name: 'Wide Ping-Pong', params: { timeLeftMs: 375, timeRightMs: 500, feedback: 0.45, mix: 0.3 } },
    { name: 'Short Stereo', params: { timeLeftMs: 120, timeRightMs: 180, feedback: 0.25, mix: 0.2 } },
  ],
  plate: [
    { name: 'Vocal Plate', params: { size: 0.6, damp: 0.35, mix: 0.25 } },
    { name: 'Drum Plate', params: { size: 0.35, damp: 0.3, mix: 0.18 } },
    { name: 'Long Plate', params: { size: 0.9, damp: 0.5, mix: 0.35 } },
  ],
  pitchshifter: [
    { name: 'Octave Up', params: { semitones: 12, mix: 0.5 } },
    { name: 'Fifth Harmony', params: { semitones: 7, mix: 0.4 } },
    { name: 'Octave Down', params: { semitones: -12, mix: 0.6 } },
  ],
  dyneq: [
    { name: 'De-harsh 3k', params: { freqHz: 3000, thresholdDb: -24, rangeDb: 8, q: 1.6 } },
    { name: 'Kick Rumble', params: { freqHz: 120, thresholdDb: -18, rangeDb: 10, q: 1.2 } },
    { name: 'Sibilance 7k', params: { freqHz: 7000, thresholdDb: -22, rangeDb: 10, q: 2 } },
  ],
  lineareq: [
    { name: 'Flat', params: { lowDb: 0, midDb: 0, highDb: 0 } },
    { name: 'Master Air', params: { lowDb: 0.5, midDb: 0, highDb: 2 } },
    { name: 'Warm Master', params: { lowDb: 1.5, midDb: 0, highDb: -1 } },
  ],
  spring: [
    { name: 'Guitar Spring', params: { decay: 0.45, tone: 0.55, mix: 0.3 } },
    { name: 'Drip Tank', params: { decay: 0.75, tone: 0.35, mix: 0.4 } },
    { name: 'Bright Spring', params: { decay: 0.5, tone: 0.85, mix: 0.2 } },
  ],
  compo: [
    { name: 'Vocal Leveling', params: { thresholdDb: -20, ratio: 3, makeupDb: 3, attackMs: 15 } },
    { name: 'Bass Opto', params: { thresholdDb: -16, ratio: 4, makeupDb: 2, attackMs: 10 } },
    { name: 'Gentle Glue', params: { thresholdDb: -12, ratio: 2, makeupDb: 1, attackMs: 30 } },
  ],
  compf: [
    { name: 'Drum Smash', params: { thresholdDb: -24, ratio: 8, makeupDb: 4, attackMs: 0.5 } },
    { name: 'Parallel Crush', params: { thresholdDb: -30, ratio: 12, makeupDb: 6, attackMs: 0.2 } },
    { name: 'Bass Snappy', params: { thresholdDb: -18, ratio: 5, makeupDb: 2, attackMs: 2 } },
  ],
  eqa: [
    { name: 'Warm Vocal', params: { lowDb: 2, midDb: -1, highDb: 1.5, drive: 0.25 } },
    { name: 'Tube Bass', params: { lowDb: 3, midDb: -1.5, highDb: 0, drive: 0.4 } },
    { name: 'Master Glue', params: { lowDb: 0.5, midDb: 0, highDb: 0.8, drive: 0.15 } },
  ],
  tapedelay: [
    { name: 'Classic Tape', params: { timeMs: 350, feedback: 0.4, mix: 0.25, wow: 0.3 } },
    { name: 'Dub Tape', params: { timeMs: 500, feedback: 0.65, mix: 0.4, wow: 0.6 } },
    { name: 'Slapback Tape', params: { timeMs: 110, feedback: 0.2, mix: 0.22, wow: 0.15 } },
  ],
  bbdchorus: [
    { name: 'Ensemble Pad', params: { rateHz: 0.6, depthMs: 3.5, mix: 0.5 } },
    { name: '80s Guitar', params: { rateHz: 1.1, depthMs: 5, mix: 0.55 } },
    { name: 'Subtle Thickener', params: { rateHz: 0.4, depthMs: 2, mix: 0.3 } },
  ],
  overdrive: [
    { name: 'Warm Tube', params: { driveDb: 12, tone: 0.65, level: 0.7, mix: 1 } },
    { name: 'Blues Crunch', params: { driveDb: 24, tone: 0.55, level: 0.65, mix: 1 } },
    { name: 'Parallel Warmth', params: { driveDb: 18, tone: 0.5, level: 0.5, mix: 0.4 } },
  ],
  chroma: [
    { name: 'Small Room', params: { size: 0.35, damp: 0.45, mix: 0.2, predelayMs: 8 } },
    { name: 'Concert Hall', params: { size: 0.85, damp: 0.35, mix: 0.32, predelayMs: 35 } },
    { name: 'Ambient Cloud', params: { size: 1, damp: 0.25, mix: 0.45, predelayMs: 60 } },
  ],
};

function loadUser() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const data = raw ? JSON.parse(raw) : {};
    return data && typeof data === 'object' ? data : {};
  } catch (error) {
    return {};
  }
}

function storeUser(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (error) { /* storage unavailable (private mode) */ }
}

/** Factory presets first, then the user's own presets for this plugin type. */
export function getPresets(type) {
  const user = loadUser()[type] || [];
  return [
    ...(FACTORY_PRESETS[type] || []).map((p) => ({ ...p, user: false })),
    ...user.map((p) => ({ ...p, user: true })),
  ];
}

/** Saves (or replaces) a user preset and returns the updated list. */
export function savePreset(type, name, params) {
  const clean = String(name || '').trim().slice(0, 40);
  if (!clean) return getPresets(type);
  const data = loadUser();
  const list = (data[type] || []).filter((p) => p.name !== clean);
  list.push({ name: clean, params: { ...params } });
  data[type] = list;
  storeUser(data);
  return getPresets(type);
}

/** Removes a user preset by name (factory presets cannot be removed). */
export function deletePreset(type, name) {
  const data = loadUser();
  const list = data[type] || [];
  const next = list.filter((p) => p.name !== name);
  if (next.length !== list.length) {
    if (next.length) data[type] = next;
    else delete data[type];
    storeUser(data);
  }
  return getPresets(type);
}
