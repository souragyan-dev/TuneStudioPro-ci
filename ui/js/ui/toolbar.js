// Top toolbar: transport, LED position display, tempo, view switch, project actions.

import { el, fmtDb } from '../controls.js';
import { formatBars, formatTime } from '../store.js';
import { updateTempo, updateTimeSignature, setLoop } from '../actions.js';
import { formatSmpte } from '../post.js';

const ICONS = {
  play: 'M8 5v14l11-7z',
  pause: 'M6 5h4v14H6zm8 0h4v14h-4z',
  stop: 'M6 6h12v12H6z',
  record: 'M12 6a6 6 0 100 12 6 6 0 000-12z',
  loop: 'M17 2l4 4-4 4V7H8a4 4 0 00-4 4H2a6 6 0 016-6h9V2zM7 22l-4-4 4-4v3h9a4 4 0 004-4h2a6 6 0 01-6 6H7v3z',
  home: 'M6 6h2v12H6zm3.5 6L18 18V6z',
  undo: 'M12 5V1L7 6l5 5V7a6 6 0 11-6 6H4a8 8 0 108-8z',
  redo: 'M12 5V1l5 5-5 5V7a6 6 0 106 6h2a8 8 0 10-8-8z',
  mic: 'M12 14a3 3 0 003-3V6a3 3 0 00-6 0v5a3 3 0 003 3zm5-3a5 5 0 01-10 0H5a7 7 0 006 6.92V20h2v-2.08A7 7 0 0019 11h-2z',
};

function icon(kind) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[kind]);
  svg.append(path);
  return svg;
}

