// Editing commands. Every change goes through store.do() so that it lands in the
// undo tree with a readable label.

import {
  createTrack, createClip, projectEndTicks, ticksToSamples, newId, barTicks, TICKS_PER_QUARTER,
} from './store.js';
import { mediaRegistry, registerEntry } from './media.js';
import {
  declickChannels, normalizeChannels, stretchChannels, trimSilenceChannels, findAudibleRange, PROCESSES,
} from './audio/processing.js';
import { separateStems, analyzeMedia, transcribeDrums, NOTE_NAMES } from './analysis.js';

export function addTrack(store, name = null, kind = 'audio') {
  const resolvedKind = kind === 'folder' ? 'group' : kind;
  const index = store.project.tracks.length;
  const labels = { bus: 'Bus', fx: 'FX', vca: 'VCA', instrument: 'Instrument', group: 'Folder' };
  const track = createTrack(index, name || (labels[resolvedKind] ? `${labels[resolvedKind]} ${index + 1}` : null));
  track.kind = resolvedKind;
  if (labels[resolvedKind]) {
    track.icon = resolvedKind === 'vca' ? 'fx' : resolvedKind === 'instrument' ? 'synth' : resolvedKind === 'group' ? 'folder' : 'bus';
  }
  if (resolvedKind === 'instrument') {
    track.instrument = { type: 'synth', wave: 'tri', attack: 0.01, sustain: 0.65, release: 0.3, detune: 0.004, level: 0.2 };
    track.notes = [];
  }
  const label = resolvedKind === 'audio' ? 'Add track' : `Add ${resolvedKind === 'instrument' ? 'instrument track' : resolvedKind === 'group' ? 'folder bus' : resolvedKind.toUpperCase()}`;
  store.do(label, (draft) => { draft.tracks.push(track); });
  store.selectTrack(track.id);
  return track;
}

/**
 * Logic-style Summing Stack: wraps the selected tracks in a Folder bus. The
 * folder track is inserted above the first selected track, every selected
 * track is routed to it, and the folder becomes their bus (fader, inserts and
 * metering exactly like a bus track). One undo step.
 */
export function createFolderFromTracks(store, trackIds = null, folderName = null) {
  const project = store.project;
  const requested = trackIds && trackIds.length
    ? trackIds
    : ((store.selection.trackIds && store.selection.trackIds.length) ? store.selection.trackIds : [store.selection.trackId]);
  const wanted = new Set(requested.filter(Boolean));
  const members = project.tracks.filter((t) => wanted.has(t.id) && t.kind !== 'group' && t.kind !== 'vca' && t.kind !== 'bus' && t.kind !== 'fx');
  if (!members.length) return null;

  const existingFolders = project.tracks.filter((t) => t.kind === 'group').length;
  const firstIndex = Math.min(...members.map((t) => project.tracks.indexOf(t)));
  const folder = createTrack(project.tracks.length, folderName || `Folder ${existingFolders + 1}`);
  folder.kind = 'group';
  folder.icon = 'folder';
  folder.color = members[0].color || folder.color;
  const memberIds = new Set(members.map((t) => t.id));
  store.do('Folder tracks into bus', (draft) => {
    draft.tracks.splice(firstIndex, 0, folder);
    for (const track of draft.tracks) {
      if (memberIds.has(track.id)) track.outputBus = folder.id;
    }
  });
  store.selectTrack(folder.id);
  return folder;
}

/**
 * Creates a new bus / FX / folder track and routes the given track into it
 * (Studio One "Add Bus for Selected Track" / "Route to New Bus").
 */
export function addBusForTrack(store, trackId, kind = 'bus') {
  const index = store.project.tracks.length;
  const labels = { bus: 'Bus', fx: 'FX', group: 'Folder' };
  const resolved = kind === 'folder' ? 'group' : kind;
  const bus = createTrack(index, `${labels[resolved] || 'Bus'} ${index + 1}`);
  bus.kind = resolved;
  bus.icon = resolved === 'group' ? 'folder' : 'bus';
  store.do(`Add ${labels[resolved] || 'bus'} and route track`, (draft) => {
    draft.tracks.push(bus);
    const track = draft.tracks.find((t) => t.id === trackId);
    if (track) track.outputBus = bus.id;
  });
  store.selectTrack(bus.id);
  return bus;
}

export function selectAllOnTrack(store, trackId) {
  const track = store.findTrack(trackId);
  if (!track) return 0;
  const ids = track.clips.map((c) => c.id);
  if (ids.length) store.selectClips(ids);
  return ids.length;
}

/** Crops every clip to the loop range (Studio One Edit → Crop to Loop). */
export function cropToLoop(store) {
  const { startTicks, endTicks } = store.project.loop;
  if (endTicks <= startTicks) return 0;
  let changed = 0;
  store.do('Crop to loop', (draft) => {
    for (const track of draft.tracks) {
      const next = [];
      for (const clip of track.clips) {
        const clipStart = clip.startTicks;
        const clipEnd = clip.startTicks + clip.lengthTicks;
        if (clipEnd <= startTicks || clipStart >= endTicks) { changed += 1; continue; }
        const newStart = Math.max(startTicks, clipStart);
        const newEnd = Math.min(endTicks, clipEnd);
        if (newStart !== clipStart || newEnd !== clipEnd) {
          clip.offsetTicks = Math.max(0, (clip.offsetTicks || 0) + (newStart - clipStart));
          clip.startTicks = newStart;
          clip.lengthTicks = Math.max(1, newEnd - newStart);
          changed += 1;
        }
        next.push(clip);
      }
      track.clips = next;
    }
  });
  return changed;
}

