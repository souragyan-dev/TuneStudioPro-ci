// Studio One-style shortcuts and macros: a central registry of commands that
// a keyboard shortcut or a macro (an ordered list of commands) can run.
// Everything goes through the normal actions, so macros land in Undo as one or
// more readable steps, and user macros are stored on this device.

import { toast } from './controls.js';
import { newId, TICKS_PER_QUARTER } from './store.js';
import * as actions from './actions.js';

const MACROS_KEY = 'tune.macros.v1';

function selectedTrackFor(store) {
  return store.findTrack(store.selection.trackId) || store.selectedTracks().slice(-1)[0] || null;
}

function insertOnSelected(store, type) {
  const track = selectedTrackFor(store);
  if (!track) { toast('Select a track first'); return; }
  actions.addInsert(store, track.id, type);
}

function toggleTrackField(store, field, label) {
  const track = selectedTrackFor(store);
  if (!track) return;
  actions.updateTrack(store, track.id, { [field]: !track[field] }, label);
}

/**
 * Every command a shortcut or macro can run. `internal` commands are used as
 * macro building blocks only and stay out of the shortcut list.
 */
export const COMMANDS = [
  // Transport
  { id: 'play', label: 'Play / Pause', group: 'Transport', run: ({ app }) => app.togglePlay() },
  { id: 'stop', label: 'Stop', group: 'Transport', run: ({ app }) => app.stop() },
  { id: 'record', label: 'Record', group: 'Transport', run: ({ app }) => app.toggleRecord() },
  { id: 'loop', label: 'Loop on / off', group: 'Transport', run: ({ store }) => actions.setLoop(store, { enabled: !store.project.loop.enabled }) },
  { id: 'start', label: 'Return to start', group: 'Transport', run: ({ app }) => app.locateStart() },

  // Edit
  { id: 'undo', label: 'Undo', group: 'Edit', run: ({ app }) => app.undo() },
  { id: 'redo', label: 'Redo', group: 'Edit', run: ({ app }) => app.redo() },
  { id: 'split', label: 'Split at playhead', group: 'Edit', run: ({ store }) => { if (!actions.splitAtPlayhead(store)) toast('Nothing to split at the playhead'); } },
  { id: 'duplicate', label: 'Duplicate clips', group: 'Edit', run: ({ store }) => actions.duplicateSelectedClips(store) },
  { id: 'delete', label: 'Delete clips', group: 'Edit', run: ({ store }) => actions.deleteSelectedClips(store) },
  { id: 'copyClips', label: 'Copy clips', group: 'Edit', run: ({ store }) => { const n = actions.copySelectedClips(store); if (n) toast(`${n} clip${n > 1 ? 's' : ''} copied`); } },
  { id: 'pasteClips', label: 'Paste clips', group: 'Edit', run: ({ store }) => { const n = actions.pasteClips(store); if (n) toast(`${n} clip${n > 1 ? 's' : ''} pasted`); } },
  { id: 'quantizeNotes', label: 'Quantize notes to 1/16', group: 'Edit', run: ({ store }) => {
    const selected = selectedTrackFor(store);
    const track = selected && selected.kind === 'instrument' ? selected : store.project.tracks.find((t) => t.kind === 'instrument');
    if (!track) { toast('No instrument track yet'); return; }
    actions.quantizeNotes(store, track.id, TICKS_PER_QUARTER / 4);
  } },

  // Tracks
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

  // Mix
  { id: 'mute', label: 'Mute / unmute selected track', group: 'Mix', run: ({ store }) => toggleTrackField(store, 'mute', 'Mute') },
  { id: 'solo', label: 'Solo / unsolo selected track', group: 'Mix', run: ({ store }) => toggleTrackField(store, 'solo', 'Solo') },
  { id: 'clearSolo', label: 'Clear all solo', group: 'Mix', run: ({ store }) => store.do('Clear solo', (draft) => { for (const t of draft.tracks) t.solo = false; }) },
  { id: 'insertEQ', label: 'Insert Tune EQ on selected track', group: 'Mix', run: ({ store }) => insertOnSelected(store, 'eq') },
  { id: 'insertComp', label: 'Insert Tune Comp on selected track', group: 'Mix', run: ({ store }) => insertOnSelected(store, 'comp') },
  { id: 'insertDeEsser', label: 'Insert Tune De-Esser on selected track', group: 'Mix', run: ({ store }) => insertOnSelected(store, 'deesser') },
  { id: 'insertGate', label: 'Insert Tune Gate on selected track', group: 'Mix', run: ({ store }) => insertOnSelected(store, 'gate') },

  // View & project
  { id: 'mix', label: 'Toggle Arrange / Mix view', group: 'View', run: ({ store, app }) => app.setView(store.view === 'mix' ? 'arrange' : 'mix') },
  { id: 'arrangeView', label: 'Arrange view', group: 'View', run: ({ app }) => app.setView('arrange') },
  { id: 'routingView', label: 'Routing view', group: 'View', run: ({ app }) => app.setView('routing') },
  { id: 'zoomIn', label: 'Zoom in', group: 'View', run: ({ app }) => app.zoom(1) },
  { id: 'zoomOut', label: 'Zoom out', group: 'View', run: ({ app }) => app.zoom(-1) },
  { id: 'save', label: 'Save project', group: 'Project', run: ({ app }) => app.saveProject() },
  { id: 'exportMix', label: 'Export mixdown…', group: 'Project', run: ({ app }) => app.exportMix() },
  { id: 'voice', label: 'Voice commands & command palette', group: 'Project', run: ({ app }) => app.openVoice() },
  { id: 'shortcuts', label: 'Shortcuts & macros…', group: 'Project', run: ({ app }) => app.openShortcuts?.() },
];

export const COMMAND_GROUPS = ['Transport', 'Edit', 'Tracks', 'Mix', 'View', 'Project'];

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
    steps: ['addAudioTrack', 'insertEQ', 'insertComp', 'insertDeEsser'],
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
  try {
    localStorage.setItem(MACROS_KEY, JSON.stringify(list));
  } catch (error) { /* storage unavailable */ }
  return list;
}

/** All macros: the built-in examples first, then the user's own. */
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

/** Rows for the shortcuts dialog: every command plus every macro. */
export function commandEntries() {
  const commands = COMMANDS.filter((command) => !command.internal).map((command) => ({
    id: command.id,
    label: command.label,
    group: command.group,
    hint: command.description || '',
    shortcutId: command.id,
  }));
  const macros = allMacros().map((macro) => ({
    id: macro.shortcutId,
    label: macro.name,
    group: 'Macros',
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

/** Runs one command id or `macro:<id>` entry. Returns false when unknown. */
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

/** Looks up a shortcut assignment and runs whatever it is bound to. */
export function runShortcut(shortcutId, ctx) {
  return runCommand(shortcutId, ctx);
}

export function hasCommand(id) {
  return COMMAND_MAP.has(id) || !!findMacroByShortcutId(id);
}
