// Tune Studio Pro — project model, undo tree and application store.
// The JSON shape mirrors engine/include/tune/model/Project.h (schemaVersion 1);
// the fields the web UI adds (color, armed, fades, automation, sends) are
// additive and ignored by the native reader.

export const TICKS_PER_QUARTER = 960;
export const SCHEMA_VERSION = 1;

export const TRACK_COLORS = [
  // Interleaved hues so consecutive tracks (and their mixer bands) stay distinct,
  // the way Fender Studio Pro / Studio One assign track colours by default.
  '#c98a4b', '#5a9bc9', '#7fb86e', '#c96a5f',
  '#a48ad1', '#d2b04a', '#4fa79c', '#c47fa8',
  '#d67e5b', '#6f8fd6', '#97b25a', '#b9546f',
  '#56b3c9', '#bb7a3a', '#8b78c9', '#4f9d6e',
  '#d65a77', '#3f8fc2', '#c9a23f', '#7a8f9e',
  '#a86a4a', '#6fbfa8', '#b04a6e', '#8e77b5',
];

let idCounter = 0;
export function newId(prefix = 'id') {
  idCounter += 1;
  const rnd = Math.floor(Math.random() * 0xffffff).toString(36);
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}-${rnd}`;
}

export function ticksToSamples(ticks, bpm, sampleRate) {
  return Math.round((ticks * sampleRate * 60) / (bpm * TICKS_PER_QUARTER));
}

export function samplesToTicks(samples, bpm, sampleRate) {
  return Math.round((samples * bpm * TICKS_PER_QUARTER) / (sampleRate * 60));
}

export function createProject(name = 'Untitled') {
  return {
    schemaVersion: SCHEMA_VERSION,
    name,
    sampleRate: 48000,
    tempo: { bpm: 120, timeNumerator: 4, timeDenominator: 4 },
    loop: { enabled: false, startTicks: 0, endTicks: 4 * TICKS_PER_QUARTER },
    master: { volumeDb: 0, reverbReturnDb: -8, limiter: false, ceilingDb: -0.3, dither: true },
    tuning: { system: '12tet', name: '12-TET (standard)', referenceHz: 440, bendRange: 2, offsets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    metadata: { title: '', artist: '', album: '', year: '', comment: '', isrc: '' },
    media: [],
    tracks: [],
    io: {
      inputs: [
        { id: 'in1', name: 'Input 1' },
        { id: 'in2', name: 'Input 2' },
      ],
      outputs: [
        { id: 'out1', name: 'Main L/R' },
        { id: 'out2', name: 'Phones' },
      ],
      masterOutput: 'out1',
    },
    chords: [],
    analysis: null,
    transcriptions: {},
    adr: [],
    video: { name: '', offsetSeconds: 0, fps: 25 },
    markers: [],
  };
}

export function createTrack(index = 0, name = null) {
  return {
    id: newId('trk'),
    name: name || `Track ${index + 1}`,
    kind: 'audio',
    color: TRACK_COLORS[index % TRACK_COLORS.length],
    icon: null,
    volumeDb: 0,
    pan: 0,
    inputGainDb: 0,
    phaseInvert: false,
    input: 'in1',
    hpfHz: 0,
    mute: false,
    solo: false,
    armed: false,
    outputBus: null,
    vcaId: null,
    delayMs: 0,
    sidechainId: null,
    clips: [],
    inserts: [],
    sends: { reverb: 0, preFader: false },
    automation: {
      volume: { mode: 'read', points: [] },
      pan: { mode: 'read', points: [] },
    },
  };
}

export function createClip(fields = {}) {
  return {
    id: newId('clip'),
    name: fields.name || 'Clip',
    source: fields.source || '',
    startTicks: Math.max(0, Math.round(fields.startTicks ?? 0)),
    lengthTicks: Math.max(1, Math.round(fields.lengthTicks ?? TICKS_PER_QUARTER * 4)),
    offsetTicks: Math.max(0, Math.round(fields.offsetTicks ?? 0)),
    gain: fields.gain ?? 1,
    fadeInTicks: fields.fadeInTicks ?? 0,
    fadeOutTicks: fields.fadeOutTicks ?? 0,
  };
}

export function barTicks(project) {
  const { timeNumerator, timeDenominator } = project.tempo;
  return Math.round(TICKS_PER_QUARTER * 4 * timeNumerator / timeDenominator);
}

export function projectEndTicks(project) {
  let end = 0;
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      end = Math.max(end, clip.startTicks + clip.lengthTicks);
    }
    for (const note of track.notes || []) {
      end = Math.max(end, note.tick + note.lengthTicks);
    }
    for (const lane of Object.values(track.automation || {})) {
      for (const p of lane.points || []) end = Math.max(end, p.tick);
    }
  }
  return end;
}

export function formatTime(seconds) {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${String(m).padStart(2, '0')}:${rest.toFixed(2).padStart(5, '0')}`;
}

