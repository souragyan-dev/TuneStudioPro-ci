// Top menu bar modelled on Studio One's real menu structure: Tune Studio
// (File / app menu), Edit, Song, Track, Event, Audio, Transport, View,
// Window and Help. Every item runs through the same actions and commands as
// the rest of the app and lands in Undo. Shortcut labels show the user's
// current (customizable) key commands.

import { el, toast, openDialog, promptDialog } from '../controls.js';
import * as actions from '../actions.js';
import * as tools from '../projecttools.js';
import { newId } from '../store.js';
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

function selectedClips(ctx) {
  const ids = new Set(ctx.store.selection.clipIds || []);
  const list = [];
  for (const track of ctx.store.project.tracks) {
    for (const clip of track.clips || []) if (ids.has(clip.id)) list.push({ track, clip });
  }
  return list;
}

function withClip(ctx, fn) {
  const found = selectedClips(ctx)[0];
  if (!found) { toast('Select a clip first'); return; }
  fn(found.track, found.clip);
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

function selectAllOnSelectedTracks(ctx) {
  const ids = new Set();
  for (const trackId of ctx.store.selection.trackIds || []) {
    for (const clip of ctx.store.findTrack(trackId)?.clips || []) ids.add(clip.id);
  }
  if (!ids.size) { toast('Select a track first'); return; }
  ctx.store.selectClips([...ids]);
  toast(`${ids.size} clip${ids.size > 1 ? 's' : ''} selected`);
}

function deselectAllOnSelectedTracks(ctx) {
  const remove = new Set(ctx.store.selection.trackIds || []);
  const keep = (ctx.store.selection.clipIds || []).filter((clipId) => {
    const found = ctx.store.findClip(clipId);
    return found && !remove.has(found.track.id);
  });
  if (keep.length) ctx.store.selectClips(keep);
  else ctx.store.clearSelection();
}

function invertSelection(ctx) {
  const current = new Set(ctx.store.selection.clipIds || []);
  const all = ctx.store.project.tracks.flatMap((t) => (t.clips || []).map((c) => c.id));
  const next = all.filter((id) => !current.has(id));
  if (next.length) ctx.store.selectClips(next);
  else ctx.store.clearSelection();
}

function moveSelectedToPlayhead(ctx) {
  const selected = selectedClips(ctx);
  if (!selected.length) { toast('Select a clip first'); return; }
  const tick = ctx.store.positionTicks();
  const earliest = Math.min(...selected.map(({ clip }) => clip.startTicks));
  const delta = tick - earliest;
  const ids = new Set(selected.map(({ clip }) => clip.id));
  ctx.store.do('Move to cursor', (draft) => {
    for (const track of draft.tracks) {
      for (const clip of track.clips || []) {
        if (ids.has(clip.id)) clip.startTicks = Math.max(0, clip.startTicks + delta);
      }
    }
  });
}

function reverseSelectedAudio(ctx) {
  const found = selectedClips(ctx)[0];
  if (!found) { toast('Select an audio clip first'); return; }
  const done = actions.applyClipAudioProcess(ctx.store, found.clip.id, 'Reverse Audio', (channels) => channels.map((ch) => {
    const out = new Float32Array(ch.length);
    for (let i = 0; i < ch.length; i += 1) out[i] = ch[ch.length - 1 - i];
    return out;
  }));
  toast(done ? 'Reverse Audio applied' : 'Nothing to reverse');
}

function addNamedMarker(ctx) {
  promptDialog('Add Named Marker', 'Marker name', `Marker ${(ctx.store.project.markers || []).length + 1}`, (value) => {
    const name = String(value || '').trim();
    if (!name) return;
    const tick = ctx.store.snapTick(ctx.store.positionTicks());
    ctx.store.do('Add named marker', (draft) => {
      draft.markers = draft.markers || [];
      draft.markers.push({ id: newId('mrk'), name, tick, color: '#f4c26b' });
    });
    toast(`Marker added: ${name}`);
  });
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
  // Menu entry carrying the user's current shortcut for a command id.
  const cmd = (label, id) => {
    const shortcut = tools.loadShortcuts()[id] || '';
    return { label, shortcut, handler: command(id) };
  };
  const plain = (label, handler, shortcut = '') => ({ label, handler, shortcut });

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
      items: (ctx) => {
        const recent = ctx.app.getRecentFiles ? ctx.app.getRecentFiles() : [];
        const recentItems = recent.length
          ? [
            ...recent.map((entry, index) => [`${entry.name}  ·  ${new Date(entry.at).toLocaleDateString()}`, () => ctx.app.openRecentFile(index)]),
            '-',
            ['Clear Recent Files', () => { ctx.app.clearRecentFiles?.(); }],
          ]
          : [['No recent files', () => {}]];
        return [
          plain('New Song', (context) => context.app.openSession(), 'mod+n'),
          plain('New Project', (context) => context.app.newProject(), 'mod+shift+n'),
          plain('Open…', (context) => context.app.openProject(), 'mod+o'),
          plain('Close', (context) => context.app.closeSong(), 'mod+w'),
          plain('Close All', (context) => context.app.closeSong()),
          '-',
          plain('Save', (context) => context.app.saveProject(), 'mod+s'),
          plain('Save New Version…', (context) => context.app.saveNewVersion(), 'mod+shift+alt+s'),
          plain('Restore Version…', (context) => context.app.restoreVersion()),
          plain('Save As…', (context) => context.app.saveProjectAs(), 'mod+shift+s'),
          plain('Save to New Folder…', (context) => context.app.saveToNewFolder()),
          plain('Save As Template…', (context) => context.app.saveAsTemplate()),
          plain('Revert', (context) => context.app.revertSong()),
          '-',
          plain('Preferences…', (context) => context.app.openPreferences(), 'mod+,'),
          '-',
          ['Recent Files', recentItems],
          '-',
          plain('Quit', (context) => context.app.quit(), 'mod+q'),
        ];
      },
    },
    {
      id: 'edit', label: 'Edit',
      items: (ctx) => [
        cmd('Undo', 'undo'),
        cmd('Redo', 'redo'),
        cmd('History…', 'history'),
        '-',
        cmd('Cut', 'cutClips'),
        cmd('Copy', 'copyClips'),
        cmd('Paste', 'pasteClips'),
        cmd('Delete', 'delete'),
        '-',
        cmd('Duplicate', 'duplicate'),
        plain('Move to Cursor', (context) => moveSelectedToPlayhead(context)),
        '-',
        cmd('Select All', 'selectAllClips'),
        cmd('Deselect All', 'deselectAll'),
        plain('Invert Selection', (context) => invertSelection(context)),
        plain('Select All on Tracks', (context) => selectAllOnSelectedTracks(context)),
        plain('Deselect All on Tracks', (context) => deselectAllOnSelectedTracks(context)),
        plain('Select All Clips on Selected Track', (context) => {
          const track = selectedTrack(context);
          if (!track) { toast('Select a track first'); return; }
          const count = actions.selectAllOnTrack(context.store, track.id);
          toast(count ? `${count} clip${count > 1 ? 's' : ''} selected` : 'No clips on this track');
        }),
        '-',
        cmd('Split at Cursor', 'split'),
        cmd('Create Crossfades', 'crossfade'),
        plain('Crop to Loop', (context) => {
          const count = actions.cropToLoop(context.store);
          toast(count ? `Cropped ${count} clip${count > 1 ? 's' : ''} to loop` : 'Nothing to crop');
        }),
        plain('Insert Silence at Cursor', (context) => {
          actions.insertBarsAtPlayhead(context.store, 1);
          toast('Inserted 1 bar at the playhead');
        }),
        cmd('Quantize Notes', 'quantizeNotes'),
        '-',
        cmd('Nudge Clip Left', 'nudgeLeft'),
        cmd('Nudge Clip Right', 'nudgeRight'),
        cmd('Toggle Snap', 'toggleSnap'),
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
      id: 'song', label: 'Song',
      items: (ctx) => [
        plain('Song Setup…', (context) => context.app.openSongSetup(), 'mod+.'),
        '-',
        cmd('Add Marker', 'markerAdd'),
        plain('Add Named Marker…', (context) => addNamedMarker(context)),
        cmd('Next Marker', 'markerNext'),
        cmd('Previous Marker', 'markerPrev'),
        '-',
        plain('Import Session Data…', (context) => context.app.openProject()),
        '-',
        cmd('Export Mixdown…', 'exportMix'),
        cmd('Export Stems…', 'exportStems'),
        cmd('Export Selected Tracks as Stems…', 'exportSelectedStems'),
        '-',
        cmd('Project Manager…', 'projectManager'),
      ],
    },
    {
      id: 'track', label: 'Track',
      items: (ctx) => [
        ['Add Tracks', [
          cmd('Audio Track', 'addAudioTrack'),
          cmd('Instrument Track', 'addInstrumentTrack'),
          cmd('Folder Bus', 'addFolderBus'),
          cmd('Bus', 'addBus'),
          cmd('FX Track', 'addFxTrack'),
          cmd('VCA Group', 'addVca'),
          '-',
          cmd('Folder Selected Tracks into a Bus', 'folderBus'),
        ]],
        ['Add Insert', pluginInsertMenu(ctx)],
        ['Add Send', [
          ['Reverb 0%', () => { const t = selectedTrack(ctx); if (t) actions.setSend(ctx.store, t.id, 'reverb', 0); }],
          ['Reverb 10%', () => { const t = selectedTrack(ctx); if (t) actions.setSend(ctx.store, t.id, 'reverb', 0.1); }],
          ['Reverb 25%', () => { const t = selectedTrack(ctx); if (t) actions.setSend(ctx.store, t.id, 'reverb', 0.25); }],
          ['Reverb 50%', () => { const t = selectedTrack(ctx); if (t) actions.setSend(ctx.store, t.id, 'reverb', 0.5); }],
          ['Reverb 100%', () => { const t = selectedTrack(ctx); if (t) actions.setSend(ctx.store, t.id, 'reverb', 1); }],
          '-',
          cmd('Pre-fader Send On / Off', 'toggleSendPre'),
        ]],
        ['Routing', routingItems(ctx)],
        ['Automation', [
          cmd('Show Envelopes / Automation Lane', 'toggleAutomation'),
          cmd('Show Volume Automation', 'automationVolume'),
          cmd('Show Pan Automation', 'automationPan'),
          cmd('Show Reverb Send Automation', 'automationSend'),
          '-',
          cmd('Mode: Read', 'automationRead'),
          cmd('Mode: Touch', 'automationTouch'),
          cmd('Mode: Latch', 'automationLatch'),
          cmd('Mode: Write', 'automationWrite'),
          cmd('Mode: Off', 'automationOff'),
        ]],
        '-',
        plain('Rename Track…', (context) => runCommand('renameTrack', { store: context.store, engine: context.engine, app: context.app }),
          tools.loadShortcuts().renameTrack || ''),
        cmd('Duplicate Track', 'duplicateTrack'),
        cmd('Delete Track', 'deleteTrack'),
        '-',
        plain('Solo', (context) => toggleTrack(context, 'solo'), tools.loadShortcuts().solo || ''),
        plain('Mute', (context) => toggleTrack(context, 'mute'), tools.loadShortcuts().mute || ''),
        plain('Record Arm', (context) => toggleTrack(context, 'armed'), tools.loadShortcuts().toggleArm || ''),
        cmd('Bypass All Inserts', 'toggleAllInserts'),
        cmd('Clear All Solo', 'clearSolo'),
        '-',
        ['Freeze / Render', [
          plain('Freeze Track', async (context) => {
            const track = selectedTrack(context);
            if (!track) { toast('Select a track first'); return; }
            if (track.frozen) { toast(`${track.name} is already frozen`); return; }
            toast(`Freezing ${track.name}…`);
            const result = await tools.freezeTrack(context.store, track.id);
            toast(result ? `Frozen (${result.seconds.toFixed(1)}s)` : 'Nothing to freeze');
          }),
          plain('Unfreeze Track', (context) => {
            const track = selectedTrack(context);
            if (!track) { toast('Select a track first'); return; }
            if (!track.frozen) { toast('Track is not frozen'); return; }
            tools.unfreezeTrack(context.store, track.id);
            toast(`Unfrozen ${track.name}`);
          }),
        ]],
        '-',
        ['Group', [
          cmd('Folder Selected Tracks into a Bus', 'folderBus'),
          plain('Select All on Track', (context) => {
            const track = selectedTrack(context);
            if (!track) { toast('Select a track first'); return; }
            actions.selectAllOnTrack(context.store, track.id);
          }),
        ]],
      ],
    },
    {
      id: 'event', label: 'Event',
      items: (ctx) => [
        cmd('Split at Cursor', 'split'),
        cmd('Duplicate', 'duplicate'),
        cmd('Delete', 'delete'),
        cmd('Copy', 'copyClips'),
        cmd('Cut', 'cutClips'),
        cmd('Paste', 'pasteClips'),
        '-',
        ['Pitch', [
          plain('Pitch +1 Semitone', (context) => shiftPitch(context, 1)),
          plain('Pitch −1 Semitone', (context) => shiftPitch(context, -1)),
          plain('Pitch +1 Octave', (context) => shiftPitch(context, 12)),
          plain('Pitch −1 Octave', (context) => shiftPitch(context, -12)),
        ]],
        ['Audio Processing', [
          plain('Normalize Audio', (context) => processClip(context, 'normalize')),
          plain('Reverse Audio', (context) => reverseSelectedAudio(context), 'mod+r'),
          plain('Remove Clicks / Pops', (context) => processClip(context, 'declick')),
          plain('Trim Silence', (context) => processClip(context, 'trim')),
        ]],
        ['Fades & Crossfades', [
          cmd('Create Crossfades', 'crossfade'),
          plain('Create Autofades', (context) => {
            runCommand('fadeIn', { store: context.store, engine: context.engine, app: context.app });
            runCommand('fadeOut', { store: context.store, engine: context.engine, app: context.app });
          }),
          cmd('Fade In', 'fadeIn'),
          cmd('Fade Out', 'fadeOut'),
        ]],
        ['Quantize', [
          cmd('Quantize Notes', 'quantizeNotes'),
        ]],
        ['Merge & Bounce', [
          plain('Merge Events', (context) => {
            const track = selectedTrack(context);
            if (!track) { toast('Select a track first'); return; }
            actions.flattenLanes(context.store, track.id);
            toast('Events merged');
          }),
          plain('Bounce Selection', async (context) => {
            const track = selectedTrack(context);
            if (!track) { toast('Select a track first'); return; }
            toast(`Bouncing ${track.name}…`);
            const result = await tools.freezeTrack(context.store, track.id);
            toast(result ? `Bounced (${result.seconds.toFixed(1)}s)` : 'Nothing to bounce');
          }),
        ]],
        cmd('Take Lanes', 'toggleLanes'),
        '-',
        ['Audio Analysis', [
          plain('Analyze Clip (key, chords, tempo)', (context) => withClip(context, (track, clip) => {
            const result = actions.analyzeClip(context.store, clip.id);
            const keyName = typeof result?.key === 'string' ? result.key : result?.key?.name;
            toast(result ? `Key ${keyName || '—'} · ${result.chords?.length || 0} chords · ${Math.round(result.tempo ?? context.store.project.tempo.bpm)} BPM` : 'Could not analyse');
          })),
          plain('Separate Clip Stems (drums / bass / vocal / other)', (context) => withClip(context, (track, clip) => {
            const stems = actions.separateClipStems(context.store, clip.id);
            toast(stems ? `${stems.length} stem tracks created` : 'Nothing to separate');
          })),
          plain('Transcribe Melody to MIDI Track', (context) => withClip(context, (track, clip) => {
            const count = actions.transcribeToMidiTrack(context.store, clip.id);
            toast(count ? `${count} notes transcribed to a MIDI track` : 'Could not transcribe');
          })),
          plain('Transcribe Drums to MIDI Track', (context) => withClip(context, (track, clip) => {
            const count = actions.transcribeDrumsToMidiTrack(context.store, clip.id);
            toast(count ? `${count} drum notes transcribed to a MIDI track` : 'Could not transcribe');
          })),
        ]],
        '-',
        ['Vocal Tools…', (context) => context.app.openVocalTools()],
        ['MIDI Tools…', (context) => context.app.openMidiTools()],
        plain('Clip Editor…', (context) => context.app.openEditorTab('clip')),
      ],
    },
    {
      id: 'audio', label: 'Audio',
      items: (ctx) => [
        cmd('Audio Device Settings…', 'audioSettings'),
        cmd('Audio I/O Setup…', 'ioSettings'),
        '-',
        cmd('Tuning & Microtonal…', 'tuning'),
        '-',
        plain('Plug-in Manager…', (context) => context.app.openPluginManager()),
        plain('Scan VST3 / AU Plugins', (context) => context.app.scanPlugins()),
        plain('Patch Browser', (context) => context.app.openBrowserTab('plugins')),
        '-',
        plain('Detect Tempo / Key / Chords', (context) => withClip(context, (track, clip) => {
          const result = actions.analyzeClip(context.store, clip.id);
          const keyName = typeof result?.key === 'string' ? result.key : result?.key?.name;
          toast(result ? `Tempo ${Math.round(result.tempo ?? context.store.project.tempo.bpm)} BPM · Key ${keyName || '—'}` : 'Select an audio clip');
        })),
        plain('Separate Stems from Selected Clip', (context) => withClip(context, (track, clip) => {
          const stems = actions.separateClipStems(context.store, clip.id);
          toast(stems ? `${stems.length} stems created` : 'Nothing to separate');
        })),
        '-',
        plain('Vocal Tools…', (context) => context.app.openVocalTools()),
        plain('MIDI Tools…', (context) => context.app.openMidiTools()),
        '-',
        cmd('Controllers & Network Audio…', 'controllers'),
        cmd('Surround / Atmos…', 'surround'),
      ],
    },
    {
      id: 'transport', label: 'Transport',
      items: (ctx) => [
        cmd('Play / Pause', 'play'),
        cmd('Stop', 'stop'),
        cmd('Record', 'record'),
        '-',
        cmd('Loop', 'loop'),
        cmd('Loop Range to Bar', 'loopBar'),
        '-',
        cmd('Return to Zero', 'start'),
        cmd('Add Marker', 'markerAdd'),
        cmd('Next Marker', 'markerNext'),
        cmd('Previous Marker', 'markerPrev'),
        '-',
        cmd('Auto Punch', 'togglePunch'),
        cmd('Click / Count-in', 'toggleCountIn'),
        '-',
        cmd('Voice Commands', 'voice'),
      ],
    },
    {
      id: 'view', label: 'View',
      items: (ctx) => {
        const view = ctx.store.view;
        const panels = ctx.store.panels;
        return [
          ['Perspectives', [
            { label: 'Arrange', checked: view === 'arrange', handler: command('viewArrange') },
            { label: 'Mix / Console', checked: view === 'mix', handler: command('viewMix') },
            { label: 'Mastering', checked: view === 'master', handler: command('viewMaster') },
            { label: 'Analysis', checked: view === 'analysis', handler: command('viewAnalysis') },
            { label: 'Routing', checked: view === 'routing', handler: command('viewRouting') },
          ]],
          '-',
          { label: 'Browser', checked: !!panels.browser, handler: command('toggleBrowser'), shortcut: tools.loadShortcuts().toggleBrowser || '' },
          { label: 'Inspector', checked: !!panels.inspector, handler: command('toggleInspector'), shortcut: tools.loadShortcuts().toggleInspector || '' },
          { label: 'Editor', checked: !!panels.editor, handler: command('toggleEditor'), shortcut: tools.loadShortcuts().toggleEditor || '' },
          { label: 'Console', checked: view === 'mix', handler: command('mix'), shortcut: tools.loadShortcuts().mix || '' },
          '-',
          ['Zoom', [
            cmd('Zoom In', 'zoomIn'),
            cmd('Zoom Out', 'zoomOut'),
            cmd('Zoom to Fit Song', 'zoomFit'),
          ]],
          '-',
          cmd('Mixer on Second Display', 'secondScreen'),
          plain('Close Second-Display Mixer Window', (context) => context.app.closeMixerWindow()),
          plain('Full Screen', (context) => context.app.toggleFullscreen()),
          '-',
          cmd('Voice Commands & Command Palette', 'voice'),
          cmd('Keyboard Shortcuts & Macros…', 'shortcuts'),
          plain('Reset Workspace Layout', (context) => {
            context.store.panels = { browser: window.innerWidth > 900, inspector: window.innerWidth > 900, editor: true };
            context.app.setView('arrange');
            context.store.emit('view');
            toast('Workspace reset');
          }),
        ];
      },
    },
    {
      id: 'window', label: 'Window',
      items: (ctx) => [
        cmd('Mixer on Second Display', 'secondScreen'),
        plain('Close Second-Display Mixer Window', (context) => context.app.closeMixerWindow()),
        '-',
        plain('Hide Tune Studio Pro', (context) => context.app.hideWindow()),
        plain('Hide Others', (context) => context.app.hideOthers()),
        plain('Show All', (context) => context.app.showAll()),
        '-',
        plain('Full Screen', (context) => context.app.toggleFullscreen()),
        '-',
        plain('Preferences…', (context) => context.app.openPreferences(), 'mod+,'),
      ],
    },
    {
      id: 'help', label: 'Help',
      items: (ctx) => [
        cmd('Voice Commands & Command Palette', 'voice'),
        cmd('Keyboard Shortcuts & Macros…', 'shortcuts'),
        cmd('Project Manager & Tools…', 'projectManager'),
        '-',
        plain('About Tune Studio Pro', () => showAbout()),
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
