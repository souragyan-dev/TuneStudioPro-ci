// Tune Studio Pro — application bootstrap: store, engine, panels, status bar and
// the dialogs (export, recovery, project open/save).

import {
  Store, createProject, createTrack, createClip, ticksToSamples, samplesToTicks,
  TICKS_PER_QUARTER, barTicks, formatBars, formatTime, newId,
} from './store.js';
import { el, toast, openDialog, promptDialog, clamp, fmtDb } from './controls.js';
import { AudioEngine } from './audio/engine.js';
import { NativeEngine } from './audio/engine-native.js';
import { createHostBridge, base64ToBytes } from './host.js';
import { exportMixdown } from './audio/export.js';
import {
  ensureBuiltin, mediaRegistry, registerRecording, resampleChannels, registerEntry,
} from './media.js';
import { openAudioSettingsDialog, openSessionDialog, openInsertDialog } from './dialogs.js';
import { openTuningDialog } from './ui/tuningdialog.js';
import { openIOSetupDialog } from './ui/iosetupdialog.js';
import { openProjectManagerDialog } from './ui/projectmanager.js';
import { openSurroundDialog } from './ui/surrounddialog.js';
import { openControllerDialog } from './ui/controllerdialog.js';
import { openCloudDialog } from './ui/clouddialog.js';
import { openMidiToolsDialog } from './ui/miditools.js';
import { openVocalToolsDialog } from './ui/vocaltools.js';
import { openShortcutsDialog } from './ui/shortcuts.js';
import { openExportDialog } from './ui/exportdialog.js';
import { openSongSetupDialog } from './ui/songsetupdialog.js';
import { openPreferencesDialog } from './ui/preferencesdialog.js';
import { openPluginManagerDialog } from './ui/pluginmanagerdialog.js';
import { saveSessionTemplate } from './cloud.js';
import { createMenuBar } from './ui/menubar.js';
import {
  saveProjectBundle, openProjectBundle, writeAutosave, readAutosave, restoreAutosaveMedia, clearAutosave,
} from './projectfile.js';
import { createToolbar } from './ui/toolbar.js';
import { createBrowser } from './ui/browser.js';
import { createInspector } from './ui/inspector.js';
import { createTimeline } from './ui/timeline.js';
import { createEditor } from './ui/editor.js';
import { createMixerUI } from './ui/mixer.js';
import { createKeys } from './ui/keys.js';
import { createVoiceUI } from './ui/voice.js';
import { showHistoryDialog } from './ui/undopanel.js';
import { createMcuBridge, isMcuDevice } from './mcu.js';
import { createVideoPanel } from './post.js';
import { createMasteringView } from './ui/mastering.js';
import { createAnalysisView } from './ui/analysisview.js';
import { createRoutingView } from './ui/routing.js';
import { createSessionBridge } from './sessionbridge.js';
import { createMultiWindow } from './multiwindow.js';
import { applySavedAppearance } from './theme.js';
import * as actions from './actions.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ── Hide / Show overlay (Tune Studio app menu) ───────────────────────────
function ensureHiddenOverlay() {
  let overlay = document.getElementById('app-hidden-overlay');
  if (overlay) return overlay;
  const message = el('div', { class: 'hidden-message' }, 'Tune Studio Pro is hidden.');
  const button = el('button', { class: 'btn sm active', onclick: () => hideAppHidden() }, 'Show Tune Studio');
  overlay = el('div', { id: 'app-hidden-overlay', class: 'app-hidden-overlay', hidden: true },
    el('div', { class: 'hidden-brand' }, 'TUNE STUDIO PRO'),
    message, button);
  overlay.addEventListener('click', () => hideAppHidden());
  document.body.append(overlay);
  return overlay;
}

function showAppHidden(message) {
  const overlay = ensureHiddenOverlay();
  overlay.querySelector('.hidden-message').textContent = message;
  overlay.hidden = false;
  document.body.classList.add('app-hidden-mode');
}

function hideAppHidden() {
  const overlay = document.getElementById('app-hidden-overlay');
  if (overlay) overlay.hidden = true;
  document.body.classList.remove('app-hidden-mode');
}

// ── recent files, saved versions, revert (Tune Studio menu) ──────────────
const RECENT_KEY = 'tune.recent.v1';
const LASTSAVE_KEY = 'tune.lastsave.v1';

function readRecentFiles() {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (error) { return []; }
}

function rememberRecent(project) {
  try {
    const list = readRecentFiles().filter((entry) => entry.name !== project.name);
    list.unshift({ name: project.name, at: Date.now(), project: structuredClone(project) });
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 6)));
  } catch (error) { /* storage full or unavailable */ }
}

