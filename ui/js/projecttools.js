// Project management tools: track versions & groups, markers and arranger
// sections, tempo map, strip silence, freeze/render, groove quantise, missing
// media detection and customisable keyboard shortcuts.

import { TICKS_PER_QUARTER, barTicks, projectEndTicks, createClip, newId } from './store.js';
import { mediaRegistry, registerEntry } from './media.js';
import { findAudioRegions } from './audio/vocal.js';
import { renderMix } from './audio/export.js';

// ── track versions ────────────────────────────────────────────────────────
const VERSION_FIELDS = [
  'name', 'color', 'icon', 'clips', 'notes', 'inserts', 'instrument', 'volumeDb', 'pan',
  'sends', 'automation', 'inputGainDb', 'phaseInvert', 'hpfHz', 'outputBus', 'vcaId', 'sidechainId', 'delayMs',
];

export function saveTrackVersion(store, trackId, name = null) {
  const track = store.findTrack(trackId);
  if (!track) return null;
  const versions = track.versions || [];
  const version = {
    id: newId('ver'),
    name: name || `Version ${versions.length + 1}`,
    at: Date.now(),
    data: Object.fromEntries(VERSION_FIELDS.map((field) => [field, structuredClone(track[field] ?? null)])),
  };
  store.do('Save track version', (draft) => {
    const t = draft.tracks.find((x) => x.id === trackId);
    if (!t) return;
    t.versions = [...(t.versions || []), version];
  });
  return version;
}

export function recallTrackVersion(store, trackId, versionId) {
  store.do('Recall track version', (draft) => {
    const t = draft.tracks.find((x) => x.id === trackId);
    const version = (t?.versions || []).find((v) => v.id === versionId);
    if (!t || !version) return;
    for (const field of VERSION_FIELDS) {
      if (version.data[field] !== undefined && version.data[field] !== null) t[field] = structuredClone(version.data[field]);
    }
  });
}

export function renameTrackVersion(store, trackId, versionId, name) {
  store.do('Rename version', (draft) => {
    const t = draft.tracks.find((x) => x.id === trackId);
    const version = (t?.versions || []).find((v) => v.id === versionId);
    if (version) version.name = String(name || 'Version').slice(0, 40);
  });
}

export function deleteTrackVersion(store, trackId, versionId) {
  store.do('Delete version', (draft) => {
    const t = draft.tracks.find((x) => x.id === trackId);
    if (t?.versions) t.versions = t.versions.filter((v) => v.id !== versionId);
  });
}

// ── track groups ──────────────────────────────────────────────────────────
export function createTrackGroup(store, name, trackIds) {
  const group = { id: newId('grp'), name: name || 'Group', trackIds: [...new Set(trackIds)] };
  store.do('Create track group', (draft) => {
    draft.trackGroups = draft.trackGroups || [];
    draft.trackGroups.push(group);
  });
  return group;
}

/** Applies a value (volumeDb, mute, solo) to every track of a group. */
export function applyGroupValue(store, groupId, field, value) {
  store.do(`Group ${field}`, (draft) => {
    const group = (draft.trackGroups || []).find((g) => g.id === groupId);
    if (!group) return;
    for (const track of draft.tracks) {
      if (group.trackIds.includes(track.id)) track[field] = value;
    }
  });
}

export function removeTrackGroup(store, groupId) {
  store.do('Remove track group', (draft) => {
    draft.trackGroups = (draft.trackGroups || []).filter((g) => g.id !== groupId);
  });
}

// ── markers and arranger sections ─────────────────────────────────────────
export function addMarker(store, tick, name = null) {
  const marker = { id: newId('mk'), name: name || `Marker ${(store.project.markers || []).length + 1}`, tick: Math.max(0, Math.round(tick)) };
  store.do('Add marker', (draft) => {
    draft.markers = [...(draft.markers || []), marker].sort((a, b) => a.tick - b.tick);
  });
  return marker;
}

export function removeMarker(store, markerId) {
  store.do('Remove marker', (draft) => {
    draft.markers = (draft.markers || []).filter((m) => m.id !== markerId);
  });
}

export function addArrangerSection(store, startTicks, endTicks, name = null) {
  const section = {
    id: newId('sec'),
    name: name || `Section ${(store.project.arranger || []).length + 1}`,
    startTicks: Math.max(0, Math.round(startTicks)),
    endTicks: Math.max(1, Math.round(endTicks)),
  };
  store.do('Add arranger section', (draft) => {
    draft.arranger = [...(draft.arranger || []), section].sort((a, b) => a.startTicks - b.startTicks);
  });
  return section;
}