/** Inserts empty bars at the playhead by shifting every clip that starts after it. */
export function insertBarsAtPlayhead(store, bars = 1) {
  const bar = barTicks(store.project);
  const tick = store.snapTick(store.positionTicks());
  store.do('Insert silence at playhead', (draft) => {
    for (const track of draft.tracks) {
      for (const clip of track.clips) {
        if (clip.startTicks >= tick) clip.startTicks += bar * bars;
      }
    }
    for (const marker of draft.markers || []) {
      if (marker.tick >= tick) marker.tick += bar * bars;
    }
  });
}

export function deleteTrack(store, trackId) {
  store.do('Delete track', (draft) => {
    draft.tracks = draft.tracks.filter((t) => t.id !== trackId);
  });
  store.pruneSelection();
}

export function moveTrack(store, trackId, direction) {
  store.do(direction < 0 ? 'Move track up' : 'Move track down', (draft) => {
    const index = draft.tracks.findIndex((t) => t.id === trackId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= draft.tracks.length) return;
    const [track] = draft.tracks.splice(index, 1);
    draft.tracks.splice(target, 0, track);
  });
}

export function ensureMediaEntry(store, entry) {
  if (!entry) return;
  if (store.project.media.some((m) => m.id === entry.id)) return;
  store.do('Add media', (draft) => {
    draft.media.push({
      id: entry.id, name: entry.name, kind: entry.kind,
      builtinId: entry.kind === 'builtin' ? entry.id : undefined,
      category: entry.category,
    });
  });
}

export function addClipFromMedia(store, { mediaId, trackId, startTicks, lengthTicks }) {
  const entry = mediaRegistry.get(mediaId);
  if (!entry) return null;
  const project = store.project;
  const bpm = project.tempo.bpm;
  const naturalTicks = Math.round((entry.seconds * bpm * TICKS_PER_QUARTER) / 60);
  const clip = createClip({
    name: entry.name,
    source: mediaId,
    startTicks: store.snapTick(startTicks),
    lengthTicks: lengthTicks ?? naturalTicks,
  });
  let targetTrackId = trackId;
  store.do('Add clip', (draft) => {
    if (!targetTrackId || !draft.tracks.some((t) => t.id === targetTrackId)) {
      const newTrack = createTrack(draft.tracks.length, entry.name);
      draft.tracks.push(newTrack);
      targetTrackId = newTrack.id;
    }
    const track = draft.tracks.find((t) => t.id === targetTrackId);
    track.clips.push(clip);
    if (!draft.media.some((m) => m.id === mediaId)) {
      draft.media.push({
        id: entry.id, name: entry.name, kind: entry.kind,
        builtinId: entry.kind === 'builtin' ? entry.id : undefined,
        category: entry.category,
      });
    }
  });
  store.selectClips([clip.id]);
  if (targetTrackId) store.selectTrack(targetTrackId);
  return clip;
}

export function splitAtPlayhead(store) {
  const tick = store.snapTick(store.positionTicks());
  const ids = store.selection.clipIds;
  const affects = (clip, trackId) => tick > clip.startTicks
    && tick < clip.startTicks + clip.lengthTicks
    && (ids.length === 0 ? trackId === store.selection.trackId : ids.includes(clip.id));

  const any = store.project.tracks.some((track) => track.clips.some((clip) => affects(clip, track.id)));
  if (!any) return false;

  store.do('Split clip', (draft) => {
    for (const track of draft.tracks) {
      const next = [];
      for (const clip of track.clips) {
        if (affects(clip, track.id)) {
          const leftLength = tick - clip.startTicks;
          const right = {
            ...structuredClone(clip),
            id: newId('clip'),
            startTicks: tick,
            lengthTicks: clip.lengthTicks - leftLength,
            offsetTicks: clip.offsetTicks + leftLength,
            fadeInTicks: 0,
          };
          clip.lengthTicks = leftLength;
          clip.fadeOutTicks = Math.min(clip.fadeOutTicks, leftLength);
          next.push(clip, right);
        } else {
          next.push(clip);
        }
      }
      track.clips = next;
    }
  });
  return true;
}

export function deleteSelectedClips(store) {
  const ids = new Set(store.selection.clipIds);
  if (!ids.size) return;
  store.do('Delete clip', (draft) => {
    for (const track of draft.tracks) track.clips = track.clips.filter((c) => !ids.has(c.id));
  });
  store.clearSelection();
}

let clipboard = [];

export function copySelectedClips(store) {
  clipboard = [];
  for (const track of store.project.tracks) {
    for (const clip of track.clips) {
      if (store.selection.clipIds.includes(clip.id)) clipboard.push({ clip: structuredClone(clip), trackId: track.id });
    }
  }
  return clipboard.length;
}

