// Top menu bar modelled on Studio One: Project, Edit, Track, Event, Audio,
// View, Settings and Help with full submenus wired to real commands. Every
// item runs through the same actions as the rest of the app and lands in Undo.

import { el, toast, openDialog, promptDialog } from '../controls.js';
import * as actions from '../actions.js';
import * as tools from '../projecttools.js';
import { TEMPLATES, applyTemplate } from '../templates.js';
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

function selectedClip(ctx) {
  const clipId = ctx.store.selection.clipIds[0];
  return clipId ? ctx.store.findClip(clipId) : null;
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

function withClip(ctx, fn) {
  const found = selectedClip(ctx);
  if (!found) { toast('Select a clip first'); return; }
  fn(found.track, found.clip);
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
      id: 'tunestudio', label: 'Tune Studio',
      items: (ctx) => [
        ['About Tune Studio Pro', () => showAbout()],
        '-',
        ['Preferences…', (context) => context.app.openPreferences()],
        '-',
        ['Services', [
          ['Open Project…', command('openProject')],
          ['Save Project', command('save')],
          ['Export Mixdown…', command('exportMix')],
          ['Import Audio Files…', (context) => context.app.importAudio()],
          ['Voice Command…', command('voice')],
        ]],
        '-',
        ['Hide Tune Studio', (context) => context.app.hideWindow()],
        ['Hide Others', (context) => context.app.hideOthers()],
        ['Show All', (context) => context.app.showAll()],
        '-',
        ['Quit Tune Studio', (context) => context.app.quit()],
      ],
    },
    {
      id: 'file', label: 'File',
      items: (ctx) => [
        ['New Song…', command('newProject')],
        ['New from Template', [
          ...TEMPLATES.map((template) => [`From Template: ${template.name}`, () => {
            promptDialog('New session from template', 'Session name', template.name, (name) => {
              applyTemplate(ctx.store, template.id, String(name || template.name).trim() || template.name);
              toast(`New session: ${template.name}`);
            });
          }]),
        ]],
        ['Open Song…', command('openProject')],
        '-',
        ['Save', command('save')],
        ['Save As…', (context) => context.app.saveProjectAs()],
        ['Save New Version', (context) => context.app.saveNewVersion()],
        ['Save as Template…', (context) => context.app.saveAsTemplate()],
        '-',
        ['Import', [
          ['Audio Files…', (context) => context.app.importAudio()],
          ['Project Bundle (.tune.zip)…', command('openProject')],
          ['Pro Tools Exchange (ZIP)…', (context) => context.app.openSession()],
          ['AAF / OMF…', (context) => context.app.openSession()],
          ['Video / Picture…', (context) => context.app.openVideo()],
        ]],
        ['Export', [
          ['Export Mixdown…', command('exportMix')],
          ['Export Stems…', command('exportStems')],
          ['Export Selected Tracks as Stems…', command('exportSelectedStems')],
          '-',
          ['Surround / Atmos (ADM-BWF)…', command('surround')],
          ['Session & Delivery Bundle…', command('splitter')],
          ['Cloud Review Link & Library…', command('cloud')],
        ]],
        '-',
        ['Song Setup / Project Info…', (context) => context.app.openSongSetup()],
        ['Project Manager…', command('projectManager')],
      ],
    },
    {
      id: 'edit', label: 'Edit',
      items: (ctx) => [
        ['Undo', command('undo')],
        ['Redo', command('redo')],
        ['Undo History…', command('history')],
        '-',
        ['Cut', command('cutClips')],
        ['Copy', command('copyClips')],
        ['Paste', command('pasteClips')],
        ['Duplicate', command('duplicate')],
        ['Delete', command('delete')],
        '-',
        ['Select All Clips', command('selectAllClips')],
        ['Select Track Clips', (context) => {
          const track = selectedTrack(context);
          if (!track) { toast('Select a track first'); return; }
          const count = actions.selectAllOnTrack(context.store, track.id);
          toast(count ? `${count} clip${count > 1 ? 's' : ''} selected` : 'No clips on this track');
        }],
        ['Deselect All', command('deselectAll')],
        '-',
        ['Split at Playhead', command('split')],
        ['Create Crossfades', command('crossfade')],
        ['Crop to Loop', (context) => {
          const count = actions.cropToLoop(context.store);
          toast(count ? `Cropped ${count} clip${count > 1 ? 's' : ''} to loop` : 'Nothing to crop');
        }],
        ['Insert Bar (Silence) at Playhead', (context) => {
          actions.insertBarsAtPlayhead(context.store, 1);
          toast('Inserted 1 bar at the playhead');
        }],
        ['Quantize Notes to 1/16', command('quantizeNotes')],
        '-',
        ['Nudge Clip Left', command('nudgeLeft')],
        ['Nudge Clip Right', command('nudgeRight')],
        ['Snap Grid: Cycle', command('toggleSnap')],
        '-',
        ['Open Editor Tabs', [
          ['Clip Editor', (context) => context.app.openEditorTab('clip')],
          ['MIDI Editor', (context) => context.app.openEditorTab('midi')],
          ['Score Editor', (context) => context.app.openEditorTab('score')],
          ['Automation Editor', (context) => context.app.openEditorTab('automation')],
        ]],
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
          ['Reverb 10%', () => { const t = selectedTrack(ctx); if (t) actions.setSend(ctx.store, t.id, 'reverb', 0.1); }],
          ['Reverb 25%', () => { const t = selectedTrack(ctx); if (t) actions.setSend(ctx.store, t.id, 'reverb', 0.25); }],
          ['Reverb 50%', () => { const t = selectedTrack(ctx); if (t) actions.setSend(ctx.store, t.id, 'reverb', 0.5); }],
          ['Reverb 100%', () => { const t = selectedTrack(ctx); if (t) actions.setSend(ctx.store, t.id, 'reverb', 1); }],
          '-',
          ['Pre-fader Send On / Off', command('toggleSendPre')],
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
        ['Track State', [
          ['Mute / Unmute Selected Track', (context) => toggleTrack(context, 'mute')],
          ['Solo / Unsolo Selected Track', (context) => toggleTrack(context, 'solo')],
          ['Arm / Disarm Selected Track', (context) => toggleTrack(context, 'armed')],
          ['Clear All Solo', command('clearSolo')],
          ['Mute All Tracks', command('muteAll')],
          ['Unmute All Tracks', command('unmuteAll')],
          ['Bypass All Inserts', command('toggleAllInserts')],
        ]],
        ['Freeze / Render Selected Track', async (context) => {
          const track = selectedTrack(context);
          if (!track) { toast('Select a track first'); return; }
          if (track.frozen) { tools.unfreezeTrack(context.store, track.id); toast(`Unfrozen ${track.name}`); return; }
          toast(`Freezing ${track.name}…`);
          const result = await tools.freezeTrack(context.store, track.id);
          toast(result ? `Frozen (${result.seconds.toFixed(1)}s)` : 'Nothing to freeze');
        }],
        '-',
        ['Rename Selected Track…', command('renameTrack')],
        ['Duplicate Selected Track with Clips', command('duplicateTrack')],
        ['Delete Selected Track', command('deleteTrack')],
        ['Track Versions, Groups & Markers…', command('projectManager')],
      ],
    },
    {
      id: 'clip', label: 'Event',
      items: (ctx) => [
        ['Split at Playhead', command('split')],
        ['Duplicate', command('duplicate')],
        ['Delete', command('delete')],
        ['Copy', command('copyClips')],
        ['Cut', command('cutClips')],
        ['Paste', command('pasteClips')],
        '-',
        ['Pitch', [
          ['Pitch +1 semitone', (context) => shiftPitch(context, 1)],
          ['Pitch −1 semitone', (context) => shiftPitch(context, -1)],
          ['Pitch +1 octave', (context) => shiftPitch(context, 12)],
          ['Pitch −1 octave', (context) => shiftPitch(context, -12)],
        ]],
        ['Audio Processing', [
          ['Normalise to −1 dB', (context) => processClip(context, 'normalize')],
          ['Remove clicks / pops', (context) => processClip(context, 'declick')],
          ['Trim silence', (context) => processClip(context, 'trim')],
        ]],
        ['Fades & Crossfades', [
          ['Fade In', command('fadeIn')],
          ['Fade Out', command('fadeOut')],
          ['Create Crossfades', command('crossfade')],
        ]],
        ['Show Take Lanes', command('toggleLanes')],
        '-',
        ['Audio Analysis', [
          ['Analyse Clip (key, chords, tempo)', (context) => withClip(context, (track, clip) => {
            const result = actions.analyzeClip(context.store, clip.id);
            const keyName = typeof result?.key === 'string' ? result.key : result?.key?.name;
            toast(result ? `Key ${keyName || '—'} · ${result.chords?.length || 0} chords · ${Math.round(result.tempo ?? context.store.project.tempo.bpm)} BPM` : 'Could not analyse');
          })],
          ['Separate Clip Stems (drums / bass / vocal / other)', (context) => withClip(context, (track, clip) => {
            const stems = actions.separateClipStems(context.store, clip.id);
            toast(stems ? `${stems.length} stem tracks created` : 'Nothing to separate');
          })],
          ['Transcribe Melody to MIDI Track', (context) => withClip(context, (track, clip) => {
            const count = actions.transcribeToMidiTrack(context.store, clip.id);
            toast(count ? `${count} notes transcribed to a MIDI track` : 'Could not transcribe');
          })],
          ['Transcribe Drums to MIDI Track', (context) => withClip(context, (track, clip) => {
            const count = actions.transcribeDrumsToMidiTrack(context.store, clip.id);
            toast(count ? `${count} drum notes transcribed to a MIDI track` : 'Could not transcribe');
          })],
        ]],
        '-',
        ['Vocal Tools (pitch, noise, alignment)…', (context) => context.app.openVocalTools()],
        ['MIDI Tools (drum editor, transforms)…', (context) => context.app.openMidiTools()],
        ['Clip Editor…', (context) => context.app.openEditorTab('clip')],
      ],
    },
    {
      id: 'audio', label: 'Audio',
      items: (ctx) => [
        ['Audio Device Settings…', command('audioSettings')],
        ['Audio I/O Setup…', command('ioSetup')],
        ['Song Setup / Project Info…', (context) => context.app.openSongSetup()],
        '-',
        ['Tuning & Microtonal…', command('tuning')],
        ['Controllers & Network Audio…', command('controllers')],
        ['Surround / Atmos…', command('surround')],
        '-',
        ['Detect Tempo / Key / Chords', (context) => withClip(context, (track, clip) => {
          const result = actions.analyzeClip(context.store, clip.id);
          const keyName = typeof result?.key === 'string' ? result.key : result?.key?.name;
          toast(result ? `Tempo ${Math.round(result.tempo ?? context.store.project.tempo.bpm)} BPM · Key ${keyName || '—'}` : 'Select an audio clip');
        })],
        ['Separate Stems from Selected Clip', (context) => withClip(context, (track, clip) => {
          const stems = actions.separateClipStems(context.store, clip.id);
          toast(stems ? `${stems.length} stems created` : 'Nothing to separate');
        })],
        '-',
        ['Plug-in Manager…', (context) => context.app.openPluginManager()],
        ['Scan VST3 / AU Plugins', (context) => context.app.scanPlugins()],
        ['Patch Browser', (context) => context.app.openBrowserTab('plugins')],
        ['MIDI Tools…', (context) => context.app.openMidiTools()],
        ['Vocal Tools…', (context) => context.app.openVocalTools()],
      ],
    },
    {
      id: 'view', label: 'View',
      items: (ctx) => {
        const view = ctx.store.view;
        const panels = ctx.store.panels;
        return [
          ['Workspaces', [
            { label: 'Arrange', checked: view === 'arrange', handler: command('viewArrange') },
            { label: 'Mix / Console', checked: view === 'mix', handler: command('viewMix') },
            { label: 'Mastering', checked: view === 'master', handler: command('viewMaster') },
            { label: 'Analysis', checked: view === 'analysis', handler: command('viewAnalysis') },
            { label: 'Routing', checked: view === 'routing', handler: command('viewRouting') },
          ]],
          ['Panels', [
            { label: 'Browser', checked: !!panels.browser, handler: command('toggleBrowser') },
            { label: 'Inspector', checked: !!panels.inspector, handler: command('toggleInspector') },
            { label: 'Editor', checked: !!panels.editor, handler: command('toggleEditor') },
            { label: 'Video / Picture', handler: (context) => context.app.openVideo() },
          ]],
          ['Zoom', [
            ['Zoom In', command('zoomIn')],
            ['Zoom Out', command('zoomOut')],
            ['Zoom to Fit Song', command('zoomFit')],
          ]],
          '-',
          ['Mixer on Second Display (timeline stays here)', command('secondScreen')],
          ['Close Second-Display Mixer Window', (context) => context.app.closeMixerWindow()],
          ['Full Screen', (context) => context.app.toggleFullscreen()],
          '-',
          ['Voice Commands & Command Palette', command('voice')],
          ['Shortcuts & Macros…', command('shortcuts')],
          ['Reset Workspace Layout', (context) => {
            context.store.panels = { browser: window.innerWidth > 900, inspector: window.innerWidth > 900, editor: true };
            context.app.setView('arrange');
            context.store.emit('view');
            toast('Workspace reset');
          }],
        ];
      },
    },
    {
      id: 'settings', label: 'Settings',
      items: (ctx) => [
        ['Song Setup / Project Info…', (context) => context.app.openSongSetup()],
        ['Audio Device Settings…', command('audioSettings')],
        ['Audio I/O Setup…', command('ioSetup')],
        ['Tuning & Microtonal…', command('tuning')],
        '-',
        ['Shortcuts & Macros…', command('shortcuts')],
        ['Controllers (MCU / OSC / EuCon)…', command('controllers')],
        ['Network Audio (Dante / AES67)…', command('controllers')],
        ['Surround / Atmos…', command('surround')],
        '-',
        ['Plug-in Manager…', (context) => context.app.openPluginManager()],
        ['Preferences…', (context) => context.app.openPreferences()],
        ['Project Manager…', command('projectManager')],
        ['Cloud, Review & Library…', command('cloud')],
      ],
    },
    {
      id: 'help', label: 'Help',
      items: (ctx) => [
        ['Voice Commands (Ctrl/Cmd+K)', command('voice')],
        ['Keyboard Shortcuts & Macros…', command('shortcuts')],
        ['Project Manager & Tools…', command('projectManager')],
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
    popup.style.minWidth = '230px';
    const rect = button.getBoundingClientRect();
    popup.style.left = `${Math.max(6, Math.min(rect.left, window.innerWidth - 316))}px`;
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