export function removeArrangerSection(store, sectionId) {
  store.do('Remove arranger section', (draft) => {
    draft.arranger = (draft.arranger || []).filter((s) => s.id !== sectionId);
  });
}

// ── tempo map ─────────────────────────────────────────────────────────────
/** Adds (or replaces) a tempo / time-signature change at a tick. */
export function addTempoChange(store, { tick, bpm, numerator, denominator }) {
  const change = {
    id: newId('tempo'),
    tick: Math.max(0, Math.round(tick)),
    bpm: Math.max(20, Math.min(300, Number(bpm) || store.project.tempo.bpm)),
    numerator: Math.max(1, Math.min(16, Number(numerator) || store.project.tempo.timeNumerator)),
    denominator: [1, 2, 4, 8, 16].includes(Number(denominator)) ? Number(denominator) : store.project.tempo.timeDenominator,
  };
  store.do('Tempo change', (draft) => {
    draft.tempoMap = [...(draft.tempoMap || []).filter((c) => c.tick !== change.tick), change].sort((a, b) => a.tick - b.tick);
  });
  return change;
}

export function removeTempoChange(store, tick) {
  store.do('Remove tempo change', (draft) => {
    draft.tempoMap = (draft.tempoMap || []).filter((c) => c.tick !== tick);
  });
}

/** Tempo in effect at a tick according to the tempo map. */
export function tempoAtTick(project, tick) {
  const map = (project.tempoMap || []).filter((c) => c.tick <= tick).sort((a, b) => a.tick - b.tick);
  if (map.length) return map[map.length - 1].bpm;
  return project.tempo.bpm;
}

// ── strip silence ─────────────────────────────────────────────────────────
/**
 * Splits every clip of the track around its silent stretches (threshold dBFS,
 * minimum silence duration): the result is one clip per audible region.
 */
export function stripSilenceTrack(store, trackId, { thresholdDb = -45, minSilenceMs = 250 } = {}) {
  const track = store.findTrack(trackId);
  if (!track) return 0;
  const project = store.project;
  const bpm = project.tempo.bpm;
  const ticksPerSample = (bpm * TICKS_PER_QUARTER) / (project.sampleRate * 60);
  let created = 0;
  const newClipsByTrack = [];
  for (const clip of track.clips) {
    const entry = mediaRegistry.get(clip.source);
    if (!entry) { newClipsByTrack.push(clip); continue; }
    const regions = findAudioRegions(entry.channels, entry.sampleRate, { thresholdDb, minSilenceMs });
    const clipStartSample = Math.round(clip.offsetTicks / ticksPerSample);
    const clipEndSample = clipStartSample + Math.round(clip.lengthTicks / ticksPerSample);
    const inside = regions
      .map((r) => ({ start: Math.max(r.start, clipStartSample), end: Math.min(r.end, clipEndSample) }))
      .filter((r) => r.end - r.start > entry.sampleRate * 0.02);
    if (inside.length <= 1 && inside.length === 1 && inside[0].start === clipStartSample && inside[0].end === clipEndSample) {
      newClipsByTrack.push(clip);
      continue;
    }
    for (const region of inside) {
      const delta = region.start - clipStartSample;
      newClipsByTrack.push({
        ...clip,
        id: newId('clip'),
        startTicks: clip.startTicks + Math.round(delta * ticksPerSample),
        offsetTicks: clip.offsetTicks + Math.round(delta * ticksPerSample),
        lengthTicks: Math.max(30, Math.round((region.end - region.start) * ticksPerSample)),
      });
      created += 1;
    }
  }
  if (created) {
    store.do('Strip silence', (draft) => {
      const t = draft.tracks.find((x) => x.id === trackId);
      if (t) t.clips = newClipsByTrack;
    });
  }
  return created;
}