export function pasteClips(store, atTicks = null) {
  if (!clipboard.length) return 0;
  const targetTick = atTicks ?? store.snapTick(store.positionTicks());
  const base = Math.min(...clipboard.map((c) => c.clip.startTicks));
  const newIds = [];
  store.do('Paste clip', (draft) => {
    for (const item of clipboard) {
      let track = draft.tracks.find((t) => t.id === item.trackId) || draft.tracks[draft.tracks.length - 1];
      if (!track) {
        track = createTrack(draft.tracks.length, 'Track');
        draft.tracks.push(track);
      }
      const copy = { ...structuredClone(item.clip), id: newId('clip'), startTicks: Math.max(0, targetTick + (item.clip.startTicks - base)) };
      track.clips.push(copy);
      newIds.push(copy.id);
    }
  });
  store.selectClips(newIds);
  return newIds.length;
}

export function duplicateSelectedClips(store) {
  const ids = store.selection.clipIds;
  if (!ids.length) return;
  const newIds = [];
  store.do('Duplicate clip', (draft) => {
    for (const track of draft.tracks) {
      const copies = [];
      for (const clip of track.clips) {
        if (!ids.includes(clip.id)) continue;
        const copy = { ...structuredClone(clip), id: newId('clip'), startTicks: clip.startTicks + clip.lengthTicks };
        copies.push(copy);
        newIds.push(copy.id);
      }
      track.clips.push(...copies);
    }
  });
  store.selectClips(newIds);
}

export function updateTrack(store, trackId, patch, label = 'Edit track') {
  store.do(label, (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (track) Object.assign(track, patch);
  });
}

export function updateClip(store, clipId, patch, label = 'Edit clip') {
  store.do(label, (draft) => {
    for (const track of draft.tracks) {
      const clip = track.clips.find((c) => c.id === clipId);
      if (clip) { Object.assign(clip, patch); return; }
    }
  });
}

export function updateProject(store, patch, label = 'Edit project') {
  store.do(label, (draft) => { Object.assign(draft, patch); });
}

/**
 * Commits a fader/knob change. When the transport is rolling and the lane is in
 * Touch / Latch / Write mode, the points collected during the drag are written
 * into the automation lane in the same undo step.
 */
export function commitParameter(store, trackId, param, value, points = []) {
  const isVolume = param === 'volume';
  store.do(isVolume ? 'Track volume' : 'Track pan', (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (!track) return;
    if (isVolume) track.volumeDb = value;
    else if (param === 'pan') track.pan = value;
    const lane = track.automation?.[param];
    if (lane && points.length && lane.mode !== 'off' && lane.mode !== 'read') {
      lane.points.push(...points);
      lane.points.sort((a, b) => a.tick - b.tick);
    }
  });
}

export function tickFromSample(store, sample) {
  const { bpm, sampleRate } = { bpm: store.project.tempo.bpm, sampleRate: store.project.sampleRate };
  return Math.max(0, Math.round((sample * bpm * TICKS_PER_QUARTER) / (sampleRate * 60)));
}

export function updateTempo(store, bpm) {
  const value = Math.max(20, Math.min(300, Number(bpm) || 120));
  store.do('Set tempo', (draft) => { draft.tempo.bpm = value; });
}

export function updateTimeSignature(store, numerator, denominator) {
  store.do('Set time signature', (draft) => {
    draft.tempo.timeNumerator = Math.max(1, Math.min(16, Number(numerator) || 4));
    draft.tempo.timeDenominator = [1, 2, 4, 8, 16].includes(Number(denominator)) ? Number(denominator) : 4;
  });
}

export function setLoop(store, patch) {
  store.do('Edit loop', (draft) => { Object.assign(draft.loop, patch); });
}

export function setLoopRangeToBar(store) {
  const bar = barTicks(store.project);
  store.do('Loop to bar', (draft) => { draft.loop.startTicks = 0; draft.loop.endTicks = bar * 4; });
}