export function formatBars(ticks, project) {
  const bar = barTicks(project);
  const b = Math.floor(ticks / bar) + 1;
  const rem = ticks - (b - 1) * bar;
  const beat = Math.floor(rem / TICKS_PER_QUARTER) + 1;
  const sub = Math.floor(((rem % TICKS_PER_QUARTER) / TICKS_PER_QUARTER) * 100);
  return `${String(b).padStart(2, '0')}.${beat}.${String(sub).padStart(2, '0')}`;
}

// ── undo tree ────────────────────────────────────────────────────────────
export class UndoTree {
  constructor(initial, label = 'New project') {
    this.nodes = [{ id: 0, parent: -1, label, state: initial, children: [] }];
    this.currentId = 0;
  }

  get current() {
    return this.nodes[this.currentId].state;
  }

  commit(label, state) {
    const id = this.nodes.length;
    const parent = this.currentId;
    this.nodes.push({ id, parent, label, state, children: [] });
    this.nodes[parent].children.push(id);
    this.currentId = id;
    return id;
  }

  canUndo() { return this.nodes[this.currentId].parent >= 0; }
  canRedo() { return this.nodes[this.currentId].children.length > 0; }

  undo() {
    const parent = this.nodes[this.currentId].parent;
    if (parent < 0) return false;
    this.currentId = parent;
    return true;
  }

  redo() {
    const children = this.nodes[this.currentId].children;
    if (!children.length) return false;
    this.currentId = children[children.length - 1];
    return true;
  }

  jumpTo(id) {
    if (id < 0 || id >= this.nodes.length) return false;
    this.currentId = id;
    return true;
  }
}

// ── store ────────────────────────────────────────────────────────────────
export class Store {
  constructor() {
    this.project = createProject();
    this.undoTree = new UndoTree(this.project, 'New project');
    this.listeners = new Map();
    this.selection = { clipIds: [], trackId: null, trackIds: [], insertIndex: null };
    this.view = 'arrange';
    this.panels = { browser: true, inspector: true, editor: true };
    this.editorTab = 'clip';
    this.snap = 'bar';
    this.pxPerBeat = 30;
    this.transport = { playing: false, paused: false, recording: false, positionSample: 0 };
    this.record = {
      countIn: false,
      monitor: false,
      punch: false,
      punchStartTicks: 0,
      punchEndTicks: 0,
    };
    this.cpu = 0;
    this.dirty = false;
    this.automationLane = null;
  }

  on(topic, fn) {
    if (!this.listeners.has(topic)) this.listeners.set(topic, new Set());
    this.listeners.get(topic).add(fn);
    return () => this.listeners.get(topic).delete(fn);
  }

  emit(topic, payload) {
    const set = this.listeners.get(topic);
    if (set) for (const fn of [...set]) fn(payload);
  }

  /** Applies an edit as a new undo-tree state. */
  do(label, mutator) {
    const draft = structuredClone(this.project);
    mutator(draft);
    this.undoTree.commit(label, draft);
    this.project = draft;
    this.dirty = true;
    this.emit('project', { label });
  }

  /** Replaces the whole project (open/new) and resets the history. */
  replaceProject(project, label = 'Open project') {
    this.project = project;
    this.undoTree = new UndoTree(project, label);
    this.selection = { clipIds: [], trackId: project.tracks[0]?.id ?? null, trackIds: project.tracks[0] ? [project.tracks[0].id] : [], insertIndex: null };
    this.transport.positionSample = 0;
    this.dirty = false;
    this.emit('project', { label });
    this.emit('selection');
  }