function readProjectVersions(projectName) {
  try {
    const all = JSON.parse(localStorage.getItem('tune.snapshots.v1') || '{}');
    return Array.isArray(all[projectName]) ? all[projectName] : [];
  } catch (error) { return []; }
}

function openRestoreVersionDialog() {
  const versions = readProjectVersions(store.project.name);
  const body = el('div');
  if (!versions.length) {
    body.append(el('div', { class: 'empty-note' }, 'No saved versions yet. Use Save New Version… to create one.'));
  } else {
    const list = el('div', { class: 'undo-tree' });
    for (const version of versions) {
      list.append(el('div', { class: 'undo-node', style: { paddingLeft: '8px', cursor: 'default' } },
        el('span', {}, `${version.name}${version.description ? ` · ${version.description}` : ''}`),
        el('span', { class: 'branch-tag', style: { flex: '1', textAlign: 'right' } }, new Date(version.at).toLocaleString()),
        el('button', {
          class: 'btn sm active', style: { height: '20px' },
          onclick: () => {
            store.replaceProject(structuredClone(version.project), `Restore version · ${version.name}`);
            toast(`Restored: ${version.name}`);
            dlg.close();
          },
        }, 'Restore')));
    }
    body.append(list);
  }
  const dlg = openDialog({
    title: `Restore Version · ${store.project.name}`,
    body,
    width: 'min(560px, 100%)',
    footer: [el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Close')],
  });
  return dlg;
}

const store = new Store();
store.panels = {
  browser: window.innerWidth > 900,
  inspector: window.innerWidth > 900,
  editor: true,
};
// Inside the desktop app (macOS / Windows) the C++ engine owns the audio device;
// in the browser preview the WebAudio engine does. Same interface either way.
const hostBridge = createHostBridge();
const engine = hostBridge ? new NativeEngine(store, hostBridge) : new AudioEngine(store);
const mainEl = document.querySelector('.main');
const arrangeEl = document.getElementById('arrange');
const mixerEl = document.getElementById('mixer');
const masteringEl = document.getElementById('mastering');
const analysisEl = document.getElementById('analysis');
const routingEl = document.getElementById('routing');
const statusEl = document.getElementById('statusbar');

let toolbar = null;
let timeline = null;
let editorUI = null;
let browserUI = null;
let inspectorUI = null;
let mixerUI = null;
let masteringUI = null;
let analysisUI = null;
let routingUI = null;
let voiceUI = null;
let sessionBridge = null;
let multiWindow = null;

// ── panels and view ──────────────────────────────────────────────────────
function applyPanels() {
  mainEl.classList.toggle('no-browser', !store.panels.browser);
  mainEl.classList.toggle('no-inspector', !store.panels.inspector);
}

const VIEW_ELEMENTS = { arrange: arrangeEl, mix: mixerEl, master: masteringEl, analysis: analysisEl, routing: routingEl };

function setView(view) {
  const target = VIEW_ELEMENTS[view] ? view : 'arrange';
  store.view = target;
  for (const [id, node] of Object.entries(VIEW_ELEMENTS)) {
    if (node) node.hidden = id !== target;
  }
  store.emit('view');
}

// ── media preparation ────────────────────────────────────────────────────
async function prepareMedia(project) {
  for (const media of project.media || []) {
    const existing = mediaRegistry.get(media.id);
    if (existing && existing.sampleRate === project.sampleRate) continue;
    if (media.kind === 'builtin' || (media.id || '').startsWith('builtin:')) {
      await ensureBuiltin(media.builtinId || media.id, project.sampleRate);
    }
  }
}

// ── recording ────────────────────────────────────────────────────────────
async function toggleRecord() {
  if (store.transport.recording) {
    store.transport.recording = false;
    store.emit('transport');
    engine.stopRecording();
    engine.stop();
    return;
  }
  try {
    await engine.ensure();
    const project = store.project;
    if (store.record.countIn) {
      const beatMs = 60000 / project.tempo.bpm;
      const beats = project.tempo.timeNumerator;
      for (let i = 0; i < beats; i++) {
        engine.click(i === 0);
        await sleep(beatMs);
      }
    }
    await engine.startRecording({
      channels: store.record.inputChannels || 1,
      monitor: store.record.monitor,
    });
    store.transport.recording = true;
    store.emit('transport');
    if (!store.transport.playing) await engine.play();
  } catch (error) {
    console.warn(error);
    toast(error?.message ? `Recording: ${error.message}` : 'Could not open the audio input');
  }
}

store.on('recorded', async (data) => {
  store.transport.recording = false;
  store.emit('transport');
  if (!data) {
    toast('Nothing was recorded');
    return;
  }
  const project = store.project;
  const sr = project.sampleRate;
  const bpm = project.tempo.bpm;

  let channels = data.channels;
  if (data.sampleRate !== sr) {
    channels = await resampleChannels(channels, data.sampleRate, sr);
  }

  const takeNumber = project.tracks.filter((t) => t.name.startsWith('Take')).length + 1;
  const entry = registerRecording(channels, sr, `Take ${takeNumber}`);

  let startTick = Math.max(0, samplesToTicks(data.startSample, bpm, sr));
  let lengthTicks = Math.max(1, Math.round((entry.seconds * bpm * TICKS_PER_QUARTER) / 60));
  let offsetTicks = 0;

  if (store.record.punch && project.loop.enabled && project.loop.endTicks > project.loop.startTicks) {
    const pStart = project.loop.startTicks;
    const pEnd = project.loop.endTicks;
    const clipEnd = startTick + lengthTicks;
    const from = Math.max(startTick, pStart);
    const to = Math.min(clipEnd, pEnd);
    if (to > from) {
      offsetTicks = from - startTick;
      startTick = from;
      lengthTicks = to - from;
    } else {
      toast('The take does not overlap the punch range');
      return;
    }
  }

  const clip = createClip({
    name: entry.name,
    source: entry.id,
    startTicks: startTick,
    lengthTicks,
    offsetTicks,
  });

  let targetTrackId = null;
  store.do('Record take', (draft) => {
    let track = draft.tracks.find((t) => t.armed) || null;
    if (!track) {
      track = createTrack(draft.tracks.length, entry.name);
      draft.tracks.push(track);
    }
    track.clips.push(clip);
    draft.media.push({ id: entry.id, name: entry.name, kind: 'record', category: 'Recordings' });
    targetTrackId = track.id;
  });
  if (targetTrackId) store.selectTrack(targetTrackId);
  store.selectClips([clip.id]);
  toast(`Recorded ${entry.name} (${entry.seconds.toFixed(2)}s)`);
});

// ── project actions ──────────────────────────────────────────────────────
async function saveProject() {
  try {
    const name = await saveProjectBundle(store);
    try {
      localStorage.setItem(LASTSAVE_KEY, JSON.stringify(store.project));
      rememberRecent(store.project);
    } catch (error) { /* storage full */ }
    toast(`Saved ${name}`);
    toolbar?.refresh();
  } catch (error) {
    toast(`Save failed: ${error.message}`);
  }
}

async function openProjectBytes(bytes) {
  try {
    const project = await openProjectBundle(bytes, ensureBuiltin);
    await prepareMedia(project);
    engine.sentSources.clear();
    store.replaceProject(project, 'Open project');
    rememberRecent(project);
    toast(`Opened ${project.name}`);
    toolbar?.refresh();
  } catch (error) {
    console.warn(error);
    toast(`Could not open: ${error.message}`);
  }
}

function openProject() {
  if (hostBridge) {
    hostBridge.openFile();
    return;
  }
  const input = el('input', { type: 'file', accept: '.zip,.tune.zip,application/zip', style: { display: 'none' } });
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.remove();
    if (!file) return;
    await openProjectBytes(await file.arrayBuffer());
  });
  document.body.append(input);
  input.click();
}

