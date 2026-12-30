// Session templates and the local template library. Each template builds a
// complete session layout (tracks, routing, tempo, loop) ready to work in.

import { createProject, createTrack, TICKS_PER_QUARTER } from './store.js';

function audioTrack(index, name, volumeDb = 0, pan = 0, reverb = 0) {
  const track = createTrack(index, name);
  track.kind = 'audio';
  track.volumeDb = volumeDb;
  track.pan = pan;
  track.sends = { reverb };
  return track;
}

function instrumentTrack(index, name, wave = 'tri', volumeDb = -3, pan = 0, reverb = 0) {
  const track = createTrack(index, name);
  track.kind = 'instrument';
  track.volumeDb = volumeDb;
  track.pan = pan;
  track.sends = { reverb };
  track.instrument = { type: 'synth', wave, attack: 0.01, sustain: 0.65, release: 0.3, detune: 0.004, level: 0.18 };
  track.notes = [];
  return track;
}

function withTracks(project, tracks) {
  project.tracks = tracks;
  return project;
}

export const TEMPLATES = [
  {
    id: 'empty',
    name: 'Empty session',
    description: 'One audio track and a 120 BPM click-ready timeline.',
    build(project) {
      return withTracks(project, [audioTrack(0, 'Track 1')]);
    },
  },
  {
    id: 'recording',
    name: 'Multitrack recording',
    description: '8-track band recording: drums, bass, guitars, keys, lead and backing vocals.',
    build(project) {
      project.tempo.bpm = 110;
      return withTracks(project, [
        audioTrack(0, 'Kick', -3),
        audioTrack(1, 'Snare', -4),
        audioTrack(2, 'OH L', -6, -0.5),
        audioTrack(3, 'OH R', -6, 0.5),
        audioTrack(4, 'Bass DI', -4),
        audioTrack(5, 'Guitar L', -6, -0.6, 0.08),
        audioTrack(6, 'Guitar R', -6, 0.6, 0.08),
        audioTrack(7, 'Lead Vocal', -2, 0, 0.22),
      ]);
    },
  },
  {
    id: 'production',
    name: 'Music production',
    description: 'Beat making: drum program, sub bass, keys, pad, lead synth and a vocal bus.',
    build(project) {
      project.tempo.bpm = 120;
      project.loop = { enabled: true, startTicks: 0, endTicks: 8 * TICKS_PER_QUARTER };
      return withTracks(project, [
        instrumentTrack(0, 'Drums (program)', 'saw', -4),
        instrumentTrack(1, 'Sub Bass', 'tri', -4),
        instrumentTrack(2, 'Keys', 'tri', -7, -0.15, 0.12),
        instrumentTrack(3, 'Pad', 'sine', -11, 0.2, 0.35),
        instrumentTrack(4, 'Lead Synth', 'saw', -8, 0, 0.2),
        audioTrack(5, 'Vocal', -2, 0, 0.15),
      ]);
    },
  },
  {
    id: 'mix',
    name: 'Mix session',
    description: 'Stem mix layout: drums, bass, instruments, vocals, FX returns, limiter armed on the master.',
    build(project) {
      project.master = { ...project.master, limiter: true, volumeDb: -0.5 };
      return withTracks(project, [
        audioTrack(0, 'Drums', -2),
        audioTrack(1, 'Bass', -3),
        audioTrack(2, 'Instruments', -5),
        audioTrack(3, 'Vocals', -1, 0, 0.18),
        audioTrack(4, 'FX', -8, 0, 0.3),
      ]);
    },
  },
  {
    id: 'mastering',
    name: 'Mastering',
    description: 'Two-track master: source, reference track, limiter and metering.',
    build(project) {
      project.master = { ...project.master, limiter: true, volumeDb: -0.3 };
      return withTracks(project, [
        audioTrack(0, 'Master In', 0),
        audioTrack(1, 'Reference', -6),
      ]);
    },
  },
  {
    id: 'voice',
    name: 'Voice-over / podcast',
    description: 'Host and guest microphones, music bed, stingers and SFX.',
    build(project) {
      return withTracks(project, [
        audioTrack(0, 'Host', -2, 0, 0.05),
        audioTrack(1, 'Guest', -2, 0, 0.05),
        audioTrack(2, 'Music Bed', -14, 0, 0.1),
        audioTrack(3, 'SFX', -8),
      ]);
    },
  },
  {
    id: 'post',
    name: 'Film / post-production',
    description: 'Dialogue, ADR, Foley, SFX, Ambience and Score stems with a 25 fps picture offset.',
    build(project) {
      project.video = { name: '', offsetSeconds: 0 };
      project.adr = [];
      return withTracks(project, [
        audioTrack(0, 'Dialogue', -2),
        audioTrack(1, 'ADR', -2),
        audioTrack(2, 'Foley', -6),
        audioTrack(3, 'SFX', -5),
        audioTrack(4, 'Ambience', -12, 0, 0.2),
        audioTrack(5, 'Score', -6, 0, 0.25),
      ]);
    },
  },
  {
    id: 'live',
    name: 'Live multitrack',
    description: '16-input live capture layout with audience microphones.',
    build(project) {
      const names = ['Kick', 'Snare', 'Hi-Hat', 'Rack Tom', 'Floor Tom', 'OH L', 'OH R', 'Bass', 'Gtr 1', 'Gtr 2', 'Keys L', 'Keys R', 'Lead Vox', 'BGV 1', 'BGV 2', 'Audience'];
      return withTracks(project, names.map((name, index) => audioTrack(index, name, -6, 0, name.startsWith('Audience') ? 0.2 : 0.08)));
    },
  },
];

export function getTemplate(id) {
  return TEMPLATES.find((template) => template.id === id) || TEMPLATES[0];
}

/** Replaces the current project with a fresh one built from a template. */
export function applyTemplate(store, templateId, name = null) {
  const template = getTemplate(templateId);
  const project = createProject(name || template.name);
  template.build(project);
  store.replaceProject(project, `New session · ${template.name}`);
  return project;
}
