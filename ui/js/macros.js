// Studio One / Logic style command registry, shortcuts and macros. Every menu
// item, key command and macro step runs one of these commands through the
// normal actions, so everything lands in Undo and stays in sync with both
// engines (JS and C++).

import { toast, promptDialog } from './controls.js';
import { newId, TICKS_PER_QUARTER, barTicks, projectEndTicks } from './store.js';
import * as actions from './actions.js';

const MACROS_KEY = 'tune.macros.v1';

const selectedTrackOf = (store) => store.findTrack(store.selection.trackId)
  || store.selectedTracks().slice(-1)[0] || null;

const selectedClipOf = (store) => {
  const clipId = store.selection.clipIds[0];
  return clipId ? store.findClip(clipId) : null;
};

const mutateSelectedClips = (store, label, mutator) => {
  const ids = new Set(store.selection.clipIds || []);
  if (!ids.size) { toast('Select a clip first'); return; }
  store.do(label, (draft) => {
    for (const track of draft.tracks) {
      for (const clip of track.clips) {
        if (ids.has(clip.id)) mutator(clip, track, draft);
      }
    }
  });
};

const withTrack = (store, fn) => {
  const track = selectedTrackOf(store);
  if (!track) { toast('Select a track first'); return null; }
  return fn(track);
};

const insertOnSelected = (store, type) => {
  const track = selectedTrackOf(store);
  if (!track) { toast('Select a track first'); return; }
  actions.addInsert(store, track.id, type);
};

const toggleTrackField = (store, field, label) => {
  const track = selectedTrackOf(store);
  if (!track) return;
  actions.updateTrack(store, track.id, { [field]: !track[field] }, label);
};

const setSnap = (store) => {
  const order = ['bar', 'beat', 'half', 'quarter', 'off'];
  const index = order.indexOf(store.snap);
  store.snap = order[(index + 1) % order.length];
  store.emit('pref');
  toast(`Snap: ${store.snap}`);
};

const nudgeSelection = (store, direction) => {
  const delta = (store.snapTicks() || TICKS_PER_QUARTER / 4) * direction;
  mutateSelectedClips(store, direction < 0 ? 'Nudge left' : 'Nudge right', (clip) => {
    clip.startTicks = Math.max(0, clip.startTicks + delta);
  });
};

const shiftClipPitch = (store, semitones) => {
  mutateSelectedClips(store, semitones < 0 ? 'Pitch down' : 'Pitch up', (clip) => {
    clip.pitchSemitones = Math.max(-24, Math.min(24, (clip.pitchSemitones || 0) + semitones));
  });
};

const processSelectedClip = (store, processId) => {
  const found = selectedClipOf(store);
  if (!found) { toast('Select an audio clip first'); return; }
  const done = actions.processClipSource(store, found.clip.id, processId);
  toast(done ? 'Process applied' : 'Nothing to process');
};

const addMarkerAtPlayhead = (store) => {
  const tick = store.snapTick(store.positionTicks());
  store.do('Add marker', (draft) => {
    draft.markers = draft.markers || [];
    draft.markers.push({ id: newId('mrk'), name: `Marker ${draft.markers.length + 1}`, tick, color: '#f4c26b' });
  });
  toast('Marker added');
};

const gotoMarker = (store, engine, direction) => {
  const tick = store.positionTicks();
  const markers = (store.project.markers || []).slice().sort((a, b) => a.tick - b.tick);
  if (!markers.length) { toast('No markers yet'); return; }
  const target = direction > 0
    ? markers.find((m) => m.tick > tick + 1) || markers[0]
    : [...markers].reverse().find((m) => m.tick < tick - 1) || markers[markers.length - 1];
  engine.seekTicks(target.tick);
};

const revertSnapshot = () => {};

const pluginCommand = (type, label) => ({
  id: `insert:${type}`, label: `Insert ${label}`, group: 'Inserts & Sends',
  run: ({ store }) => insertOnSelected(store, type),
});