function exportMix() {
  return openExportDialog({ store, app, tab: 'mixdown' });
}

function legacyExportMix() {
  const depthSelect = el('select', { class: 'input' },
    el('option', { value: '24' }, '24-bit PCM (delivery standard)'),
    el('option', { value: '32' }, '32-bit float (mastering)'),
  );
  const rangeSelect = el('select', { class: 'input' },
    el('option', { value: 'all' }, 'Whole project'),
    el('option', { value: 'loop' }, 'Loop range'),
  );
  if (!store.project.loop.enabled) rangeSelect.querySelector('option[value="loop"]').disabled = true;

  const dialog = openDialog({
    title: 'Export mixdown',
    body: el('div', {},
      el('div', { class: 'form-row' }, el('span', { class: 'mini-label' }, 'Format'), depthSelect),
      el('div', { class: 'form-row' }, el('span', { class: 'mini-label' }, 'Range'), rangeSelect),
      el('div', { class: 'hint-text' },
        'Renders through the same mixer the worklet uses, prints a loudness report (BS.1770 / EBU R128) and downloads the WAV file.'),
    ),
    footer: [
      el('button', { class: 'btn', onclick: () => dialog.close() }, 'Cancel'),
      el('button', {
        class: 'btn active',
        onclick: async () => {
          const bitDepth = Number(depthSelect.value);
          const useLoop = rangeSelect.value === 'loop';
          dialog.close();
          toast('Rendering mixdown…');
          await sleep(30);
          try {
            const result = await exportMixdown(store, {
              bitDepth,
              range: useLoop ? { startTicks: store.project.loop.startTicks, endTicks: store.project.loop.endTicks } : null,
            });
            const lufs = Number.isFinite(result.lufsI) ? `${result.lufsI.toFixed(1)} LUFS` : '—';
            const tp = Number.isFinite(result.truePeakDb) ? `${result.truePeakDb.toFixed(2)} dBTP` : '—';
            const report = openDialog({
              title: 'Mixdown ready',
              body: el('div', {},
                el('div', { class: 'hint-text' }, `${result.filename}`),
                el('div', { class: 'lufs-readout', style: { padding: '10px 0 0' } },
                  el('div', {}, el('div', { class: 'cap' }, 'Duration'), el('div', { class: 'val' }, `${result.seconds.toFixed(1)}s`)),
                  el('div', {}, el('div', { class: 'cap' }, 'Integrated'), el('div', { class: 'val' }, lufs)),
                  el('div', {}, el('div', { class: 'cap' }, 'True peak'), el('div', { class: 'val' }, tp)),
                )),
              footer: [el('button', { class: 'btn active', onclick: () => report.close() }, 'Close')],
            });
          } catch (error) {
            toast(error.message || 'Export failed');
          }
        },
      }, 'Export'),
    ],
  });
}

