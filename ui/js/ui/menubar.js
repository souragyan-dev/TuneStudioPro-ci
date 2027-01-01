// Top menu bar (Fender Studio Pro / Studio One style): Project, Edit, Track,
// Clip, Audio, View, Settings and Help menus with real commands.

import { el, toast, openDialog } from '../controls.js';
import * as actions from '../actions.js';

const MENUS = [
  {
    id: 'project', label: 'Project',
    items: [
      ['New project / templates…', (ctx) => ctx.app.openSession()],
      ['Save project', (ctx) => ctx.app.saveProject()],
      ['Open project…', (ctx) => ctx.app.openProject()],
      null,
      ['Export mixdown…', (ctx) => ctx.app.exportMix()],
      ['Session (snapshots, stems, journal)…', (ctx) => ctx.app.openSession()],
      ['Project manager…', (ctx) => ctx.app.openProjectManager()],
      ['Cloud, review link & library…', (ctx) => ctx.app.openCloud()],
      null,
      ['Rename project…', (ctx) => ctx.app.renameProject()],
    ],
  },
  {
    id: 'edit', label: 'Edit',
    items: [
      ['Undo', (ctx) => ctx.app.undo()],
      ['Redo', (ctx) => ctx.app.redo()],
      ['Undo history…', (ctx) => ctx.app.showHistory()],
      null,
      ['Copy clips', (ctx) => { const n = actions.copySelectedClips(ctx.store); if (n) toast(`${n} clip${n > 1 ? 's' : ''} copied`); }],
      ['Paste clips', (ctx) => { const n = actions.pasteClips(ctx.store); if (n) toast(`${n} clip${n > 1 ? 's' : ''} pasted`); }],
      ['Duplicate clips', (ctx) => actions.duplicateSelectedClips(ctx.store)],
      ['Delete clips', (ctx) => actions.deleteSelectedClips(ctx.store)],
    ],
  },
  {
    id: 'track', label: 'Track',
    items: [
      ['Add audio track', (ctx) => actions.addTrack(ctx.store)],
      ['Add instrument track', (ctx) => actions.addInstrumentTrack(ctx.store)],
      ['Add folder bus', (ctx) => actions.addTrack(ctx.store, null, 'group')],
      ['Add bus', (ctx) => actions.addTrack(ctx.store, null, 'bus')],
      ['Add FX track', (ctx) => actions.addTrack(ctx.store, null, 'fx')],
      ['Add VCA', (ctx) => actions.addTrack(ctx.store, null, 'vca')],
      null,
      ['Folder selected tracks into a bus', (ctx) => {
        const folder = actions.createFolderFromTracks(ctx.store);
        if (!folder) toast('Select one or more tracks to put in a folder');
      }],
      ['Mute selected track', (ctx) => toggleTrack(ctx, 'mute')],
      ['Solo selected track', (ctx) => toggleTrack(ctx, 'solo')],
      ['Arm selected track', (ctx) => toggleTrack(ctx, 'armed')],
      ['Delete selected track', (ctx) => { const t = selectedTrack(ctx); if (t) actions.deleteTrack(ctx.store, t.id); }],
      null,
      ['Track versions & groups…', (ctx) => ctx.app.openProjectManager()],
    ],
  },
  {
    id: 'clip', label: 'Clip',
    items: [
      ['Split at playhead', (ctx) => { if (!actions.splitAtPlayhead(ctx.store)) toast('Move the playhead inside a clip first'); }],
      ['Duplicate', (ctx) => actions.duplicateSelectedClips(ctx.store)],
      ['Delete', (ctx) => actions.deleteSelectedClips(ctx.store)],
      null,
      ['Pitch +1 semitone', (ctx) => shiftPitch(ctx, 1)],
      ['Pitch −1 semitone', (ctx) => shiftPitch(ctx, -1)],
      ['Normalise to −1 dB', (ctx) => processClip(ctx, 'normalize')],
      ['Remove clicks', (ctx) => processClip(ctx, 'declick')],
      ['Trim silence', (ctx) => processClip(ctx, 'trim')],
      null,
      ['Vocal tools (pitch, noise, alignment)…', (ctx) => ctx.app.openVocalTools()],
      ['MIDI tools (drum editor, transforms)…', (ctx) => ctx.app.openMidiTools()],
    ],
  },
  {
    id: 'audio', label: 'Audio',
    items: [
      ['Audio device & recording…', (ctx) => ctx.app.openAudioSettings()],
      ['Tuning & microtonal…', (ctx) => ctx.app.openTuning()],
      ['Controllers & network audio…', (ctx) => ctx.app.openControllers()],
      ['Surround / Atmos…', (ctx) => ctx.app.openSurround()],
      null,
      ['Scan VST3 / AU plugins', (ctx) => ctx.app.scanPlugins()],
      ['MIDI tools…', (ctx) => ctx.app.openMidiTools()],
    ],
  },
  {
    id: 'view', label: 'View',
    items: [
      ['Arrange', (ctx) => ctx.app.setView('arrange')],
      ['Mix', (ctx) => ctx.app.setView('mix')],
      ['Master', (ctx) => ctx.app.setView('master')],
      ['Analysis', (ctx) => ctx.app.setView('analysis')],
      ['Routing', (ctx) => ctx.app.setView('routing')],
      null,
      ['Browser panel', (ctx) => ctx.app.togglePanel('browser')],
      ['Inspector panel', (ctx) => ctx.app.togglePanel('inspector')],
      ['Editor panel', (ctx) => ctx.app.togglePanel('editor')],
      null,
      ['Mixer on second display (timeline stays here)', (ctx) => ctx.app.toggleMixerWindow()],
      ['Close second-display mixer window', (ctx) => ctx.app.closeMixerWindow()],
      null,
      ['Zoom in', (ctx) => ctx.app.zoom(1)],
      ['Zoom out', (ctx) => ctx.app.zoom(-1)],
    ],
  },
  {
    id: 'settings', label: 'Settings',
    items: [
      ['Audio settings…', (ctx) => ctx.app.openAudioSettings()],
      ['Tuning & microtonal…', (ctx) => ctx.app.openTuning()],
      ['Shortcuts & macros…', (ctx) => ctx.app.openShortcuts()],
      ['Controllers (MCU / OSC / EuCon)…', (ctx) => ctx.app.openControllers()],
      ['Network audio (Dante / AES67)…', (ctx) => ctx.app.openControllers()],
      ['Project manager…', (ctx) => ctx.app.openProjectManager()],
    ],
  },
  {
    id: 'help', label: 'Help',
    items: [
      ['Voice commands (Ctrl/Cmd+K)', (ctx) => ctx.app.openVoice()],
      ['About Tune Studio Pro', () => showAbout()],
    ],
  },
];

