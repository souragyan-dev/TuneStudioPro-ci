// Top menu bar modelled on Studio One: Project, Edit, Track, Event, Audio,
// View, Settings and Help with full submenus wired to real commands.

import { el, toast, openDialog } from '../controls.js';
import * as actions from '../actions.js';
import { COMMANDS, runCommand } from '../macros.js';
import { buildMenuElement } from './popupmenu.js';

const PLUGIN_TYPES = [
  ['Analog emulations', [
    ['compo', 'Tune Opto Comp'], ['compf', 'Tune FET Comp'], ['eqa', 'Tune Tube EQ'],
    ['tapedelay', 'Tune Tape Delay'], ['bbdchorus', 'Tune Analog Chorus'], ['overdrive', 'Tune Tube Drive'],
    ['plate', 'Tune Plate'], ['spring', 'Tune Spring'],
  ]],
  ['Digital', [
    ['eq', 'Tune EQ'], ['lineareq', 'Tune Linear EQ'], ['tilt', 'Tune Tilt EQ'], ['dyneq', 'Tune Dynamic EQ'],
    ['comp', 'Tune Comp'], ['multiband', 'Tune Multipressor'], ['deesser', 'Tune De-Esser'], ['gate', 'Tune Gate'],
    ['expander', 'Tune Expander'], ['transient', 'Tune Transient'], ['delay', 'Tune Delay'],
    ['stereodelay', 'Tune Stereo Delay'], ['chorus', 'Tune Chorus'], ['flanger', 'Tune Flanger'],
    ['phaser', 'Tune Phaser'], ['distortion', 'Tune Distortion'], ['bitcrusher', 'Tune Bit Crusher'],
    ['pitchshifter', 'Tune Pitch Shift'], ['chroma', 'Tune Digital Reverb'],
  ]],
];

function selectedTrack(ctx) {
  return ctx.store.findTrack(ctx.store.selection.trackId) || null;
}

function pluginInsertMenu(ctx) {
  const track = selectedTrack(ctx);
  if (!track) return [['Select a track first', () => toast('Select a track first')]];
  const items = [];
  for (const [groupName, plugins] of PLUGIN_TYPES) {
    items.push('-');
    items.push([groupName, plugins.map(([type, label]) => [label, () => actions.addInsert(ctx.store, track.id, type)])]);
  }
  return items;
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
    + 'Arrange, edit, mix, master and deliver sessions with internal Analog/Digital DSP plugins, microtonal tuning (12-TET, quarter-tone, Persian koron/sori), '
    + 'surround/Atmos ADM-BWF export, AAF/OMF exchange and studio session tools.');
  const dlg = openDialog({
    title: 'About Tune Studio Pro',
    body,
    footer: [el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Close')],
    width: 'min(420px, 100%)',
  });
}