// ── status bar ───────────────────────────────────────────────────────────
function buildStatusBar() {
  const snapSelect = el('select', { title: 'Snap to grid', onchange: (e) => { store.snap = e.target.value; } });
  for (const [value, label] of [['bar', 'Snap: Bar'], ['beat', 'Snap: Beat'], ['half', 'Snap: 1/2 Beat'], ['quarter', 'Snap: 1/4 Beat'], ['off', 'Snap: Off']]) {
    const option = el('option', { value }, label);
    if (value === store.snap) option.selected = true;
    snapSelect.append(option);
  }

  const makeToggle = null;

  const countInBtn = el('button', { class: 'btn sm', title: 'One bar of clicks before recording', onclick: () => { store.record.countIn = !store.record.countIn; countInBtn.classList.toggle('active', store.record.countIn); } }, 'Count-in');
  const monitorBtn = el('button', { class: 'btn sm', title: 'Monitor the audio input while recording', onclick: () => { store.record.monitor = !store.record.monitor; monitorBtn.classList.toggle('active', store.record.monitor); } }, 'Monitor');
  const punchBtn = el('button', { class: 'btn sm', title: 'Punch in/out using the loop range', onclick: () => { store.record.punch = !store.record.punch; punchBtn.classList.toggle('active', store.record.punch); } }, 'Punch');

  const hint = el('div', { class: 'hint' }, 'Press Space to play, R to record, S to split. Drag sounds from the browser onto the timeline.');
  const engineLabel = el('span', { class: 'sb-item readout dim' }, 'Audio engine idle');

  statusEl.append(
    hint,
    el('span', { class: 'sb-item' }, countInBtn, monitorBtn, punchBtn),
    el('span', { class: 'sb-item' }, snapSelect),
    el('span', { class: 'sb-item' },
      el('button', { class: 'btn sm', title: 'Zoom out', onclick: () => timeline.zoom(-1) }, '−'),
      el('button', { class: 'btn sm', title: 'Zoom in', onclick: () => timeline.zoom(1) }, '+'),
    ),
    engineLabel,
  );

  store.on('meters', (m) => {
    if (!m) return;
    engineLabel.textContent = engine.ready ? `Engine ${store.project.sampleRate / 1000} kHz · ${Math.round(m.cpu || 0)}%` : 'Audio engine idle';
  });
  store.on('recording', (recording) => {
    engineLabel.textContent = recording ? 'Recording…' : 'Audio engine ready';
  });
}