const PLUGIN_COMMANDS = [
  ['eq', 'Tune EQ'], ['lineareq', 'Tune Linear EQ'], ['eqa', 'Tune Tube EQ'], ['tilt', 'Tune Tilt EQ'],
  ['dyneq', 'Tune Dynamic EQ'], ['comp', 'Tune Comp'], ['compo', 'Tune Opto Comp'], ['compf', 'Tune FET Comp'],
  ['multiband', 'Tune Multipressor'], ['deesser', 'Tune De-Esser'], ['gate', 'Tune Gate'], ['expander', 'Tune Expander'],
  ['transient', 'Tune Transient'], ['delay', 'Tune Delay'], ['stereodelay', 'Tune Stereo Delay'],
  ['tapedelay', 'Tune Tape Delay'], ['plate', 'Tune Plate'], ['spring', 'Tune Spring'], ['chroma', 'Tune Digital Reverb'],
  ['chorus', 'Tune Chorus'], ['bbdchorus', 'Tune Analog Chorus'], ['flanger', 'Tune Flanger'], ['phaser', 'Tune Phaser'],
  ['distortion', 'Tune Distortion'], ['overdrive', 'Tune Tube Drive'], ['bitcrusher', 'Tune Bit Crusher'], ['pitchshifter', 'Tune Pitch Shift'],
].map(([type, label]) => pluginCommand(type, label));