// ── freeze / render track ─────────────────────────────────────────────────
/** Renders the track (through its inserts) to one audio clip and bypasses the inserts. */
export async function freezeTrack(store, trackId) {
  const track = store.findTrack(trackId);
  if (!track || track.frozen) return null;
  const project = store.project;
  const endTicks = Math.max(barTicks(project), projectEndTicks(project));
  const temp = structuredClone(project);
  temp.master = { ...temp.master, volumeDb: 0, limiter: false };
  temp.tracks = [structuredClone(track)];
  const solo = temp.tracks[0];
  solo.mute = false;
  solo.solo = false;
  solo.volumeDb = 0;
  solo.pan = 0;
  solo.outputBus = null;
  solo.vcaId = null;
  solo.delayMs = 0;
  solo.automation = { volume: { mode: 'off', points: [] }, pan: { mode: 'off', points: [] } };
  const mix = await renderMix(temp, { range: { startTicks: 0, endTicks }, report: false });
  const id = `frozen:${Date.now().toString(36)}`;
  registerEntry(id, `${track.name} · frozen`, mix.channels, mix.sampleRate, 'file', 'Frozen');
  const backup = {
    clips: structuredClone(track.clips),
    inserts: structuredClone(track.inserts || []),
  };
  store.do('Freeze track', (draft) => {
    const t = draft.tracks.find((x) => x.id === trackId);
    if (!t) return;
    t.frozen = true;
    t.frozenBackup = backup;
    t.clips = [createClip({ name: `${track.name} (frozen)`, source: id, startTicks: 0, lengthTicks: endTicks })];
    t.inserts = (t.inserts || []).map((slot) => ({ ...slot, bypassed: true }));
    draft.media.push({ id, name: `${track.name} · frozen`, kind: 'file', category: 'Frozen' });
  });
  return { id, seconds: mix.seconds };
}

export function unfreezeTrack(store, trackId) {
  store.do('Unfreeze track', (draft) => {
    const t = draft.tracks.find((x) => x.id === trackId);
    if (!t || !t.frozenBackup) return;
    t.clips = t.frozenBackup.clips;
    t.inserts = t.frozenBackup.inserts;
    t.frozen = false;
    delete t.frozenBackup;
  });
}

// ── groove quantise ───────────────────────────────────────────────────────
export const GROOVE_TEMPLATES = [
  { id: 'straight', name: 'Straight (no groove)', offsets: [0, 0, 0, 0] },
  { id: 'swing8', name: 'Swing 8ths', offsets: [0, 40, 0, 40] },
  { id: 'mpc16', name: 'MPC 16ths (54%)', offsets: [0, 0, 0, 35] },
  { id: 'swing16', name: 'Swing 16ths (62%)', offsets: [0, 0, 0, 55] },
  { id: 'laidback', name: 'Laid back', offsets: [8, 4, 8, 4] },
];

/** Moves notes toward the grid with the template's per-step timing offsets. */
export function grooveQuantizeNotes(notes, templateId, strength = 0.75, stepTicks = TICKS_PER_QUARTER / 4) {
  const template = GROOVE_TEMPLATES.find((t) => t.id === templateId) || GROOVE_TEMPLATES[0];
  const step = Math.max(10, Math.round(stepTicks));
  const amount = Math.max(0, Math.min(1, Number(strength)));
  return notes.map((note) => {
    const index = Math.round(note.tick / step);
    const offset = template.offsets[((index % 4) + 4) % 4] || 0;
    const target = Math.max(0, index * step + offset);
    return { ...note, tick: Math.max(0, Math.round(note.tick + (target - note.tick) * amount)) };
  }).sort((a, b) => a.tick - b.tick);
}

// ── project manager: media report ─────────────────────────────────────────
/** Clips whose source is not loaded, plus a summary of the session media. */
export function mediaReport(store) {
  const missing = [];
  let clipCount = 0;
  for (const track of store.project.tracks) {
    for (const clip of track.clips) {
      clipCount += 1;
      if (!mediaRegistry.has(clip.source)) {
        missing.push({ trackId: track.id, trackName: track.name, clipId: clip.id, clipName: clip.name, source: clip.source });
      }
    }
  }
  const media = (store.project.media || []).map((m) => ({
    id: m.id, name: m.name, category: m.category || m.kind, loaded: mediaRegistry.has(m.id),
  }));
  return {
    missing,
    media,
    clipCount,
    tracks: store.project.tracks.length,
    missingCount: missing.length,
    unloadedMedia: media.filter((m) => !m.loaded).length,
  };
}

// ── customisable shortcuts ────────────────────────────────────────────────
const SHORTCUT_KEY = 'tune.shortcuts.v1';