// ── app object given to the UI modules ───────────────────────────────────
const app = {
  async togglePlay() {
    try {
      if (store.transport.playing) engine.pause();
      else await engine.play();
      toolbar?.refreshTransport();
    } catch (error) {
      toast(error?.message || 'Audio could not start');
    }
  },
  stop() {
    engine.stop();
    toolbar?.refreshTransport();
  },
  toggleRecord,
  setView,
  togglePanel(name) {
    store.panels[name] = !store.panels[name];
    applyPanels();
    store.emit('view');
  },
  undo() { if (!store.undo()) toast('Nothing to undo'); },
  redo() { if (!store.redo()) toast('Nothing to redo'); },
  saveProject,
  openProject,
  exportMix,
  renameProject() {
    promptDialog('Rename project', 'Project name', store.project.name, (value) => {
      if (value.trim()) actions.updateProject(store, { name: value.trim() }, 'Rename project');
    });
  },
  showHistory() { showHistoryDialog(store); },
  dropMediaOnTimeline(entry, x, y) { timeline?.handleMediaDrop(entry, x, y); },
  locateStart() { engine.seek(0); },
  zoom(direction) { timeline?.zoom(direction); },
  zoomToFit() { timeline?.zoomToFit?.(); },
  openAudioSettings() { openAudioSettingsDialog({ store, engine, hostBridge }); },
  openIOSetup() { openIOSetupDialog({ store, engine }); },
  showAutomation(param = 'volume', trackId = null) {
    const track = store.findTrack(trackId || store.selection.trackId);
    if (!track) { toast('Select a track first'); return; }
    if (!track.automation?.[param]) {
      actions.setAutomationMode(store, track.id, param, 'read');
    }
    store.automationLane = { trackId: track.id, param };
    store.emit('automation');
  },
  toggleAutomation() {
    const lane = store.automationLane;
    if (lane && lane.trackId === store.selection.trackId) {
      store.automationLane = null;
      store.emit('automation');
    } else {
      app.showAutomation('volume', store.selection.trackId);
    }
  },
  setAutomationMode(mode, trackId = null) {
    const track = store.findTrack(trackId || store.selection.trackId);
    if (!track) { toast('Select a track first'); return; }
    const param = store.automationLane?.trackId === track.id ? store.automationLane.param : 'volume';
    actions.setAutomationMode(store, track.id, param, mode);
    toast(`Automation: ${mode}`);
  },
  openSession() { openSessionDialog({ store, hostBridge, app, engine }); },
  openTuning() { openTuningDialog({ store, engine }); },
  openShortcuts() { openShortcutsDialog({ store, engine, app }); },
  openProjectManager() { openProjectManagerDialog({ store, engine, app }); },
  openSurround() { openSurroundDialog({ store }); },
  openControllers() { openControllerDialog({ store, app }); },
  openCloud() { openCloudDialog({ store }); },
  openMidiTools() { openMidiToolsDialog({ store, engine }); },
  openVocalTools() { openVocalToolsDialog({ store }); },
  openVoice() { voiceUI?.open(); },
  toggleMixerWindow() { return multiWindow?.toggle() ?? false; },
  openMixerWindow() { return multiWindow?.open() ?? false; },
  closeMixerWindow() { multiWindow?.close(); },
  isMixerWindowOpen() { return !!multiWindow?.isOpen; },
  isSecondScreenEnabled() { return !!multiWindow?.enabled; },
  openVideo() { videoPanel?.toggle(); },
  openInsertEditor(trackId, insertId) { return openInsertDialog({ store, engine, trackId, insertId }); },
  openExportMix() { return openExportDialog({ store, app, tab: 'mixdown' }); },
  openSongSetup() { return openSongSetupDialog({ store, app }); },
  openPreferences() { return openPreferencesDialog({ store, app }); },
  isNativeEngine: !!hostBridge,
  hideWindow() { showAppHidden('Tune Studio Pro is hidden. Click anywhere to bring the interface back.'); },
  hideOthers() { showAppHidden('Other windows are hidden. Click anywhere to show everything again.'); },
  showAll() { hideAppHidden(); },
  async quit() {
    writeAutosave(store);
    toast('Project autosaved.');
    try { window.close(); } catch (error) { /* ignore */ }
    showAppHidden('Tune Studio Pro is ready to quit — you can close this window now (the session was autosaved).');
  },
  saveProjectAs() {
    promptDialog('Save project as', 'Project name', store.project.name, async (value) => {
      const name = String(value || '').trim();
      if (!name) return;
      actions.updateProject(store, { name }, 'Rename project');
      await saveProject();
    });
  },
  saveNewVersion() {
    const list = readProjectVersions(store.project.name);
    promptDialog('Save New Version', 'Version description', `Version ${list.length + 1}`, (description) => {
      try {
        const raw = localStorage.getItem('tune.snapshots.v1');
        const all = raw ? JSON.parse(raw) : {};
        const versions = Array.isArray(all[store.project.name]) ? all[store.project.name] : [];
        const label = `Version ${versions.length + 1}`;
        versions.unshift({
          id: `ver-${Date.now().toString(36)}`,
          name: label,
          description: String(description || '').trim(),
          at: Date.now(),
          project: structuredClone(store.project),
        });
        all[store.project.name] = versions.slice(0, 20);
        localStorage.setItem('tune.snapshots.v1', JSON.stringify(all));
        toast(`Saved ${label}`);
      } catch (error) {
        toast('Could not save the version');
      }
    });
  },
  saveToNewFolder() {
    toast('Saving project bundle to a new folder…');
    saveProject();
  },
  revertSong() {
    try {
      const raw = localStorage.getItem(LASTSAVE_KEY);
      if (!raw) { toast('No saved version to revert to'); return; }
      const project = JSON.parse(raw);
      store.replaceProject(project, 'Revert to last save');
      toast('Reverted to the last saved version');
    } catch (error) {
      toast('Could not revert');
    }
  },
  restoreVersion() { return openRestoreVersionDialog(); },
  newProject() {
    promptDialog('New Project', 'Project name', 'Untitled Session', (value) => {
      const name = String(value || '').trim() || 'Untitled Session';
      engine.sentSources.clear();
      store.replaceProject(createProject(name), 'New project');
      toolbar?.refresh();
      toast(`New project: ${name}`);
    });
  },
  closeSong() {
    writeAutosave(store);
    engine.stop();
    store.replaceProject(createProject('Untitled'), 'Close song');
    toolbar?.refresh();
    toast('Song closed — started a new empty song');
  },
  getRecentFiles() { return readRecentFiles(); },
  async openRecentFile(index) {
    const list = readRecentFiles();
    const entry = list[index];
    if (!entry || !entry.project) { toast('Recent file not found'); return; }
    try {
      const project = structuredClone(entry.project);
      await prepareMedia(project);
      engine.sentSources.clear();
      store.replaceProject(project, `Recent · ${entry.name}`);
      toolbar?.refresh();
      toast(`Opened ${entry.name}`);
    } catch (error) {
      toast(`Could not open ${entry.name}`);
    }
  },
  clearRecentFiles() { try { localStorage.removeItem(RECENT_KEY); } catch (error) { /* ignore */ } toast('Recent files cleared'); },
  saveAsTemplate() {
    promptDialog('Save as template', 'Template name', store.project.name, (value) => {
      const name = String(value || '').trim();
      if (!name) return;
      saveSessionTemplate(store, name);
      toast(`Template “${name}” saved to Cloud → Session library`);
    });
  },
  openPluginManager() { return openPluginManagerDialog({ store, app }); },
  openEditorTab(tab) { editorUI?.showTab?.(tab); },
  openBrowserTab(tab) {
    store.panels.browser = true;
    applyPanels(); store.emit('view');
    browserUI?.showTab?.(tab);
  },
  importAudio() { app.openBrowserTab('files'); browserUI?.importAudio?.(); },
  toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => toast('Full screen is not available here'));
  },
  openExportStems() { return openExportDialog({ store, app, tab: 'stems' }); },
  openExportSelectedStems() {
    const ids = (store.selection.trackIds && store.selection.trackIds.length)
      ? store.selection.trackIds
      : (store.selection.trackId ? [store.selection.trackId] : []);
    return openExportDialog({ store, app, tab: 'stems', selectedTrackIds: ids });
  },
  voiceCommand(text) { return voiceUI ? voiceUI.submit(text) : null; },
  openPluginEditor(insertId) {
    if (hostBridge) hostBridge.openPluginEditor(insertId);
    else toast('VST3 / AU plugins run in the desktop app');
  },
  scanPlugins() {
    if (hostBridge) {
      toast('Scanning plugins…');
      hostBridge.scanPlugins();
    } else toast('VST3 / AU scanning runs in the desktop app');
  },
};