// ── inserts and sends ────────────────────────────────────────────────────
export function addInsert(store, trackId, type) {
  const presets = {
    eq: { name: 'Tune EQ', params: { lowDb: 0, midDb: 0, highDb: 0 } },
    comp: { name: 'Tune Comp', params: { thresholdDb: -18, ratio: 4, makeupDb: 0, attackMs: 10 } },
    gate: { name: 'Tune Gate', params: { thresholdDb: -40, releaseMs: 150, holdMs: 0 } },
    tilt: { name: 'Tune Tilt EQ', params: { tiltDb: 0 } },
    delay: { name: 'Tune Delay', params: { timeMs: 250, feedback: 0.35, mix: 0.25, tone: 1 } },
    chorus: { name: 'Tune Chorus', params: { rateHz: 0.8, depthMs: 3, mix: 0.35 } },
    flanger: { name: 'Tune Flanger', params: { rateHz: 0.25, depthMs: 3, feedback: 0.5 } },
    distortion: { name: 'Tune Distortion', params: { driveDb: 12, tone: 0.7, mix: 1 } },
    bitcrusher: { name: 'Tune Bit Crusher', params: { bits: 8, downsample: 1, mix: 1 } },
    phaser: { name: 'Tune Phaser', params: { rateHz: 0.5, depth: 0.7, mix: 0.5 } },
    deesser: { name: 'Tune De-Esser', params: { freqHz: 6000, thresholdDb: -18, rangeDb: 10 } },
    transient: { name: 'Tune Transient', params: { attackDb: 6, sustainDb: 0 } },
    expander: { name: 'Tune Expander', params: { thresholdDb: -40, ratio: 2, releaseMs: 120 } },
    multiband: { name: 'Tune Multiband', params: { thresholdDb: -18, ratio: 3, makeupDb: 0 } },
    stereodelay: { name: 'Tune Stereo Delay', params: { timeLeftMs: 375, timeRightMs: 500, feedback: 0.4, mix: 0.35 } },
    plate: { name: 'Tune Plate', params: { size: 0.5, damp: 0.4, mix: 0.25 } },
    pitchshifter: { name: 'Tune Pitch Shift', params: { semitones: 0, mix: 1 } },
    dyneq: { name: 'Tune Dynamic EQ', params: { freqHz: 2500, thresholdDb: -20, rangeDb: 8, q: 1.4 } },
    lineareq: { name: 'Tune Linear EQ', params: { lowDb: 0, midDb: 0, highDb: 0 } },
    spring: { name: 'Tune Spring', params: { decay: 0.5, tone: 0.5, mix: 0.25 } },
    compo: { name: 'Tune Opto Comp', params: { thresholdDb: -18, ratio: 4, makeupDb: 2, attackMs: 10 } },
    compf: { name: 'Tune FET Comp', params: { thresholdDb: -20, ratio: 6, makeupDb: 2, attackMs: 1 } },
    eqa: { name: 'Tune Tube EQ', params: { lowDb: 0, midDb: 0, highDb: 0, drive: 0.2 } },
    tapedelay: { name: 'Tune Tape Delay', params: { timeMs: 300, feedback: 0.4, mix: 0.25, wow: 0.3 } },
    bbdchorus: { name: 'Tune Analog Chorus', params: { rateHz: 0.8, depthMs: 3, mix: 0.45 } },
    overdrive: { name: 'Tune Tube Drive', params: { driveDb: 18, tone: 0.6, level: 0.7, mix: 1 } },
    chroma: { name: 'Tune Digital Reverb', params: { size: 0.6, damp: 0.3, mix: 0.25, predelayMs: 20 } },
  };
  const preset = presets[type];
  if (!preset) return;
  store.do(`Add ${preset.name}`, (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (!track) return;
    track.inserts.push({ id: newId('ins'), name: preset.name, format: 'internal', type, bypassed: false, latencySamples: 0, params: preset.params });
  });
}

export function addPluginInsert(store, trackId, plugin) {
  store.do(`Add ${plugin.name}`, (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (!track) return;
    track.inserts.push({
      id: newId('ins'),
      name: plugin.name,
      format: plugin.format || 'VST3',
      type: 'plugin',
      pluginId: plugin.pluginId,
      descriptor: plugin.descriptor,
      state: plugin.state || null,
      bypassed: false,
      latencySamples: plugin.latencySamples || 0,
      params: {},
    });
  });
}

export function setInsertLatency(store, insertId, latencySamples) {  let changed = false;
  for (const track of store.project.tracks) {
    const insert = track.inserts.find((i) => i.id === insertId);
    if (insert && insert.latencySamples !== latencySamples) changed = true;
  }
  if (!changed) return;
  store.do('Plugin latency', (draft) => {
    for (const track of draft.tracks) {
      const insert = track.inserts.find((i) => i.id === insertId);
      if (insert) insert.latencySamples = latencySamples;
    }
  });
}

export function setInsertState(store, insertId, state) {
  store.do('Plugin state', (draft) => {
    for (const track of draft.tracks) {
      const insert = track.inserts.find((i) => i.id === insertId);
      if (insert) insert.state = state;
    }
  });
}

export function removeInsert(store, trackId, insertId) {
  store.do('Remove insert', (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (track) track.inserts = track.inserts.filter((i) => i.id !== insertId);
  });
}

export function toggleInsertBypass(store, trackId, insertId) {
  store.do('Bypass insert', (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    const insert = track?.inserts.find((i) => i.id === insertId);
    if (insert) insert.bypassed = !insert.bypassed;
  });
}

/** Routes a sidechain source track into one insert (null = no sidechain for it). */
export function setInsertSidechain(store, trackId, insertId, sourceId) {
  store.do('Insert sidechain', (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    const insert = track?.inserts.find((i) => i.id === insertId);
    if (insert) insert.sidechainId = sourceId || null;
  });
}

export function setInsertParam(store, trackId, insertId, param, value, label = 'Edit insert') {
  store.do(label, (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    const insert = track?.inserts.find((i) => i.id === insertId);
    if (insert) insert.params[param] = value;
  });
}

/** Applies several insert parameters at once (plugin presets). */
export function setInsertParams(store, trackId, insertId, params, label = 'Insert preset') {
  store.do(label, (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    const insert = track?.inserts.find((i) => i.id === insertId);
    if (insert) insert.params = { ...insert.params, ...params };
  });
}

/** Creates (and arms in Read mode) an automation lane for an insert parameter. */
export function armInsertAutomation(store, trackId, insertId, param) {
  store.do('Automate insert parameter', (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (!track) return;
    track.automation = track.automation || {};
    const key = `ins:${insertId}:${param}`;
    if (!track.automation[key]) track.automation[key] = { mode: 'read', points: [] };
    else if (track.automation[key].mode === 'off') track.automation[key].mode = 'read';
  });
}

export function setSend(store, trackId, sendId, value, label = 'Edit send') {
  store.do(label, (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (track) track.sends[sendId] = Math.max(0, Math.min(1, value));
  });
}