  undo() {
    if (!this.undoTree.undo()) return false;
    this.project = this.undoTree.current;
    this.pruneSelection();
    this.emit('project', { label: 'Undo' });
    return true;
  }

  redo() {
    if (!this.undoTree.redo()) return false;
    this.project = this.undoTree.current;
    this.pruneSelection();
    this.emit('project', { label: 'Redo' });
    return true;
  }

  jumpTo(id) {
    if (!this.undoTree.jumpTo(id)) return false;
    this.project = this.undoTree.current;
    this.pruneSelection();
    this.emit('project', { label: 'History' });
    return true;
  }

  pruneSelection() {
    const clips = new Set();
    for (const t of this.project.tracks) for (const c of t.clips) clips.add(c.id);
    this.selection.clipIds = this.selection.clipIds.filter((id) => clips.has(id));
    const trackIds = new Set(this.project.tracks.map((t) => t.id));
    this.selection.trackIds = (this.selection.trackIds || []).filter((id) => trackIds.has(id));
    if (!trackIds.has(this.selection.trackId)) {
      this.selection.trackId = this.project.tracks[0]?.id ?? null;
    }
    if (this.selection.trackId && !this.selection.trackIds.includes(this.selection.trackId)) {
      this.selection.trackIds = [this.selection.trackId];
    }
    if (!this.selection.trackId) this.selection.trackIds = [];
    this.emit('selection');
  }

  // selection helpers
  selectTrack(trackId, additive = false) {
    if (additive && trackId) {
      const current = this.selection.trackIds || [];
      if (current.includes(trackId)) {
        if (current.length > 1) {
          const next = current.filter((id) => id !== trackId);
          const primary = next.includes(this.selection.trackId) ? this.selection.trackId : next[next.length - 1];
          this.selection = { ...this.selection, trackId: primary, trackIds: next, clipIds: [], insertIndex: null };
        }
      } else {
        this.selection = { ...this.selection, trackId, trackIds: [...current, trackId], clipIds: [], insertIndex: null };
      }
    } else {
      this.selection = { ...this.selection, trackId, trackIds: trackId ? [trackId] : [], clipIds: [], insertIndex: null };
    }
    this.emit('selection');
  }

  isTrackSelected(trackId) {
    return (this.selection.trackIds || []).includes(trackId);
  }

  selectedTracks() {
    const ids = (this.selection.trackIds && this.selection.trackIds.length)
      ? this.selection.trackIds
      : (this.selection.trackId ? [this.selection.trackId] : []);
    return this.project.tracks.filter((t) => ids.includes(t.id));
  }

  selectClips(clipIds, additive = false) {
    const ids = additive ? [...new Set([...this.selection.clipIds, ...clipIds])] : [...clipIds];
    const track = this.findClip(ids[0]);
    const trackId = track ? track.track.id : this.selection.trackId;
    this.selection = {
      clipIds: ids,
      trackId,
      trackIds: trackId ? [trackId] : [],
      insertIndex: null,
    };
    this.emit('selection');
  }

  clearSelection() {
    this.selection = { ...this.selection, clipIds: [] };
    this.emit('selection');
  }

  findClip(clipId) {
    for (const track of this.project.tracks) {
      const clip = track.clips.find((c) => c.id === clipId);
      if (clip) return { track, clip };
    }
    return null;
  }

  findTrack(trackId) {
    return this.project.tracks.find((t) => t.id === trackId) || null;
  }

  get sampleRate() { return this.project.sampleRate; }
  get bpm() { return this.project.tempo.bpm; }

  snapTicks() {
    switch (this.snap) {
      case 'off': return 0;
      case 'bar': return barTicks(this.project);
      case 'beat': return TICKS_PER_QUARTER;
      case 'half': return TICKS_PER_QUARTER / 2;
      case 'quarter': return TICKS_PER_QUARTER / 4;
      default: return barTicks(this.project);
    }
  }

  snapTick(ticks) {
    const grid = this.snapTicks();
    if (!grid) return Math.max(0, Math.round(ticks));
    return Math.max(0, Math.round(ticks / grid) * grid);
  }

  positionTicks() {
    return samplesToTicks(this.transport.positionSample, this.bpm, this.sampleRate);
  }
}