export function createToolbar({ store, engine, app }) {
  const root = document.getElementById('toolbar');
  let displayMode = 'bars';

  const btnHome = el('button', { class: 'tb-btn sm', title: 'Return to start', onclick: () => engine.seek(0) }, icon('home'));
  const btnPlay = el('button', { class: 'tb-btn play', title: 'Play / Pause (Space)', onclick: () => app.togglePlay() }, icon('play'));
  const btnStop = el('button', { class: 'tb-btn', title: 'Stop', onclick: () => app.stop() }, icon('stop'));
  const btnRec = el('button', { class: 'tb-btn rec', title: 'Record (R)', onclick: () => app.toggleRecord() }, icon('record'));
  const btnLoop = el('button', { class: 'tb-btn sm loop', title: 'Loop (L)', onclick: () => setLoop(store, { enabled: !store.project.loop.enabled }) }, icon('loop'));
  const btnVoice = el('button', { class: 'tb-btn sm', title: 'Voice & command palette (Ctrl/Cmd+K)', onclick: () => app.openVoice() }, icon('mic'));

  const posMainCap = el('div', { class: 'cap' }, 'BAR');
  const posMainVal = el('div', { class: 'val' }, '001.1.00');
  const posMain = el('div', {
    class: 'display-cell big',
    title: 'Click to switch Bars / Time / Samples / SMPTE',
    style: { cursor: 'pointer' },
    onclick: () => {
      displayMode = displayMode === 'bars' ? 'time' : displayMode === 'time' ? 'samples' : displayMode === 'samples' ? 'smpte' : 'bars';
    },
  }, posMainCap, posMainVal);
  const posSubVal = el('div', { class: 'val' }, '00:00.00');
  const posSub = el('div', { class: 'display-cell hide-narrow' }, el('div', { class: 'cap' }, 'Time'), posSubVal);

  const tempoInput = el('input', {
    class: 'val',
    type: 'number', min: '20', max: '300', step: '0.1', value: String(store.project.tempo.bpm),
    style: { width: '64px', background: 'transparent', border: 'none', padding: 0, color: 'inherit', font: 'inherit', outline: 'none' },
    title: 'Tempo (BPM)',
    onchange: () => updateTempo(store, tempoInput.value),
    onkeydown: (e) => { if (e.key === 'Enter') tempoInput.blur(); },
  }, );
  const tempoCell = el('div', { class: 'display-cell' }, el('div', { class: 'cap' }, 'Tempo'), tempoInput);

  const sigNum = el('select', { class: 'sig-select', title: 'Time signature', onchange: () => updateTimeSignature(store, sigNum.value, sigDen.value) });
  [2, 3, 4, 5, 6, 7, 9, 12].forEach((n) => sigNum.append(el('option', { value: n }, String(n))));
  const sigDen = el('select', { class: 'sig-select', title: 'Beat unit', onchange: () => updateTimeSignature(store, sigNum.value, sigDen.value) });
  [4, 8, 16].forEach((n) => sigDen.append(el('option', { value: n }, String(n))));
  const sigCell = el('div', { class: 'display-cell hide-narrow' }, el('div', { class: 'cap' }, 'Signature'),
    el('div', { class: 'val', style: { display: 'flex', gap: '2px', fontSize: '13px' } }, sigNum, el('span', { style: { color: '#6c6046' } }, '/'), sigDen));

  const WORKSPACES = [['arrange', 'Arrange'], ['mix', 'Mix'], ['master', 'Master'], ['analysis', 'Analysis'], ['routing', 'Routing']];
  const viewButtons = new Map();
  const viewSwitch = el('div', { class: 'seg ws-seg' });
  for (const [id, label] of WORKSPACES) {
    const btn = el('button', { class: 'seg-btn', title: `${label} workspace`, onclick: () => app.setView(id) }, label);
    viewButtons.set(id, btn);
    viewSwitch.append(btn);
  }

  const btnSecond = el('button', { class: 'btn sm', title: 'Mixer on second display — opens the Mixer in its own window and puts it on the other monitor', onclick: () => app.toggleMixerWindow?.() }, '2nd Screen');
  const btnBrowser = el('button', { class: 'btn sm', title: 'Browser panel', onclick: () => app.togglePanel('browser') }, 'Browser');
  const btnInspector = el('button', { class: 'btn sm', title: 'Inspector panel', onclick: () => app.togglePanel('inspector') }, 'Inspector');
  const btnAudio = el('button', { class: 'btn sm', title: 'Audio settings: device, buffer, sample rate', onclick: () => app.openAudioSettings() }, 'Audio');
  const btnSession = el('button', { class: 'btn sm', title: 'Session: snapshots, cue mixes, journal, delivery', onclick: () => app.openSession() }, 'Session');
  const btnTuning = el('button', { class: 'btn sm', title: 'Tuning & microtonal: quarter-tone, koron/sori, custom', onclick: () => app.openTuning() }, 'Tuning');
  const btnProject = el('button', { class: 'btn sm hide-narrow', title: 'Project manager: versions, groups, markers, tempo map, freeze, shortcuts', onclick: () => app.openProjectManager() }, 'Project');

  const btnUndo = el('button', { class: 'tb-btn sm hide-narrow', title: 'Undo (Ctrl+Z)', onclick: () => app.undo() }, icon('undo'));
  const btnRedo = el('button', { class: 'tb-btn sm hide-narrow', title: 'Redo (Ctrl+Shift+Z)', onclick: () => app.redo() }, icon('redo'));
  const btnHistory = el('button', { class: 'btn sm hide-narrow', title: 'Undo history', onclick: () => app.showHistory() }, 'History');

  const btnSave = el('button', { class: 'btn sm', onclick: () => app.saveProject() }, 'Save');
  const btnOpen = el('button', { class: 'btn sm hide-narrow', onclick: () => app.openProject() }, 'Open');
  const btnExport = el('button', { class: 'btn sm active', onclick: () => app.exportMix() }, 'Export');

  const cpuFill = el('i');
  const cpuLabel = el('span', { class: 'readout dim' }, '0%');
  const projName = el('div', { class: 'proj-name', title: 'Click to rename', onclick: () => app.renameProject() }, store.project.name);

  const brand = el('div', { class: 'brand-mark', title: 'Tune Studio Pro' },
    el('span', { class: 'brand-dot' }), 'TUNE');

  const mainRow = el('div', { class: 'tb-row main' },
    brand,
    el('div', { class: 'transport' }, btnHome, btnPlay, btnStop, btnRec, btnLoop, btnVoice),
    el('div', { class: 'display' }, posMain, posSub, tempoCell, sigCell),
    el('div', { class: 'spacer' }),
    el('div', { class: 'tb-group hide-narrow' },
      el('div', { class: 'cpu-bar', title: 'Audio engine load' }, cpuFill), cpuLabel),
  );

  const subRow = el('div', { class: 'tb-row sub' },
    viewSwitch,
    el('div', { class: 'tb-sep' }),
    el('div', { class: 'tb-group' }, btnSecond, btnBrowser, btnInspector, btnAudio, btnSession, btnTuning, btnProject),
    el('div', { class: 'spacer' }),
    projName,
    el('div', { class: 'tb-group' }, btnUndo, btnRedo, btnHistory, btnSave, btnOpen, btnExport),
  );

  root.append(mainRow, subRow);

  function refresh() {
    const p = store.project;
    projName.textContent = `${p.name}${store.dirty ? ' •' : ''}`;
    tempoInput.value = String(p.tempo.bpm);
    sigNum.value = String(p.tempo.timeNumerator);
    sigDen.value = String(p.tempo.timeDenominator);
    btnLoop.classList.toggle('active', !!p.loop.enabled);
    viewButtons.get('arrange')?.classList.toggle('active', store.view === 'arrange');
    viewButtons.get('mix')?.classList.toggle('active', store.view === 'mix');
    for (const [id, btn] of viewButtons) btn.classList.toggle('active', store.view === id);
    btnBrowser.classList.toggle('active', store.panels.browser);
    btnInspector.classList.toggle('active', store.panels.inspector);
    btnSecond.classList.toggle('active', !!(app.isMixerWindowOpen?.() || app.isSecondScreenEnabled?.()));
    btnUndo.classList.toggle('active', store.undoTree.canUndo());
    btnRedo.classList.toggle('active', store.undoTree.canRedo());
    btnHistory.textContent = `History ${store.undoTree.nodes.length}`;
  }

  function refreshTransport() {
    const playing = store.transport.playing;
    btnPlay.replaceChildren(icon(playing ? 'pause' : 'play'));
    btnPlay.classList.toggle('active', playing);
    btnRec.classList.toggle('active', store.transport.recording);
  }

  function tick(now) {
    const project = store.project;
    const sample = engine.positionEstimate(now);
    const sr = project.sampleRate;
    const bpm = project.tempo.bpm;
    const ticks = Math.round((sample * bpm * 960) / (sr * 60));
    const bars = formatBars(ticks, project);
    const time = formatTime(sample / sr);

    if (displayMode === 'bars') {
      posMainCap.textContent = 'Bar · Beat';
      posMainVal.textContent = bars;
      posSubVal.textContent = time;
    } else if (displayMode === 'time') {
      posMainCap.textContent = 'Time';
      posMainVal.textContent = time;
      posSubVal.textContent = bars;
    } else if (displayMode === 'samples') {
      posMainCap.textContent = 'Samples';
      posMainVal.textContent = String(Math.max(0, Math.round(sample)));
      posSubVal.textContent = time;
    } else {
      posMainCap.textContent = `SMPTE ${project.video?.fps || 25}`;
      posMainVal.textContent = formatSmpte(sample / sr, project.video?.fps || 25);
      posSubVal.textContent = bars;
    }

    const cpu = Math.min(100, store.cpu || 0);
    if (cpuFill) cpuFill.style.width = `${cpu}%`;
    if (cpuLabel) cpuLabel.textContent = `${cpu}%`;
  }

  store.on('project', refresh);
  store.on('transport', refreshTransport);
  store.on('view', refresh);
  store.on('selection', refresh);
  store.on('pref', refresh);

  refresh();
  refreshTransport();
  return { tick, refresh, refreshTransport };
}