// ── native takes and MIDI input ──────────────────────────────────────────
async function handleNativeTake(message) {
  store.transport.recording = false;
  store.emit('transport');
  try {
    const project = store.project;
    const sr = project.sampleRate;
    const bytes = base64ToBytes(message.data);
    const ctx = new OfflineAudioContext(2, 1, sr);
    const decoded = await ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    const channels = [];
    for (let c = 0; c < Math.min(2, decoded.numberOfChannels); c++) channels.push(decoded.getChannelData(c).slice());
    const takeNumber = project.tracks.filter((t) => t.name.startsWith('Take')).length + 1;
    const entry = registerRecording(channels, decoded.sampleRate, `Take ${takeNumber}`);
    const bpm = project.tempo.bpm;
    const startTick = Math.max(0, samplesToTicks(message.startSample || 0, bpm, sr));
    const lengthTicks = Math.max(1, Math.round((entry.seconds * bpm * TICKS_PER_QUARTER) / 60));
    const clip = createClip({ name: entry.name, source: entry.id, startTicks: startTick, lengthTicks });

    let targetTrackId = null;
    store.do('Record take', (draft) => {
      let track = draft.tracks.find((t) => t.armed);
      if (!track) {
        track = createTrack(draft.tracks.length, entry.name);
        draft.tracks.push(track);
      }
      track.clips.push(clip);
      draft.media.push({ id: entry.id, name: entry.name, kind: 'record', category: 'Recordings' });
      targetTrackId = track.id;
    });
    if (targetTrackId) store.selectTrack(targetTrackId);
    store.selectClips([clip.id]);
    toast(`Recorded ${entry.name} (${entry.seconds.toFixed(2)}s)`);
  } catch (error) {
    console.warn(error);
    toast('The recorded take could not be decoded');
  }
}

// ── MIDI recording: notes played while recording land on the instrument track ──
const pendingNotes = [];

