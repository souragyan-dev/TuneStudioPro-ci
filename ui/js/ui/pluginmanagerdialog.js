// Plug-in Manager: internal Tune plugins (Analog / Digital) and scanned
// VST3 / AU plugins, with quick insert on the selected track.

import { el, openDialog, toast } from '../controls.js';
import * as actions from '../actions.js';

const INTERNAL = [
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

export function openPluginManagerDialog({ store, app }) {
  const body = el('div');
  const render = () => {
    body.replaceChildren();
    const selected = store.findTrack(store.selection.trackId);
    const scanned = store.scannedPlugins || [];
    body.append(
      el('div', { class: 'hint-text', style: { marginBottom: '8px' } },
        selected ? `Target track: ${selected.name} — click a plugin to insert it.` : 'Select a track to insert plugins.'),
    );
    for (const [groupName, plugins] of INTERNAL) {
      body.append(el('div', { class: 'mini-label', style: { marginTop: '8px' } }, groupName));
      const list = el('div', { class: 'pm-grid' });
      for (const [type, label] of plugins) {
        list.append(el('button', {
          class: 'btn sm pm-item',
          onclick: () => {
            if (!selected) { toast('Select a track first'); return; }
            actions.addInsert(store, selected.id, type);
            toast(`${label} → ${selected.name}`);
          },
        }, label));
      }
      body.append(list);
    }
    body.append(el('div', { class: 'mini-label', style: { marginTop: '10px' } }, `External plugins (VST3 / AU) · ${scanned.length} installed`));
    body.append(el('div', { class: 'insp-row', style: { marginBottom: '6px' } },
      el('button', { class: 'btn sm active', onclick: () => app?.scanPlugins?.() }, 'Scan Plugins'),
      el('span', { class: 'hint-text' }, 'VST3 / AU run in the desktop app; scanned plugins appear here and in Browser → Plugins.')));
    const extList = el('div', { class: 'pm-ext-list' });
    if (!scanned.length) extList.append(el('div', { class: 'empty-note' }, 'No external plugins yet — press Scan Plugins.'));
    for (const plugin of scanned) {
      extList.append(el('button', {
        class: 'btn sm pm-item',
        title: `${plugin.format} · ${plugin.manufacturer || ''}`,
        onclick: () => {
          if (!selected) { toast('Select a track first'); return; }
          actions.addPluginInsert(store, selected.id, plugin);
          toast(`${plugin.name} → ${selected.name}`);
        },
      }, plugin.name, el('span', { class: 'ex-hint' }, ` ${plugin.format || ''}`)));
    }
    body.append(extList);
  };

  const dlg = openDialog({
    title: 'Plug-in Manager',
    body,
    width: 'min(680px, 100%)',
    footer: [el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Close')],
  });
  const offProject = store.on('project', () => { if (dlg.root.isConnected) render(); });
  const offPlugins = store.on('plugins', () => { if (dlg.root.isConnected) render(); });
  const offSelection = store.on('selection', () => { if (dlg.root.isConnected) render(); });
  const original = dlg.close;
  dlg.close = () => {
    if (typeof offProject === 'function') offProject();
    if (typeof offPlugins === 'function') offPlugins();
    if (typeof offSelection === 'function') offSelection();
    original();
  };
  render();
  return dlg;
}