function buildMenus() {
  const command = (id) => (ctx) => runCommand(id, { store: ctx.store, engine: ctx.engine, app: ctx.app });

  const routingItems = (ctx) => {
    const track = selectedTrack(ctx);
    if (!track) return [['Select a track first', () => toast('Select a track first')]];
    const project = ctx.store.project;
    const io = project.io || { inputs: [] };
    const buses = project.tracks.filter((t) => t.id !== track.id && (t.kind === 'bus' || t.kind === 'fx' || t.kind === 'group'));
    const vcas = project.tracks.filter((t) => t.kind === 'vca' && t.id !== track.id);
    const sources = project.tracks.filter((t) => t.id !== track.id && t.kind !== 'vca');
    return [
      ['Input', (io.inputs || []).map((input) => ({
        label: input.name, checked: (track.input || 'in1') === input.id,
        handler: () => actions.updateTrack(ctx.store, track.id, { input: input.id }, 'Track input'),
      }))],
      ['Output', [
        { label: 'Master', checked: !track.outputBus, handler: () => actions.updateTrack(ctx.store, track.id, { outputBus: null }, 'Track output') },
        ...buses.map((bus) => ({
          label: `${bus.kind === 'fx' ? 'FX' : bus.kind === 'group' ? 'Folder' : 'Bus'} · ${bus.name}`,
          checked: track.outputBus === bus.id,
          handler: () => actions.updateTrack(ctx.store, track.id, { outputBus: bus.id }, 'Track output'),
        })),
      ]],
      ['VCA', [
        { label: 'None', checked: !track.vcaId, handler: () => actions.updateTrack(ctx.store, track.id, { vcaId: null }, 'Track VCA') },
        ...vcas.map((vca) => ({ label: vca.name, checked: track.vcaId === vca.id, handler: () => actions.updateTrack(ctx.store, track.id, { vcaId: vca.id }, 'Track VCA') })),
      ]],
      ['Sidechain source', [
        { label: 'None', checked: !track.sidechainId, handler: () => actions.updateTrack(ctx.store, track.id, { sidechainId: null }, 'Sidechain source') },
        ...sources.map((src) => ({ label: src.name, checked: track.sidechainId === src.id, handler: () => actions.updateTrack(ctx.store, track.id, { sidechainId: src.id }, 'Sidechain source') })),
      ]],
      '-',
      ['New Bus — route selected track', () => actions.addBusForTrack(ctx.store, track.id, 'bus')],
      ['New FX Bus — route selected track', () => actions.addBusForTrack(ctx.store, track.id, 'fx')],
      ['New Folder Bus — route selected track', () => actions.addBusForTrack(ctx.store, track.id, 'group')],
      '-',
      ['Audio I/O Setup…', () => ctx.app.openIOSetup()],
    ];
  };

  return [
    {
      id: 'project', label: 'Project',
      items: [
        ['New project / templates…', command('newProject')],
        ['Open project…', command('openProject')],
        ['Save project', command('save')],
        '-',
        ['Export', [
          ['Export Mixdown…', command('exportMix')],
          ['Export Stems…', command('exportStems')],
          ['Export Selected Tracks as Stems…', command('exportSelectedStems')],
          '-',
          ['Session & delivery bundle…', command('splitter')],
        ]],
        ['Project manager…', command('projectManager')],
        ['Cloud, review link & library…', command('cloud')],
        '-',
        ['Rename project…', (ctx) => ctx.app.renameProject()],
      ],
    },
    {
      id: 'edit', label: 'Edit',
      items: [
        ['Undo', command('undo')],
        ['Redo', command('redo')],
        ['Undo history…', command('history')],
        '-',
        ['Cut', command('cutClips')],
        ['Copy', command('copyClips')],
        ['Paste', command('pasteClips')],
        ['Duplicate', command('duplicate')],
        ['Delete', command('delete')],
        '-',
        ['Select all clips', command('selectAllClips')],
        ['Deselect all', command('deselectAll')],
        '-',
        ['Split at playhead', command('split')],
        ['Create crossfades', command('crossfade')],
        ['Quantize notes to 1/16', command('quantizeNotes')],
        '-',
        ['Nudge clip left', command('nudgeLeft')],
        ['Nudge clip right', command('nudgeRight')],
        ['Snap grid: cycle', command('toggleSnap')],
      ],
    },
    {
      id: 'track', label: 'Track',
      items: (ctx) => [
        ['Add Tracks', [
          ['Add Audio Track', command('addAudioTrack')],
          ['Add Instrument Track', command('addInstrumentTrack')],
          ['Add Folder Bus', command('addFolderBus')],
          ['Add Bus', command('addBus')],
          ['Add FX Track', command('addFxTrack')],
          ['Add VCA Group', command('addVca')],
          '-',
          ['Folder Selected Tracks into a Bus', command('folderBus')],
        ]],
        ['Add Insert (selected track)', pluginInsertMenu(ctx)],
        ['Add Send (selected track)', [
          ['Reverb 0%', () => { const t = selectedTrack(ctx); if (t) actions.setSend(ctx.store, t.id, 'reverb', 0); }],
          ['Reverb 25%', () => { const t = selectedTrack(ctx); if (t) actions.setSend(ctx.store, t.id, 'reverb', 0.25); }],
          ['Reverb 50%', () => { const t = selectedTrack(ctx); if (t) actions.setSend(ctx.store, t.id, 'reverb', 0.5); }],
          ['Reverb 100%', () => { const t = selectedTrack(ctx); if (t) actions.setSend(ctx.store, t.id, 'reverb', 1); }],
          '-',
          ['Pre-fader send on / off', command('toggleSendPre')],
        ]],
        ['Routing', routingItems(ctx)],
        ['Automation', [
          ['Show Volume Automation Lane', command('automationVolume')],
          ['Show Pan Automation Lane', command('automationPan')],
          ['Show Reverb Send Lane', command('automationSend')],
          '-',
          ['Mode: Read', command('automationRead')],
          ['Mode: Touch', command('automationTouch')],
          ['Mode: Latch', command('automationLatch')],
          ['Mode: Write', command('automationWrite')],
          ['Mode: Off', command('automationOff')],
        ]],
        ['Mute Selected Track', (ctx) => toggleTrack(ctx, 'mute')],
        ['Solo Selected Track', (ctx) => toggleTrack(ctx, 'solo')],
        ['Arm Selected Track', (ctx) => toggleTrack(ctx, 'armed')],
        ['Clear All Solo', command('clearSolo')],
        ['Mute All Tracks', command('muteAll')],
        ['Unmute All Tracks', command('unmuteAll')],
        '-',
        ['Rename Selected Track…', command('renameTrack')],
        ['Duplicate Selected Track with Clips', command('duplicateTrack')],
        ['Delete Selected Track', command('deleteTrack')],
        '-',
        ['Track versions, groups, markers…', command('projectManager')],
      ],
    },
    {
      id: 'clip', label: 'Event',
      items: [
        ['Split at Playhead', command('split')],
        ['Duplicate', command('duplicate')],
        ['Delete', command('delete')],
        ['Copy', command('copyClips')],
        ['Paste', command('pasteClips')],
        '-',
        ['Pitch +1 semitone', (ctx) => shiftPitch(ctx, 1)],
        ['Pitch −1 semitone', (ctx) => shiftPitch(ctx, -1)],
        ['Normalise to −1 dB', (ctx) => processClip(ctx, 'normalize')],
        ['Remove clicks', (ctx) => processClip(ctx, 'declick')],
        ['Trim silence', (ctx) => processClip(ctx, 'trim')],
        '-',
        ['Fade in', command('fadeIn')],
        ['Fade out', command('fadeOut')],
        ['Create crossfades', command('crossfade')],
        ['Show take lanes', command('toggleLanes')],
        '-',
        ['Vocal tools (pitch, noise, alignment)…', (ctx) => ctx.app.openVocalTools()],
        ['MIDI tools (drum editor, transforms)…', (ctx) => ctx.app.openMidiTools()],
      ],
    },
    {
      id: 'audio', label: 'Audio',
      items: [
        ['Audio device & recording…', command('audioSettings')],
        ['Audio I/O Setup…', command('ioSettings')],
        ['Tuning & microtonal…', command('tuning')],
        ['Controllers & network audio…', command('controllers')],
        ['Surround / Atmos…', command('surround')],
        '-',
        ['Scan VST3 / AU plugins', (ctx) => ctx.app.scanPlugins()],
        ['MIDI tools…', (ctx) => ctx.app.openMidiTools()],
        ['Vocal tools…', (ctx) => ctx.app.openVocalTools()],
        '-',
        ['Plugin management', [
          ['Scan VST3 / AU plugins', (ctx) => ctx.app.scanPlugins()],
          ['Open Patch Browser', (ctx) => { ctx.app.setView('arrange'); ctx.app.togglePanel('browser'); }],
          ['Show plugins in Browser', () => toast('Open Browser → Plugins')],
        ]],
      ],
    },
    {
      id: 'view', label: 'View',
      items: [
        ['Workspaces', [
          ['Arrange', command('viewArrange')],
          ['Mix / Console', command('viewMix')],
          ['Mastering', command('viewMaster')],
          ['Analysis', command('viewAnalysis')],
          ['Routing', command('viewRouting')],
        ]],
        ['Panels', [
          ['Browser panel', command('toggleBrowser')],
          ['Inspector panel', command('toggleInspector')],
          ['Editor panel', command('toggleEditor')],
        ]],
        ['Zoom', [
          ['Zoom in', command('zoomIn')],
          ['Zoom out', command('zoomOut')],
          ['Zoom to fit song', command('zoomFit')],
        ]],
        '-',
        ['Mixer on second display (timeline stays here)', command('secondScreen')],
        ['Close second-display mixer window', (ctx) => ctx.app.closeMixerWindow()],
        '-',
        ['Voice commands & command palette', command('voice')],
        ['Shortcuts & macros…', command('shortcuts')],
      ],
    },
    {
      id: 'settings', label: 'Settings',
      items: [
        ['Audio settings…', command('audioSettings')],
        ['Audio I/O Setup…', command('ioSettings')],
        ['Tuning & microtonal…', command('tuning')],
        ['Shortcuts & macros…', command('shortcuts')],
        ['Controllers (MCU / OSC / EuCon)…', command('controllers')],
        ['Network audio (Dante / AES67)…', command('controllers')],
        ['Surround / Atmos…', command('surround')],
        '-',
        ['Project manager…', command('projectManager')],
        ['Cloud, review & library…', command('cloud')],
        '-',
        ['Reset workspace layout', (ctx) => {
          ctx.store.panels = { browser: window.innerWidth > 900, inspector: window.innerWidth > 900, editor: true };
          ctx.app.setView('arrange');
          ctx.store.emit('view');
          toast('Workspace reset');
        }],
      ],
    },
    {
      id: 'help', label: 'Help',
      items: [
        ['Voice commands (Ctrl/Cmd+K)', command('voice')],
        ['Keyboard shortcuts & Macros…', command('shortcuts')],
        ['Project manager & tools…', command('projectManager')],
        '-',
        ['About Tune Studio Pro', () => showAbout()],
      ],
    },
  ];
}

export function createMenuBar({ store, engine = null, app }) {
  const root = document.getElementById('menubar');
  if (!root) return;
  root.replaceChildren();
  const ctx = { store, engine, app };
  const MENUS = buildMenus();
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
    const items = typeof menu.items === 'function' ? menu.items(ctx) : menu.items;
    popup = buildMenuElement(items, close, ctx);
    popup.classList.add('menu-popup-root');
    popup.style.zIndex = '350';
    popup.style.minWidth = '220px';
    const rect = button.getBoundingClientRect();
    popup.style.left = `${Math.max(6, Math.min(rect.left, window.innerWidth - 296))}px`;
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

export { COMMANDS };