/** Every command a shortcut or macro can run. */
export const COMMANDS = [
  // ── Transport ──────────────────────────────────────────────────────────
  { id: 'play', label: 'Play / Pause', group: 'Transport', run: ({ app }) => app.togglePlay() },
  { id: 'stop', label: 'Stop', group: 'Transport', run: ({ app }) => app.stop() },
  { id: 'record', label: 'Record', group: 'Transport', run: ({ app }) => app.toggleRecord() },
  { id: 'loop', label: 'Loop on / off', group: 'Transport', run: ({ store }) => actions.setLoop(store, { enabled: !store.project.loop.enabled }) },
  { id: 'loopBar', label: 'Loop range to bar', group: 'Transport', run: ({ store }) => actions.setLoopRangeToBar(store) },
  { id: 'start', label: 'Return to start (Home)', group: 'Transport', run: ({ app }) => app.locateStart() },
  { id: 'startComma', label: 'Return to start (comma)', group: 'Transport', run: ({ app }) => app.locateStart() },
  { id: 'toggleCountIn', label: 'Count-in on / off', group: 'Transport', run: ({ store }) => { store.record.countIn = !store.record.countIn; store.emit('transport'); } },
  { id: 'togglePunch', label: 'Punch in / out', group: 'Transport', run: ({ store }) => { store.record.punch = !store.record.punch; store.emit('transport'); } },
  { id: 'markerAdd', label: 'Add marker at playhead', group: 'Transport', run: ({ store }) => addMarkerAtPlayhead(store) },
  { id: 'markerNext', label: 'Go to next marker', group: 'Transport', run: ({ store, engine }) => gotoMarker(store, engine, 1) },
  { id: 'markerPrev', label: 'Go to previous marker', group: 'Transport', run: ({ store, engine }) => gotoMarker(store, engine, -1) },

  // ── Edit ───────────────────────────────────────────────────────────────
  { id: 'undo', label: 'Undo', group: 'Edit', run: ({ app }) => app.undo() },
  { id: 'redo', label: 'Redo', group: 'Edit', run: ({ app }) => app.redo() },
  { id: 'history', label: 'Undo history…', group: 'Edit', run: ({ app }) => app.showHistory() },
  { id: 'selectAllClips', label: 'Select all clips', group: 'Edit', run: ({ store }) => {
    const ids = store.project.tracks.flatMap((t) => t.clips.map((c) => c.id));
    if (ids.length) store.selectClips(ids);
  } },
  { id: 'deselectAll', label: 'Deselect all', group: 'Edit', run: ({ store }) => { store.clearSelection(); } },
  { id: 'copyClips', label: 'Copy clips', group: 'Edit', run: ({ store }) => { const n = actions.copySelectedClips(store); if (n) toast(`${n} clip${n > 1 ? 's' : ''} copied`); } },
  { id: 'cutClips', label: 'Cut clips', group: 'Edit', run: ({ store }) => { const n = actions.copySelectedClips(store); if (n) { actions.deleteSelectedClips(store); toast(`${n} clip${n > 1 ? 's' : ''} cut`); } } },
  { id: 'pasteClips', label: 'Paste clips', group: 'Edit', run: ({ store }) => { const n = actions.pasteClips(store); if (n) toast(`${n} clip${n > 1 ? 's' : ''} pasted`); } },
  { id: 'duplicate', label: 'Duplicate clips', group: 'Edit', run: ({ store }) => actions.duplicateSelectedClips(store) },
  { id: 'delete', label: 'Delete clips', group: 'Edit', run: ({ store }) => actions.deleteSelectedClips(store) },
  { id: 'split', label: 'Split at playhead', group: 'Edit', run: ({ store }) => { if (!actions.splitAtPlayhead(store)) toast('Nothing to split at the playhead'); } },
  { id: 'crossfade', label: 'Create crossfades', group: 'Edit', run: ({ store }) => withTrack(store, (t) => actions.crossfadeOverlaps(store, t.id)) },
  { id: 'quantizeNotes', label: 'Quantize notes to 1/16', group: 'Edit', run: ({ store }) => {
    const track = selectedTrackOf(store);
    const target = track && track.kind === 'instrument' ? track : store.project.tracks.find((t) => t.kind === 'instrument');
    if (!target) { toast('No instrument track yet'); return; }
    actions.quantizeNotes(store, target.id, TICKS_PER_QUARTER / 4);
  } },
  { id: 'nudgeLeft', label: 'Nudge clip left', group: 'Edit', run: ({ store }) => nudgeSelection(store, -1) },
  { id: 'nudgeRight', label: 'Nudge clip right', group: 'Edit', run: ({ store }) => nudgeSelection(store, 1) },
  { id: 'pitchUp', label: 'Pitch clip up 1 semitone', group: 'Edit', run: ({ store }) => shiftClipPitch(store, 1) },
  { id: 'pitchDown', label: 'Pitch clip down 1 semitone', group: 'Edit', run: ({ store }) => shiftClipPitch(store, -1) },
  { id: 'pitchOctaveUp', label: 'Pitch clip up 1 octave', group: 'Edit', run: ({ store }) => shiftClipPitch(store, 12) },
  { id: 'pitchOctaveDown', label: 'Pitch clip down 1 octave', group: 'Edit', run: ({ store }) => shiftClipPitch(store, -12) },
  { id: 'clipNormalize', label: 'Normalise clip to −1 dB', group: 'Edit', run: ({ store }) => processSelectedClip(store, 'normalize') },
  { id: 'clipDeclick', label: 'Remove clicks', group: 'Edit', run: ({ store }) => processSelectedClip(store, 'declick') },
  { id: 'clipTrim', label: 'Trim silence', group: 'Edit', run: ({ store }) => processSelectedClip(store, 'trim') },
  { id: 'fadeIn', label: 'Fade in selected clips', group: 'Edit', run: ({ store }) => mutateSelectedClips(store, 'Fade in', (clip) => { clip.fadeInTicks = Math.min(clip.lengthTicks / 4, TICKS_PER_QUARTER / 2); }) },
  { id: 'fadeOut', label: 'Fade out selected clips', group: 'Edit', run: ({ store }) => mutateSelectedClips(store, 'Fade out', (clip) => { clip.fadeOutTicks = Math.min(clip.lengthTicks / 4, TICKS_PER_QUARTER / 2); }) },
  { id: 'toggleLanes', label: 'Take lanes on / off', group: 'Edit', run: ({ store }) => withTrack(store, (t) => actions.toggleLanes(store, t.id)) },
  { id: 'toggleSnap', label: 'Snap on / off (cycle grid)', group: 'Edit', run: ({ store }) => setSnap(store) },

  // ── Tracks ─────────────────────────────────────────────────────────────
  { id: 'addAudioTrack', label: 'Add audio track', group: 'Tracks', run: ({ store }) => actions.addTrack(store) },
  { id: 'addInstrumentTrack', label: 'Add instrument track', group: 'Tracks', run: ({ store }) => actions.addInstrumentTrack(store) },
  { id: 'addFolderBus', label: 'Add folder bus', group: 'Tracks', run: ({ store }) => actions.addTrack(store, null, 'group') },
  { id: 'addBus', label: 'Add bus', group: 'Tracks', run: ({ store }) => actions.addTrack(store, null, 'bus') },
  { id: 'addFxTrack', label: 'Add FX track', group: 'Tracks', run: ({ store }) => actions.addTrack(store, null, 'fx') },
  { id: 'addVca', label: 'Add VCA group', group: 'Tracks', run: ({ store }) => actions.addTrack(store, null, 'vca') },
  { id: 'folderBus', label: 'Folder bus from selected tracks (Summing Stack)', group: 'Tracks', run: ({ store }) => {
    const folder = actions.createFolderFromTracks(store);
    if (!folder) toast('Select one or more tracks to put in a folder');
  } },
  { id: 'toggleArm', label: 'Arm / disarm selected track', group: 'Tracks', run: ({ store }) => toggleTrackField(store, 'armed', 'Arm track') },
  { id: 'deleteTrack', label: 'Delete selected track', group: 'Tracks', run: ({ store }) => withTrack(store, (t) => actions.deleteTrack(store, t.id)) },
  { id: 'moveTrackUp', label: 'Move track up', group: 'Tracks', run: ({ store }) => withTrack(store, (t) => actions.moveTrack(store, t.id, -1)) },
  { id: 'moveTrackDown', label: 'Move track down', group: 'Tracks', run: ({ store }) => withTrack(store, (t) => actions.moveTrack(store, t.id, 1)) },
  { id: 'renameTrack', label: 'Rename selected track…', group: 'Tracks', run: ({ store }) => withTrack(store, (track) => {
    promptDialog('Rename track', 'Track name', track.name, (value) => {
      if (value.trim()) actions.updateTrack(store, track.id, { name: value.trim() }, 'Rename track');
    });
  }) },
  { id: 'duplicateTrack', label: 'Duplicate selected track with clips', group: 'Tracks', run: ({ store }) => withTrack(store, (track) => {
    store.do('Duplicate track', (draft) => {
      const index = draft.tracks.findIndex((t) => t.id === track.id);
      if (index < 0) return;
      const copy = structuredClone(draft.tracks[index]);
      copy.id = newId('trk');
      copy.name = `${track.name} copy`;
      copy.clips = (copy.clips || []).map((clip) => ({ ...clip, id: newId('clip') }));
      copy.inserts = (copy.inserts || []).map((ins) => ({ ...ins, id: newId('ins') }));
      draft.tracks.splice(index + 1, 0, copy);
    });
  }) },
  { id: 'selectTrackAbove', label: 'Select track above', group: 'Tracks', run: ({ store }) => {
    const tracks = store.project.tracks;
    const index = tracks.findIndex((t) => t.id === store.selection.trackId);
    if (index > 0) store.selectTrack(tracks[index - 1].id);
  } },
  { id: 'selectTrackBelow', label: 'Select track below', group: 'Tracks', run: ({ store }) => {
    const tracks = store.project.tracks;
    const index = tracks.findIndex((t) => t.id === store.selection.trackId);
    if (index >= 0 && index < tracks.length - 1) store.selectTrack(tracks[index + 1].id);
  } },

  // ── Mix & Console ──────────────────────────────────────────────────────
  { id: 'mute', label: 'Mute / unmute selected track', group: 'Mix & Console', run: ({ store }) => toggleTrackField(store, 'mute', 'Mute') },
  { id: 'solo', label: 'Solo / unsolo selected track', group: 'Mix & Console', run: ({ store }) => toggleTrackField(store, 'solo', 'Solo') },
  { id: 'clearSolo', label: 'Clear all solo', group: 'Mix & Console', run: ({ store }) => store.do('Clear solo', (draft) => { for (const t of draft.tracks) t.solo = false; }) },
  { id: 'muteAll', label: 'Mute all tracks', group: 'Mix & Console', run: ({ store }) => store.do('Mute all', (draft) => { for (const t of draft.tracks) t.mute = true; }) },
  { id: 'unmuteAll', label: 'Unmute all tracks', group: 'Mix & Console', run: ({ store }) => store.do('Unmute all', (draft) => { for (const t of draft.tracks) t.mute = false; }) },
  { id: 'sendReverbUp', label: 'Reverb send +10%', group: 'Inserts & Sends', run: ({ store }) => withTrack(store, (t) => actions.setSend(store, t.id, 'reverb', Math.min(1, (t.sends?.reverb ?? 0) + 0.1))) },
  { id: 'sendReverbDown', label: 'Reverb send −10%', group: 'Inserts & Sends', run: ({ store }) => withTrack(store, (t) => actions.setSend(store, t.id, 'reverb', Math.max(0, (t.sends?.reverb ?? 0) - 0.1))) },
  { id: 'sendReverbOff', label: 'Reverb send off', group: 'Inserts & Sends', run: ({ store }) => withTrack(store, (t) => actions.setSend(store, t.id, 'reverb', 0)) },
  { id: 'toggleSendPre', label: 'Reverb send pre / post fader', group: 'Inserts & Sends', run: ({ store }) => withTrack(store, (t) => actions.updateTrack(store, t.id, { sends: { ...t.sends, preFader: !t.sends?.preFader } }, 'Send pre/post')) },
  { id: 'toggleAllInserts', label: 'Bypass all inserts on track', group: 'Inserts & Sends', run: ({ store }) => withTrack(store, (track) => {
    store.do('Bypass all inserts', (draft) => {
      const t = draft.tracks.find((x) => x.id === track.id);
      if (!t) return;
      const allBypassed = t.inserts.every((i) => i.bypassed);
      for (const ins of t.inserts) ins.bypassed = !allBypassed;
    });
  }) },
  { id: 'insertEQ', label: 'Insert Tune EQ on selected track', group: 'Inserts & Sends', internal: true, run: ({ store }) => insertOnSelected(store, 'eq') },
  { id: 'insertComp', label: 'Insert Tune Comp on selected track', group: 'Inserts & Sends', internal: true, run: ({ store }) => insertOnSelected(store, 'comp') },
  { id: 'insertDeEsser', label: 'Insert Tune De-Esser on selected track', group: 'Inserts & Sends', internal: true, run: ({ store }) => insertOnSelected(store, 'deesser') },
  { id: 'insertGate', label: 'Insert Tune Gate on selected track', group: 'Inserts & Sends', internal: true, run: ({ store }) => insertOnSelected(store, 'gate') },
  ...PLUGIN_COMMANDS,
  // ── Automation ─────────────────────────────────────────────────────────
  { id: 'toggleAutomation', label: 'Show / hide automation lane on track', group: 'Automation', run: ({ app }) => app.toggleAutomation?.() },
  { id: 'automationVolume', label: 'Automation: Volume on track', group: 'Automation', run: ({ app }) => app.showAutomation?.('volume') },
  { id: 'automationPan', label: 'Automation: Pan on track', group: 'Automation', run: ({ app }) => app.showAutomation?.('pan') },
  { id: 'automationSend', label: 'Automation: Reverb send on track', group: 'Automation', run: ({ app }) => app.showAutomation?.('send:reverb') },
  { id: 'automationRead', label: 'Automation mode: Read', group: 'Automation', run: ({ app }) => app.setAutomationMode?.('read') },
  { id: 'automationTouch', label: 'Automation mode: Touch', group: 'Automation', run: ({ app }) => app.setAutomationMode?.('touch') },
  { id: 'automationLatch', label: 'Automation mode: Latch', group: 'Automation', run: ({ app }) => app.setAutomationMode?.('latch') },
  { id: 'automationWrite', label: 'Automation mode: Write', group: 'Automation', run: ({ app }) => app.setAutomationMode?.('write') },
  { id: 'automationOff', label: 'Automation mode: Off', group: 'Automation', run: ({ app }) => app.setAutomationMode?.('off') },

  // ── View & Zoom ────────────────────────────────────────────────────────
  { id: 'mix', label: 'Toggle Arrange / Mix view', group: 'View & Zoom', run: ({ store, app }) => app.setView(store.view === 'mix' ? 'arrange' : 'mix') },
  { id: 'viewArrange', label: 'Arrange view', group: 'View & Zoom', run: ({ app }) => app.setView('arrange') },
  { id: 'viewMix', label: 'Mix / Console view', group: 'View & Zoom', run: ({ app }) => app.setView('mix') },
  { id: 'viewMaster', label: 'Mastering view', group: 'View & Zoom', run: ({ app }) => app.setView('master') },
  { id: 'viewAnalysis', label: 'Analysis view', group: 'View & Zoom', run: ({ app }) => app.setView('analysis') },
  { id: 'viewRouting', label: 'Routing view', group: 'View & Zoom', run: ({ app }) => app.setView('routing') },
  { id: 'toggleEditor', label: 'Editor panel on / off', group: 'View & Zoom', run: ({ app }) => app.togglePanel('editor') },
  { id: 'toggleInspector', label: 'Inspector panel on / off', group: 'View & Zoom', run: ({ app }) => app.togglePanel('inspector') },
  { id: 'toggleBrowser', label: 'Browser panel on / off', group: 'View & Zoom', run: ({ app }) => app.togglePanel('browser') },
  { id: 'zoomIn', label: 'Zoom in', group: 'View & Zoom', run: ({ app }) => app.zoom(1) },
  { id: 'zoomOut', label: 'Zoom out', group: 'View & Zoom', run: ({ app }) => app.zoom(-1) },
  { id: 'zoomFit', label: 'Zoom to fit song', group: 'View & Zoom', run: ({ app }) => app.zoomToFit?.() },
  { id: 'secondScreen', label: 'Mixer on second display', group: 'View & Zoom', run: ({ app }) => app.toggleMixerWindow?.() },

  // ── File & Project ─────────────────────────────────────────────────────
  { id: 'save', label: 'Save project', group: 'File & Project', run: ({ app }) => app.saveProject() },
  { id: 'openProject', label: 'Open project…', group: 'File & Project', run: ({ app }) => app.openProject() },
  { id: 'newProject', label: 'New project / templates…', group: 'File & Project', run: ({ app }) => app.openSession() },
  { id: 'exportMix', label: 'Export mixdown…', group: 'File & Project', run: ({ app }) => app.openExportMix ? app.openExportMix() : app.exportMix() },
  { id: 'exportStems', label: 'Export stems…', group: 'File & Project', run: ({ app }) => app.openExportStems?.() },
  { id: 'exportSelectedStems', label: 'Export selected tracks as stems…', group: 'File & Project', run: ({ app }) => app.openExportSelectedStems?.() },
  { id: 'projectManager', label: 'Project manager…', group: 'File & Project', run: ({ app }) => app.openProjectManager() },
  { id: 'splitter', label: 'Session & delivery…', group: 'File & Project', run: ({ app }) => app.openSession() },
  { id: 'audioSettings', label: 'Audio device settings…', group: 'Audio & I/O', run: ({ app }) => app.openAudioSettings() },
  { id: 'ioSettings', label: 'Audio I/O setup…', group: 'Audio & I/O', run: ({ app }) => app.openIOSetup?.() },
  { id: 'tuning', label: 'Tuning & microtonal…', group: 'Audio & I/O', run: ({ app }) => app.openTuning() },
  { id: 'controllers', label: 'Controllers & network audio…', group: 'Audio & I/O', run: ({ app }) => app.openControllers() },
  { id: 'surround', label: 'Surround / Atmos…', group: 'Audio & I/O', run: ({ app }) => app.openSurround() },
  { id: 'cloud', label: 'Cloud, review & library…', group: 'File & Project', run: ({ app }) => app.openCloud() },
  { id: 'voice', label: 'Voice commands & command palette', group: 'File & Project', run: ({ app }) => app.openVoice() },
  { id: 'shortcuts', label: 'Shortcuts & macros…', group: 'File & Project', run: ({ app }) => app.openShortcuts?.() },
];