export const DEFAULT_SHORTCUTS = {
  // Transport
  play: 'Space', stop: '.', record: 'r', loop: 'l', loopBar: 'p', start: 'Home', startComma: ',',
  toggleCountIn: 'shift+c', togglePunch: 'mod+alt+c', markerAdd: 'b', markerNext: 'mod+alt+Right', markerPrev: 'mod+alt+Left',
  // Edit
  undo: 'mod+z', redo: 'mod+shift+z', history: 'mod+alt+h', selectAllClips: 'mod+a', deselectAll: 'mod+shift+a',
  copyClips: 'mod+c', cutClips: 'mod+x', pasteClips: 'mod+v', duplicate: 'd', delete: 'Delete', split: 's',
  crossfade: 'x', quantizeNotes: 'q', nudgeLeft: 'alt+Left', nudgeRight: 'alt+Right',
  pitchUp: 'shift+Up', pitchDown: 'shift+Down', pitchOctaveUp: 'mod+shift+Up', pitchOctaveDown: 'mod+shift+Down',
  clipNormalize: 'mod+shift+n', clipDeclick: 'mod+alt+d', clipTrim: 'mod+alt+r', fadeIn: 'shift+i', fadeOut: 'shift+o',
  toggleLanes: 'k', toggleSnap: 'n',
  // Tracks
  addAudioTrack: 't', addInstrumentTrack: 'shift+t', addFolderBus: 'mod+alt+g', addBus: 'mod+alt+b', addFxTrack: 'mod+alt+e',
  addVca: 'mod+alt+v', folderBus: 'mod+alt+f', toggleArm: 'shift+r', deleteTrack: 'mod+shift+Backspace',
  moveTrackUp: 'mod+shift+alt+Up', moveTrackDown: 'mod+shift+alt+Down', renameTrack: 'shift+F2', duplicateTrack: 'mod+shift+d',
  selectTrackAbove: 'alt+Up', selectTrackBelow: 'alt+Down',
  // Mix & inserts
  mute: 'm', solo: 'shift+s', clearSolo: 'mod+alt+s', muteAll: 'mod+alt+m', unmuteAll: 'mod+shift+alt+m',
  sendReverbUp: 'mod+]', sendReverbDown: 'mod+[', sendReverbOff: 'mod+alt+0', toggleSendPre: 'mod+alt+p', toggleAllInserts: 'mod+shift+i',
  'insert:eq': 'mod+shift+e', 'insert:comp': 'mod+shift+c', 'insert:deesser': 'mod+shift+x', 'insert:gate': 'mod+shift+g',
  'insert:delay': 'mod+shift+l', 'insert:tapedelay': 'mod+shift+t', 'insert:plate': 'mod+shift+r', 'insert:chroma': 'mod+shift+b',
  'insert:compo': 'mod+alt+o', 'insert:compf': 'mod+alt+y', 'insert:eqa': 'mod+alt+u',
  // Automation
  toggleAutomation: 'a', automationVolume: 'shift+a', automationPan: 'mod+shift+alt+a', automationSend: 'mod+shift+alt+s',
  automationRead: 'mod+alt+1', automationTouch: 'mod+alt+2', automationLatch: 'mod+alt+3', automationWrite: 'mod+alt+4', automationOff: 'mod+alt+5',
  // View & zoom
  viewArrange: 'F1', toggleEditor: 'F2', mix: 'F3', toggleInspector: 'F4', toggleBrowser: 'F5', viewRouting: 'F6', viewMaster: 'F7', viewAnalysis: 'F8',
  viewMix: 'shift+F3', zoomIn: '+', zoomOut: '-', zoomFit: 'mod+shift+f', secondScreen: 'mod+alt+w',
  // File & setup
  save: 'mod+s', openProject: 'mod+o', newProject: 'mod+n', exportMix: 'mod+e', exportStems: 'mod+shift+alt+e', projectManager: 'mod+alt+shift+p',
  audioSettings: 'mod+,', ioSettings: 'mod+alt+i', tuning: 'mod+alt+t', voice: 'mod+k', shortcuts: 'mod+alt+k',
};

export function loadShortcuts() {
  try {
    const raw = localStorage.getItem(SHORTCUT_KEY);
    return { ...DEFAULT_SHORTCUTS, ...(raw ? JSON.parse(raw) : {}) };
  } catch (error) {
    return { ...DEFAULT_SHORTCUTS };
  }
}

export function saveShortcuts(map) {
  try {
    localStorage.setItem(SHORTCUT_KEY, JSON.stringify({ ...DEFAULT_SHORTCUTS, ...map }));
  } catch (error) { /* storage unavailable */ }
}