function captureNoteOn(trackId, pitch, velocity) {
  if (!store.transport.recording) return;
  const track = store.findTrack(trackId);
  if (!track || track.kind !== 'instrument') return;
  pendingNotes.push({ trackId, pitch, velocity, tick: store.positionTicks() });
}

function captureNoteOff(trackId, pitch) {
  if (!store.transport.recording) return;
  for (let i = pendingNotes.length - 1; i >= 0; i--) {
    const pending = pendingNotes[i];
    if (pending.trackId !== trackId || pending.pitch !== pitch) continue;
    pendingNotes.splice(i, 1);
    const grid = 30;
    const lengthTicks = Math.max(grid, Math.round((store.positionTicks() - pending.tick) / grid) * grid);
    actions.addNote(store, trackId, actions.createNote({
      tick: pending.tick, pitch: pending.pitch, lengthTicks, velocity: pending.velocity,
    }));
    return;
  }
}

function handleMidiMessage(event) {
  const [status, pitch, velocity] = event.data;
  const kind = status & 0xf0;
  const selected = store.findTrack(store.selection.trackId);
  const target = (selected && selected.kind === 'instrument') ? selected : store.project.tracks.find((t) => t.kind === 'instrument');
  if (!target) return;
  if (kind === 0x90 && velocity > 0) engine.noteOn(target.id, pitch, velocity / 127);
  else if (kind === 0x80 || (kind === 0x90 && velocity === 0)) engine.noteOff(target.id, pitch);
}

function installNoteCapture() {
  if (typeof engine.noteOn !== 'function' || typeof engine.noteOff !== 'function') return;
  const originalOn = engine.noteOn.bind(engine);
  const originalOff = engine.noteOff.bind(engine);
  engine.noteOn = (trackId, pitch, velocity = 0.8) => {
    originalOn(trackId, pitch, velocity);
    captureNoteOn(trackId, pitch, velocity);
  };
  engine.noteOff = (trackId, pitch) => {
    originalOff(trackId, pitch);
    captureNoteOff(trackId, pitch);
  };
  store.on('recorded', () => pendingNotes.length = 0);
}

let videoPanel = null;
const mcuBridge = createMcuBridge({ store, engine, app });

async function initMidiInput() {
  if (typeof navigator === 'undefined' || !navigator.requestMIDIAccess) return;
  try {
    const access = await navigator.requestMIDIAccess();
    const attach = () => {
      for (const input of access.inputs.values()) {
        input.onmidimessage = isMcuDevice(input.name)
          ? (event) => mcuBridge.handle(event.data)
          : handleMidiMessage;
      }
      for (const output of access.outputs.values()) {
        if (isMcuDevice(output.name)) mcuBridge.setOutput(output);
      }
    };
    attach();
    access.onstatechange = attach;
  } catch (error) {
    // MIDI access is optional; the on-screen keyboard still works.
  }
}

// ── boot ─────────────────────────────────────────────────────────────────
async function buildDemoProject() {
  const project = createProject('Demo Session');
  project.tempo.bpm = 120;
  project.loop = { enabled: true, startTicks: 0, endTicks: 8 * TICKS_PER_QUARTER };

  await ensureBuiltin('builtin:loop', project.sampleRate);
  await ensureBuiltin('builtin:pad', project.sampleRate);

  const drums = createTrack(0, 'Drums');
  drums.volumeDb = -3;
  drums.clips.push(createClip({ name: 'Luna Loop 120', source: 'builtin:loop', startTicks: 0, lengthTicks: 8 * TICKS_PER_QUARTER }));

  const pad = createTrack(1, 'Pad');
  pad.volumeDb = -9;
  pad.pan = -0.15;
  pad.sends.reverb = 0.25;
  pad.clips.push(createClip({ name: 'Luna Pad Am', source: 'builtin:pad', startTicks: 0, lengthTicks: 16 * TICKS_PER_QUARTER }));

  const keys = createTrack(2, 'Keys');
  keys.kind = 'instrument';
  keys.volumeDb = -8;
  keys.instrument = { type: 'synth', wave: 'tri', attack: 0.01, sustain: 0.65, release: 0.35, detune: 0.004, level: 0.18 };
  keys.notes = [];
  const progression = [[57, 60, 64], [55, 59, 62], [53, 57, 60], [55, 59, 62]]; // Am – G – F – G
  progression.forEach((chord, bar) => {
    chord.forEach((pitch) => {
      keys.notes.push({
        id: newId('note'), pitch, tick: bar * 4 * TICKS_PER_QUARTER, lengthTicks: 4 * TICKS_PER_QUARTER - 60, velocity: 0.62,
      });
    });
  });

  project.tracks = [drums, pad, keys];
  project.media = [
    { id: 'builtin:loop', name: 'Luna Loop 120', kind: 'builtin', builtinId: 'builtin:loop', category: 'Loops' },
    { id: 'builtin:pad', name: 'Luna Pad Am', kind: 'builtin', builtinId: 'builtin:pad', category: 'Keys' },
  ];
  store.replaceProject(project, 'Demo session');
}