// ── automation ───────────────────────────────────────────────────────────
export function setAutomationMode(store, trackId, param, mode) {
  store.do('Automation mode', (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (!track) return;
    track.automation = track.automation || {};
    if (!track.automation[param]) track.automation[param] = { mode, points: [] };
    track.automation[param].mode = mode;
  });
}

export function addAutomationPoint(store, trackId, param, tick, value) {
  store.do('Add automation point', (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (!track) return;
    track.automation = track.automation || {};
    if (!track.automation[param]) track.automation[param] = { mode: 'read', points: [] };
    const lane = track.automation[param];
    lane.points.push({ tick: Math.max(0, Math.round(tick)), value });
    lane.points.sort((a, b) => a.tick - b.tick);
    if (lane.mode === 'off') lane.mode = 'read';
  });
}

export function updateAutomationPoint(store, trackId, param, index, patch) {
  store.do('Edit automation point', (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    const lane = track?.automation?.[param];
    if (!lane || !lane.points[index]) return;
    Object.assign(lane.points[index], patch);
    lane.points[index].tick = Math.max(0, Math.round(lane.points[index].tick));
    lane.points.sort((a, b) => a.tick - b.tick);
  });
}

export function removeAutomationPoint(store, trackId, param, index) {
  store.do('Remove automation point', (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    const lane = track?.automation?.[param];
    if (lane && lane.points[index]) lane.points.splice(index, 1);
  });
}

export function clearAutomation(store, trackId, param) {
  store.do('Clear automation', (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (track?.automation?.[param]) track.automation[param].points = [];
  });
}
export function projectDurationLabel(project) {
  return projectEndTicks(project);
}

export { ticksToSamples };


// ── instrument tracks and MIDI notes ─────────────────────────────────────
export function addInstrumentTrack(store, name = 'Instrument Tune Synth') {
  const index = store.project.tracks.length;
  const track = createTrack(index, name);
  track.kind = 'instrument';
  track.instrument = { type: 'synth', wave: 'saw', attack: 0.01, sustain: 0.7, release: 0.25, detune: 0.005, level: 0.22 };
  track.notes = [];
  store.do('Add instrument track', (draft) => { draft.tracks.push(track); });
  store.selectTrack(track.id);
  return track;
}

export function addSamplerTrack(store, mediaId) {
  const entry = mediaRegistry.get(mediaId);
  if (!entry) return null;
  const index = store.project.tracks.length;
  const track = createTrack(index, `Sampler · ${entry.name}`);
  track.kind = 'instrument';
  track.instrument = { type: 'sampler', source: mediaId, rootPitch: 60, level: 0.9 };
  track.notes = [];
  store.do('Add sampler track', (draft) => {
    draft.tracks.push(track);
    if (!draft.media.some((m) => m.id === entry.id)) {
      draft.media.push({ id: entry.id, name: entry.name, kind: entry.kind, builtinId: entry.kind === 'builtin' ? entry.id : undefined, category: entry.category });
    }
  });
  store.selectTrack(track.id);
  return track;
}

export function createNote(fields = {}) {
  return {
    id: newId('note'),
    pitch: Math.max(0, Math.min(127, Math.round(fields.pitch ?? 60))),
    tick: Math.max(0, Math.round(fields.tick ?? 0)),
    lengthTicks: Math.max(30, Math.round(fields.lengthTicks ?? 240)),
    velocity: Math.max(0.05, Math.min(1, fields.velocity ?? 0.8)),
    cents: Math.max(-100, Math.min(100, Math.round(fields.cents ?? 0))),
  };
}

/** Updates the project tuning (preset, custom offsets, reference pitch, bend range). */
export function setTuning(store, patch, label = 'Tuning') {
  store.do(label, (draft) => {
    draft.tuning = { ...(draft.tuning || {}), ...patch };
  });
}

export function addNote(store, trackId, note) {
  store.do('Add note', (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (!track) return;
    track.notes = track.notes || [];
    track.notes.push(note);
  });
}

export function updateNote(store, trackId, noteId, patch, label = 'Edit note') {
  store.do(label, (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    const note = track?.notes?.find((n) => n.id === noteId);
    if (note) Object.assign(note, patch);
  });
}

/** Adds several notes at once (drum patterns, arpeggios, chord chains). */
export function addNotes(store, trackId, fields, label = 'Add notes') {
  if (!fields.length) return;
  const notes = fields.map((f) => createNote(f));
  store.do(label, (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (!track) return;
    track.notes = track.notes || [];
    track.notes.push(...notes);
    track.notes.sort((a, b) => a.tick - b.tick);
  });
}

/** Replaces all notes of a track (after humanize / transform). */
export function replaceNotes(store, trackId, notes, label = 'Transform notes') {
  store.do(label, (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (!track) return;
    track.notes = notes.map((n) => ({ id: n.id || newId('note'), ...n }));
  });
}

/** Stores a CC automation lane on a track. */
export function setCcLane(store, trackId, cc, points, label = 'CC automation') {
  store.do(label, (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (!track) return;
    track.cc = { cc: Math.max(0, Math.min(127, Math.round(cc))), points };
  });
}

/** Replaces the project chord track events. */
export function setChords(store, chords, label = 'Chord chain') {
  store.do(label, (draft) => { draft.chords = chords; });
}

