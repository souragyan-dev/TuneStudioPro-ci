// Track context menus used by the timeline headers and the mixer strips —
// Studio One style: add inserts, sends, routing, bus creation, automation lanes.

import { promptDialog } from './controls.js';
import * as actions from './actions.js';
import { openPopupMenu } from './ui/popupmenu.js';
import { INSERT_PARAM_DEFS } from './audio/insertparams.js';

const PLUGIN_GROUPS = [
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

export function pluginInsertItems(store, trackId, addFn = null) {
  const add = addFn || ((id, type) => actions.addInsert(store, id, type));
  const items = [];
  for (const [groupName, plugins] of PLUGIN_GROUPS) {
    items.push({ separator: true });
    items.push([groupName, plugins.map(([type, label]) => [label, () => add(trackId, type)])]);
  }
  return items;
}

export function trackAutomationItems(store, app, track) {
  const items = [
    ['Show Volume lane', () => app.showAutomation?.('volume', track.id)],
    ['Show Pan lane', () => app.showAutomation?.('pan', track.id)],
    ['Show Reverb Send lane', () => app.showAutomation?.('send:reverb', track.id)],
    '-',
  ];
  for (const insert of track.inserts || []) {
    const defs = INSERT_PARAM_DEFS[insert.type] || [];
    if (!defs.length) continue;
    items.push([`Automate ${insert.name}`, defs.map(([param, label]) => [
      `${label}`, () => {
        actions.armInsertAutomation(store, track.id, insert.id, param);
        app.showAutomation?.(`ins:${insert.id}:${param}`, track.id);
      },
    ])]);
  }
  items.push('-',
    ['Mode: Read', () => app.setAutomationMode?.('read', track.id)],
    ['Mode: Touch', () => app.setAutomationMode?.('touch', track.id)],
    ['Mode: Latch', () => app.setAutomationMode?.('latch', track.id)],
    ['Mode: Write', () => app.setAutomationMode?.('write', track.id)],
    ['Mode: Off', () => app.setAutomationMode?.('off', track.id)]);
  return items;
}

export function buildTrackContextItems({ store, app, trackId }) {
  const track = store.findTrack(trackId);
  if (!track) return [];
  const project = store.project;
  const io = project.io || { inputs: [], outputs: [] };
  const buses = project.tracks.filter((t) => t.id !== track.id && (t.kind === 'bus' || t.kind === 'fx' || t.kind === 'group'));
  const vcas = project.tracks.filter((t) => t.kind === 'vca' && t.id !== track.id);
  const sources = project.tracks.filter((t) => t.id !== track.id && t.kind !== 'vca');
  const isBus = track.kind === 'bus' || track.kind === 'fx' || track.kind === 'group' || track.kind === 'vca';

  const items = [
    ['Rename track…', () => promptDialog('Rename track', 'Track name', track.name, (value) => {
      if (value.trim()) actions.updateTrack(store, trackId, { name: value.trim() }, 'Rename track');
    })],
    [track.mute ? 'Unmute' : 'Mute', () => actions.updateTrack(store, trackId, { mute: !track.mute }, 'Mute')],
    [track.solo ? 'Unsolo' : 'Solo', () => actions.updateTrack(store, trackId, { solo: !track.solo }, 'Solo')],
    [track.armed ? 'Disarm' : 'Arm for recording', () => actions.updateTrack(store, trackId, { armed: !track.armed }, 'Arm track')],
    '-',
    ['Add Insert', pluginInsertItems(store, trackId)],
    ['Add Send', [
      ['Reverb 0%', () => actions.setSend(store, trackId, 'reverb', 0)],
      ['Reverb 10%', () => actions.setSend(store, trackId, 'reverb', 0.1)],
      ['Reverb 25%', () => actions.setSend(store, trackId, 'reverb', 0.25)],
      ['Reverb 50%', () => actions.setSend(store, trackId, 'reverb', 0.5)],
      ['Reverb 100%', () => actions.setSend(store, trackId, 'reverb', 1)],
      '-',
      ['Pre-fader send', () => actions.updateTrack(store, trackId, { sends: { ...track.sends, preFader: !track.sends?.preFader } }, 'Send pre/post')],
    ]],
    !isBus ? ['Routing', [
      ['Input', (io.inputs || []).map((input) => ({
        label: input.name, checked: (track.input || 'in1') === input.id,
        handler: () => actions.updateTrack(store, trackId, { input: input.id }, 'Track input'),
      }))],
      ['Output', [
        { label: 'Master', checked: !track.outputBus, handler: () => actions.updateTrack(store, trackId, { outputBus: null }, 'Track output') },
        ...buses.map((bus) => ({
          label: `${bus.kind === 'fx' ? 'FX' : bus.kind === 'group' ? 'Folder' : 'Bus'} · ${bus.name}`,
          checked: track.outputBus === bus.id,
          handler: () => actions.updateTrack(store, trackId, { outputBus: bus.id }, 'Track output'),
        })),
      ]],
      ['VCA', [
        { label: 'None', checked: !track.vcaId, handler: () => actions.updateTrack(store, trackId, { vcaId: null }, 'Track VCA') },
        ...vcas.map((vca) => ({
          label: vca.name, checked: track.vcaId === vca.id,
          handler: () => actions.updateTrack(store, trackId, { vcaId: vca.id }, 'Track VCA'),
        })),
      ]],
      ['Sidechain source', [
        { label: 'None', checked: !track.sidechainId, handler: () => actions.updateTrack(store, trackId, { sidechainId: null }, 'Sidechain source') },
        ...sources.map((src) => ({
          label: src.name, checked: track.sidechainId === src.id,
          handler: () => actions.updateTrack(store, trackId, { sidechainId: src.id }, 'Sidechain source'),
        })),
      ]],
      '-',
      ['New Bus — route this track', () => actions.addBusForTrack(store, trackId, 'bus')],
      ['New FX Bus — route this track', () => actions.addBusForTrack(store, trackId, 'fx')],
      ['New Folder Bus — route this track', () => actions.addBusForTrack(store, trackId, 'group')],
    ]] : null,
    ['Automation', trackAutomationItems(store, app, track)],
    '-',
    ['Duplicate Track with Clips', () => {
      store.do('Duplicate track', (draft) => {
        const index = draft.tracks.findIndex((t) => t.id === trackId);
        if (index < 0) return;
        const copy = structuredClone(draft.tracks[index]);
        copy.id = `trk-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`;
        copy.name = `${track.name} copy`;
        copy.clips = (copy.clips || []).map((c) => ({ ...c, id: `clip-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}` }));
        copy.inserts = (copy.inserts || []).map((i) => ({ ...i, id: `ins-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}` }));
        draft.tracks.splice(index + 1, 0, copy);
      });
    }],
    ['Delete Track', () => actions.deleteTrack(store, trackId)],
  ];
  return items.filter(Boolean);
}

export function openTrackContextMenu({ store, app, trackId, anchor = null, x = null, y = null }) {
  store.selectTrack(trackId);
  openPopupMenu({ items: buildTrackContextItems({ store, app, trackId }), anchor, x, y, minWidth: 230 });
}