function selectedTrack(ctx) {
  return ctx.store.findTrack(ctx.store.selection.trackId) || null;
}

function toggleTrack(ctx, field) {
  const track = selectedTrack(ctx);
  if (track) actions.updateTrack(ctx.store, track.id, { [field]: !track[field] }, `Track ${field}`);
}

function shiftPitch(ctx, delta) {
  const clipId = ctx.store.selection.clipIds[0];
  const found = clipId ? ctx.store.findClip(clipId) : null;
  if (!found) { toast('Select a clip first'); return; }
  actions.setClipPitch(ctx.store, clipId, (found.clip.pitchSemitones || 0) + delta);
}

function processClip(ctx, processId) {
  const clipId = ctx.store.selection.clipIds[0];
  const found = clipId ? ctx.store.findClip(clipId) : null;
  if (!found) { toast('Select an audio clip first'); return; }
  const done = actions.processClipSource(ctx.store, clipId, processId);
  toast(done ? 'Process applied' : 'Nothing to process');
}

function showAbout() {
  const body = el('div', { class: 'hint-text', style: { lineHeight: '1.6' } },
    'Tune Studio Pro — a studio-grade DAW for macOS and Windows with a C++20 real-time engine and a local zero-build UI. '
    + 'Arrange, mix, master and deliver sessions with internal DSP plugins, microtonal tuning (12-TET, quarter-tone, Persian koron/sori), '
    + 'surround/Atmos ADM-BWF export, AAF/OMF exchange and studio session tools.');
  const dlg = openDialog({
    title: 'About Tune Studio Pro',
    body,
    footer: [el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Close')],
    width: 'min(420px, 100%)',
  });
}

export function createMenuBar({ store, app }) {
  const root = document.getElementById('menubar');
  if (!root) return;
  root.replaceChildren();
  const ctx = { store, app };
  let openId = null;
  let popup = null;

  const close = () => {
    openId = null;
    if (popup) { popup.remove(); popup = null; }
    for (const b of root.querySelectorAll('.menu-title')) b.classList.remove('open');
  };

  const openMenu = (menu, button) => {
    if (openId === menu.id) { close(); return; }
    close();
    openId = menu.id;
    button.classList.add('open');
    popup = el('div', { class: 'menu-popup', role: 'menu' });
    for (const item of menu.items) {
      if (!item) { popup.append(el('div', { class: 'menu-sep' })); continue; }
      const [label, handler] = item;
      popup.append(el('button', {
        class: 'menu-item', role: 'menuitem',
        onclick: (event) => {
          event.stopPropagation();
          close();
          try { handler(ctx); } catch (error) { toast(error?.message || 'Command failed'); }
        },
      }, label));
    }
    const rect = button.getBoundingClientRect();
    popup.style.left = `${Math.max(6, Math.min(rect.left, window.innerWidth - 266))}px`;
    popup.style.top = `${rect.bottom + 2}px`;
    document.body.append(popup);
  };

  for (const menu of MENUS) {
    const button = el('button', {
      class: 'menu-title',
      onclick: (event) => { event.stopPropagation(); openMenu(menu, button); },
      onpointerenter: () => { if (openId && openId !== menu.id) openMenu(menu, button); },
    }, menu.label);
    root.append(button);
  }
  root.append(el('div', { class: 'menu-spacer' }));
  root.append(el('span', { class: 'menu-brand' }, 'TUNE STUDIO PRO'));

  document.addEventListener('pointerdown', (event) => {
    if (!popup) return;
    if (popup.contains(event.target) || root.contains(event.target)) return;
    close();
  }, true);
  window.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
  window.addEventListener('resize', () => close());
  return { close };
}