export function removeNote(store, trackId, noteId) {
  store.do('Delete note', (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (track?.notes) track.notes = track.notes.filter((n) => n.id !== noteId);
  });
}

export function quantizeNotes(store, trackId, gridTicks) {
  const grid = Math.max(30, gridTicks || TICKS_PER_QUARTER / 4);
  store.do('Quantize notes', (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (!track?.notes) return;
    for (const note of track.notes) {
      note.tick = Math.max(0, Math.round(note.tick / grid) * grid);
      note.lengthTicks = Math.max(grid, Math.round(note.lengthTicks / grid) * grid);
    }
  });
}

export function updateInstrument(store, trackId, patch, label = 'Edit instrument') {
  store.do(label, (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (track) track.instrument = { ...(track.instrument || {}), ...patch };
  });
}

// ── take lanes and crossfades (comping) ──────────────────────────────────
export function setClipLane(store, clipId, lane) {
  store.do('Move to lane', (draft) => {
    for (const track of draft.tracks) {
      const clip = track.clips.find((c) => c.id === clipId);
      if (clip) { clip.lane = Math.max(0, Math.min(3, lane)); return; }
    }
  });
}

export function toggleLanes(store, trackId) {
  store.do('Show take lanes', (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (track) track.showLanes = !track.showLanes;
  });
}

export function crossfadeOverlaps(store, trackId) {
  store.do('Crossfade overlaps', (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (!track) return;
    const clips = [...track.clips].sort((a, b) => a.startTicks - b.startTicks);
    for (let i = 0; i + 1 < clips.length; i++) {
      const a = clips[i];
      const b = clips[i + 1];
      const aEnd = a.startTicks + a.lengthTicks;
      const overlap = aEnd - b.startTicks;
      if (overlap <= 0 || overlap >= Math.min(a.lengthTicks, b.lengthTicks)) continue;
      a.fadeOutTicks = Math.min(a.lengthTicks - 30, Math.round(overlap / 2));
      b.fadeInTicks = Math.min(b.lengthTicks - 30, overlap - Math.round(overlap / 2));
    }
  });
}

export function flattenLanes(store, trackId) {
  store.do('Flatten comp', (draft) => {
    const track = draft.tracks.find((t) => t.id === trackId);
    if (!track) return;
    const sorted = [...track.clips].sort((a, b) => (b.lane ?? 0) - (a.lane ?? 0) || a.startTicks - b.startTicks);
    const kept = [];
    for (const clip of sorted) {
      const clipStart = clip.startTicks;
      const clipEnd = clipStart + clip.lengthTicks;
      let pieces = [{ start: clipStart, end: clipEnd }];
      for (const other of kept) {
        const otherStart = other.startTicks;
        const otherEnd = otherStart + other.lengthTicks;
        const next = [];
        for (const piece of pieces) {
          if (piece.end <= otherStart || piece.start >= otherEnd) { next.push(piece); continue; }
          if (piece.start < otherStart) next.push({ start: piece.start, end: otherStart });
          if (piece.end > otherEnd) next.push({ start: otherEnd, end: piece.end });
        }
        pieces = next;
      }
      for (const piece of pieces) {
        kept.push({
          ...structuredClone(clip),
          id: newId('clip'),
          startTicks: piece.start,
          lengthTicks: piece.end - piece.start,
          offsetTicks: clip.offsetTicks + (piece.start - clipStart),
          lane: 0,
        });
      }
    }
    track.clips = kept.sort((a, b) => a.startTicks - b.startTicks);
    track.showLanes = false;
  });
}

// ── clip envelope and media processes ────────────────────────────────────
export function setClipEnvelope(store, clipId, points) {
  store.do('Clip envelope', (draft) => {
    for (const track of draft.tracks) {
      const clip = track.clips.find((c) => c.id === clipId);
      if (clip) { clip.envelope = points && points.length ? points : null; return; }
    }
  });
}

export function setClipPitch(store, clipId, semitones) {
  store.do('Clip pitch', (draft) => {
    for (const track of draft.tracks) {
      const clip = track.clips.find((c) => c.id === clipId);
      if (clip) clip.pitchSemitones = Math.max(-24, Math.min(24, semitones));
    }
  });
}

export function processClipSource(store, clipId, processId) {
  const found = store.findClip(clipId);
  if (!found) return null;
  const entry = mediaRegistry.get(found.clip.source);
  if (!entry) return null;
  const def = PROCESSES.find((p) => p.id === processId);
  if (!def) return null;

  let channels = entry.channels;
  if (processId === 'normalize') channels = normalizeChannels(channels, -1);
  else if (processId === 'declick') channels = declickChannels(channels);
  else if (processId === 'trim') channels = trimSilenceChannels(channels);
  else if (processId === 'stretch2') channels = stretchChannels(channels, 2);
  else if (processId === 'stretchHalf') channels = stretchChannels(channels, 0.5);

  const id = `proc:${processId}:${Date.now().toString(36)}`;
  const newEntry = registerEntry(id, `${entry.name} · ${def.label}`, channels, entry.sampleRate, 'file', 'Processed');
  const oldSource = found.clip.source;
  let trimOffset = 0;
  if (processId === 'trim') trimOffset = findAudibleRange(entry.channels).start / entry.sampleRate;

  store.do(`Process · ${def.label}`, (draft) => {
    draft.media.push({ id: newEntry.id, name: newEntry.name, kind: 'file', category: 'Processed' });
    const bpm = draft.tempo.bpm;
    const sr = draft.sampleRate;
    for (const track of draft.tracks) {
      for (const clip of track.clips) {
        if (clip.source !== oldSource) continue;
        clip.source = newEntry.id;
        clip.startTicks = Math.max(0, clip.startTicks + Math.round(trimOffset * bpm * 960 / 60));
        if (processId === 'stretch2' || processId === 'stretchHalf') {
          clip.lengthTicks = Math.round(clip.lengthTicks * def.scale);
          clip.offsetTicks = Math.round(clip.offsetTicks * def.scale);
        }
      }
    }
  });
  return newEntry;
}