export const COMMAND_GROUPS = ['Transport', 'Edit', 'Tracks', 'Mix & Console', 'Inserts & Sends', 'Automation', 'View & Zoom', 'Audio & I/O', 'File & Project'];

const COMMAND_MAP = new Map(COMMANDS.map((command) => [command.id, command]));

export const BUILTIN_MACROS = [
  {
    id: 'builtin-record-ready',
    name: 'Record-ready audio track',
    description: 'Adds an audio track and arms it for recording.',
    steps: ['addAudioTrack', 'toggleArm'],
    builtin: true,
  },
  {
    id: 'builtin-vocal-chain',
    name: 'Vocal chain track',
    description: 'Adds an audio track with Tune EQ, Tune Comp and Tune De-Esser inserted.',
    steps: ['addAudioTrack', 'insert:eq', 'insert:comp', 'insert:deesser'],
    builtin: true,
  },
  {
    id: 'builtin-reverb-beat',
    name: 'Reverb send 25% + pre-fader',
    description: 'Sets the selected track’s reverb send to 25% and switches it pre-fader.',
    steps: ['sendReverbUp', 'sendReverbUp', 'sendReverbUp', 'toggleSendPre'],
    builtin: true,
  },
];

export function loadUserMacros() {
  try {
    const raw = localStorage.getItem(MACROS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((macro) => macro && typeof macro.name === 'string' && Array.isArray(macro.steps))
      .map((macro) => ({
        id: String(macro.id || newId('mac')),
        name: macro.name.slice(0, 60),
        description: typeof macro.description === 'string' ? macro.description : '',
        steps: macro.steps.filter((step) => typeof step === 'string' && step),
      }));
  } catch (error) {
    return [];
  }
}

export function saveUserMacros(list) {
  try { localStorage.setItem(MACROS_KEY, JSON.stringify(list)); } catch (error) { /* storage unavailable */ }
  return list;
}

export function allMacros() {
  return [
    ...BUILTIN_MACROS.map((macro) => ({ ...macro, shortcutId: `macro:${macro.id}` })),
    ...loadUserMacros().map((macro) => ({ ...macro, builtin: false, shortcutId: `macro:${macro.id}` })),
  ];
}

export function findMacroByShortcutId(shortcutId) {
  if (!String(shortcutId || '').startsWith('macro:')) return null;
  const id = shortcutId.slice('macro:'.length);
  return allMacros().find((macro) => macro.id === id) || null;
}

export function commandEntries() {
  const commands = COMMANDS.filter((command) => !command.internal).map((command) => ({
    id: command.id, label: command.label, group: command.group,
    hint: command.description || '', shortcutId: command.id,
  }));
  const macros = allMacros().map((macro) => ({
    id: macro.shortcutId, label: macro.name, group: 'Macros',
    hint: macro.description || `${macro.steps.length} command${macro.steps.length === 1 ? '' : 's'}`,
    shortcutId: macro.shortcutId,
  }));
  return [...commands, ...macros];
}

export function commandLabel(id) {
  const entry = commandEntries().find((item) => item.shortcutId === id || item.id === id);
  return entry ? entry.label : id;
}

export function runMacro(macro, ctx, depth = 0) {
  if (!macro || depth > 4) return false;
  let ran = false;
  for (const step of macro.steps || []) {
    if (runCommand(step, ctx, depth + 1)) ran = true;
  }
  return ran;
}

export function runCommand(id, ctx, depth = 0) {
  const macro = findMacroByShortcutId(id);
  if (macro) return runMacro(macro, ctx, depth);
  const command = COMMAND_MAP.get(id);
  if (!command) return false;
  try {
    command.run(ctx);
    return true;
  } catch (error) {
    toast(error?.message || `Command failed: ${id}`);
    return false;
  }
}

export function runShortcut(shortcutId, ctx) {
  return runCommand(shortcutId, ctx);
}

export function hasCommand(id) {
  return COMMAND_MAP.has(id) || !!findMacroByShortcutId(id);
}