async function offerRecovery() {
  const saved = await readAutosave();
  if (!saved || !saved.project) return;
  const when = new Date(saved.savedAt).toLocaleString();
  const chip = el('div', { class: 'sb-recovery' },
    el('span', { class: 'sb-rec-text' }, `Autosave: ${saved.project.name} · ${when}`),
    el('button', {
      class: 'btn sm ghost',
      onclick: () => { clearAutosave(); chip.remove(); },
    }, 'Discard'),
    el('button', {
      class: 'btn sm active',
      onclick: async () => {
        chip.remove();
        const project = saved.project;
        await prepareMedia(project);
        await restoreAutosaveMedia(project);
        engine.sentSources.clear();
        store.replaceProject(project, 'Autosave');
        toast('Autosave restored');
      },
    }, 'Restore'),
    el('button', { class: 'btn sm ghost', title: 'Keep working without restoring', onclick: () => chip.remove() }, '✕'),
  );
  statusEl.append(chip);
}

async function main() {
  applySavedAppearance();
  applyPanels();
  await buildDemoProject();

  toolbar = createToolbar({ store, engine, app });
  createMenuBar({ store, engine, app });
  timeline = createTimeline({ store, engine, app });
  if (window.innerWidth <= 860) timeline.editorEl.classList.add('collapsed');
  editorUI = createEditor({ store, engine, hostEl: timeline.editorEl });
  browserUI = createBrowser({ store, engine, app });
  inspectorUI = createInspector({ store, engine, app });
  mixerUI = createMixerUI({ store, engine, app });
  masteringUI = createMasteringView({ store, engine, app });
  analysisUI = createAnalysisView({ store, engine, app });
  routingUI = createRoutingView({ store, engine, app });
  createKeys({ store, engine, app });
  installNoteCapture();
  voiceUI = createVoiceUI({ store, engine, app });
  videoPanel = createVideoPanel({ store, engine });
  sessionBridge = createSessionBridge({ store, engine, app });
  multiWindow = createMultiWindow({ store, engine, app, bridge: hostBridge });
  buildStatusBar();
  setView('arrange');
  multiWindow.startAuto();

  store.on('transport', () => toolbar?.refreshTransport());

  const frame = (now) => {
    toolbar?.tick(now);
    timeline?.tick(now);
    if (store.view === 'mix') mixerUI?.tick(now);
    if (store.view === 'master') masteringUI?.tick(now);
    if (store.view === 'analysis') analysisUI?.tick(now);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  setInterval(() => {
    if (store.dirty) writeAutosave(store);
  }, 20000);

  window.addEventListener('beforeunload', () => { writeAutosave(store); });

  // Handy for debugging from the browser console (and for automated smoke tests).
  window.tune = { store, engine, app, voice: voiceUI, get multiWindow() { return multiWindow; }, get sessionBridge() { return sessionBridge; } };
  store.on('open-surround', () => openSurroundDialog({ store }));
  store.on('open-controllers', () => openControllerDialog({ store, app }));
  store.on('open-cloud', () => openCloudDialog({ store }));

  if (hostBridge) {
    window.tuneHostSaveFile = (name, bytes, mime) => hostBridge.saveFile(name, bytes, mime);
    hostBridge.onMessage((message) => {
      switch (message.type) {
        case 'fileContent': {
          const bytes = base64ToBytes(message.data);
          openProjectBytes(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
          break;
        }
        case 'audioInfo':
          store.emit('audioInfo', message);
          break;
        case 'plugins':
          store.scannedPlugins = message.list || [];
          store.emit('plugins');
          browserUI?.refresh();
          toast(`${store.scannedPlugins.length} plugins found`);
          break;
        case 'recordedTake':
          handleNativeTake(message);
          break;
        case 'pluginLatency':
          actions.setInsertLatency(store, message.insertId, message.latencySamples || 0);
          break;
        case 'pluginState':
          actions.setInsertState(store, message.insertId, message.state || null);
          break;
        case 'recorded':
          store.transport.recording = false;
          store.emit('transport');
          break;
        default:
          break;
      }
    });
  }

  await offerRecovery();
  initMidiInput();
}

if (new URLSearchParams(window.location.search).has('mixer')) {
  import('./detachedmixer.js')
    .then((module) => module.startDetachedMixer())
    .catch((error) => { console.error(error); document.body.textContent = `Mixer window error: ${error.message}`; });
} else {
  main().catch((error) => {
    console.error(error);
    toast(`Startup error: ${error.message}`);
  });
}