/**
 * Runs an arbitrary offline process on the selected clip's media (vocal repair,
 * pitch shift, noise reduction, alignment…) and re-points every clip that used
 * the original source, non-destructively.
 */
export function applyClipAudioProcess(store, clipId, label, transform) {
  const found = store.findClip(clipId);
  if (!found) return null;
  const entry = mediaRegistry.get(found.clip.source);
  if (!entry) return null;
  const result = transform(entry.channels, entry.sampleRate);
  const channels = result && result.channels ? result.channels : result;
  if (!channels || !channels[0]) return null;
  const id = `vocal:${Date.now().toString(36)}:${Math.floor(Math.random() * 4096)}`;
  const newEntry = registerEntry(id, `${entry.name} · ${label}`, channels, entry.sampleRate, 'file', 'Processed');
  const oldSource = found.clip.source;
  const lengthRatio = channels[0].length / Math.max(1, entry.channels[0].length);
  store.do(label, (draft) => {
    draft.media.push({ id: newEntry.id, name: newEntry.name, kind: 'file', category: 'Processed' });
    for (const track of draft.tracks) {
      for (const clip of track.clips) {
        if (clip.source !== oldSource) continue;
        clip.source = newEntry.id;
        if (Math.abs(lengthRatio - 1) > 1e-3) {
          clip.lengthTicks = Math.max(30, Math.round(clip.lengthTicks * lengthRatio));
          clip.offsetTicks = Math.round(clip.offsetTicks * lengthRatio);
        }
      }
    }
  });
  return newEntry;
}

/** Stores ARA-style analysis (pitch contour segments) against a clip. */
export function setAraData(store, clipId, data) {
  store.do('Analyze vocal (ARA)', (draft) => {
    draft.ara = draft.ara || {};
    draft.ara[clipId] = data;
  });
}

// ── studio session: cue mixes, journal, project fields ───────────────────
export function addCueMix(store, name) {
  const cue = { id: newId('cue'), name: name || 'Cue mix', levels: {} };
  store.do('Add cue mix', (draft) => { draft.cues = draft.cues || []; draft.cues.push(cue); });
  return cue;
}

export function setCueLevel(store, cueId, trackId, db) {
  store.do('Cue level', (draft) => {
    const cue = (draft.cues || []).find((c) => c.id === cueId);
    if (cue) cue.levels[trackId] = Math.max(-60, Math.min(6, db));
  });
}

export function removeCueMix(store, cueId) {
  store.do('Remove cue mix', (draft) => { draft.cues = (draft.cues || []).filter((c) => c.id !== cueId); });
}

export function addJournalEntry(store, text) {
  const entry = { id: newId('log'), at: Date.now(), text };
  store.do('Session note', (draft) => { draft.journal = [entry, ...(draft.journal || [])].slice(0, 200); });
}

export function setProjectField(store, field, value, label) {
  store.do(label || `Set ${field}`, (draft) => { draft[field] = value; });
}


// ── smart audio tools (local DSP) ────────────────────────────────────────
const CHORD_INTERVALS = { '': [0, 4, 7], m: [0, 3, 7], dim: [0, 3, 6], '7': [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], sus4: [0, 5, 7], '5': [0, 7] };

export function chordPitches(name) {
  const match = /^([A-G]#?)(.*)$/.exec(String(name || '').trim());
  if (!match) return [];
  const root = NOTE_NAMES.indexOf(match[1]);
  if (root < 0) return [];
  const intervals = CHORD_INTERVALS[match[2]] || CHORD_INTERVALS[''];
  return intervals.map((interval) => 48 + root + interval);
}

/** Runs tempo / key / chord / melody analysis on a clip source and stores the results. */
export function analyzeClip(store, clipId) {
  const found = store.findClip(clipId);
  if (!found) return null;
  const entry = mediaRegistry.get(found.clip.source);
  if (!entry) return null;
  const result = analyzeMedia(entry, null, true);
  const clip = found.clip;
  const barTicksNow = barTicks({ tempo: { ...store.project.tempo, bpm: result.bpm } });
  const chords = [];
  for (const group of result.chords) {
    const startBar = group.bar;
    chords.push({
      id: newId('chord'),
      tick: Math.max(0, clip.startTicks + startBar * barTicksNow),
      lengthTicks: group.bars * barTicksNow,
      name: group.name,
    });
  }
  const notes = result.notes
    .map((note) => ({
      ...createNote({ tick: Math.max(0, clip.startTicks + note.tick - clip.offsetTicks), pitch: note.pitch, lengthTicks: note.lengthTicks, velocity: note.velocity }),
    }))
    .filter((note) => note.tick >= 0);

  store.do('Analyze clip', (draft) => {
    draft.tempo.bpm = Math.round(result.bpm * 10) / 10;
    draft.chords = chords;
    draft.analysis = { key: result.key.name, confidence: result.key.confidence, tempo: result.bpm, source: clipId };
    if (!draft.transcriptions) draft.transcriptions = {};
    draft.transcriptions[clipId] = notes;
  });
  return { tempo: result.bpm, key: result.key, chords, notes };
}

export function clearChords(store) {
  store.do('Clear chords', (draft) => { draft.chords = []; });
}

/** Star-of-the-show helper: block chords from the chord track on a new synth track. */
export function realizeChordTrack(store) {
  const chords = store.project.chords || [];
  if (!chords.length) return 0;
  const index = store.project.tracks.length;
  const track = createTrack(index, 'Chord Track');
  track.kind = 'instrument';
  track.instrument = { type: 'synth', wave: 'tri', attack: 0.02, sustain: 0.6, release: 0.4, detune: 0.004, level: 0.16 };
  track.notes = [];
  for (const chord of chords) {
    const pitches = chordPitches(chord.name);
    for (const pitch of pitches) {
      track.notes.push({
        id: newId('note'), pitch, tick: Math.max(0, chord.tick), lengthTicks: Math.max(120, chord.lengthTicks - 30), velocity: 0.65,
      });
    }
  }
  store.do('Chord track to notes', (draft) => { draft.tracks.push(track); });
  store.selectTrack(track.id);
  return track.notes.length;
}

/** Adds the melody transcription of a clip as a new instrument track. */
export function transcribeToMidiTrack(store, clipId) {
  const found = store.findClip(clipId);
  if (!found) return 0;
  const entry = mediaRegistry.get(found.clip.source);
  if (!entry) return 0;
  const result = analyzeMedia(entry, store.bpm, true);
  const clip = found.clip;
  const notes = result.notes.map((note) => createNote({
    tick: Math.max(0, clip.startTicks + note.tick - clip.offsetTicks),
    pitch: note.pitch,
    lengthTicks: note.lengthTicks,
    velocity: note.velocity,
  }));
  if (!notes.length) return 0;
  const index = store.project.tracks.length;
  const track = createTrack(index, `MIDI · ${clip.name}`);
  track.kind = 'instrument';
  track.instrument = { type: 'synth', wave: 'tri', attack: 0.01, sustain: 0.6, release: 0.3, detune: 0.004, level: 0.2 };
  track.notes = notes;
  store.do('Audio to MIDI', (draft) => { draft.tracks.push(track); });
  store.selectTrack(track.id);
  return notes.length;
}

/** Adds an onset-detected drum performance (kick / snare / hat MIDI notes) as a new track. */
export function transcribeDrumsToMidiTrack(store, clipId) {
  const found = store.findClip(clipId);
  if (!found) return 0;
  const entry = mediaRegistry.get(found.clip.source);
  if (!entry) return 0;
  const clip = found.clip;
  const detected = transcribeDrums(entry.channels, entry.sampleRate, store.bpm);
  const notes = detected.map((note) => createNote({
    tick: Math.max(0, clip.startTicks + note.tick - clip.offsetTicks),
    pitch: note.pitch,
    lengthTicks: note.lengthTicks,
    velocity: note.velocity,
  }));
  if (!notes.length) return 0;
  const index = store.project.tracks.length;
  const track = createTrack(index, `Drums MIDI · ${clip.name}`);
  track.kind = 'instrument';
  track.instrument = { type: 'synth', wave: 'saw', attack: 0.001, sustain: 0.2, release: 0.08, detune: 0.004, level: 0.2 };
  track.notes = notes;
  store.do('Drums to MIDI', (draft) => { draft.tracks.push(track); });
  store.selectTrack(track.id);
  return notes.length;
}

/** Splits a clip's source into percussive (drums), bass and melodic layers on separate tracks. */
export function separateClipStems(store, clipId) {
  const found = store.findClip(clipId);
  if (!found) return null;
  const entry = mediaRegistry.get(found.clip.source);
  if (!entry) return null;
  const stems = separateStems(entry.channels, entry.sampleRate);
  const clip = found.clip;
  const stamp = Date.now().toString(36);
  const layers = [
    ['Drums (percussive)', stems.percussive],
    ['Bass (low)', stems.bass],
    ['Vocal (center)', stems.vocal],
    ['Melodic (top)', stems.top],
  ];
  const created = [];
  const baseIndex = store.project.tracks.length;
  const newTracks = layers.map(([name, channels], i) => {
    const id = `stem:${stamp}:${i}`;
    registerEntry(id, `${entry.name} · ${name}`, channels, entry.sampleRate, 'file', 'Stems');
    const track = createTrack(baseIndex + i, name);
    track.clips.push(createClip({
      name, source: id, startTicks: clip.startTicks, lengthTicks: clip.lengthTicks, offsetTicks: clip.offsetTicks, gain: clip.gain,
    }));
    created.push({ id, name });
    return track;
  });
  store.do('Split into stems', (draft) => {
    draft.tracks.push(...newTracks);
    for (const createdStem of created) {
      draft.media.push({ id: createdStem.id, name: createdStem.name, kind: 'file', category: 'Stems' });
    }
  });
  return created;
}
