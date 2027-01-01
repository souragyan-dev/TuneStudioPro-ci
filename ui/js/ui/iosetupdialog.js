// Audio I/O Setup (Studio One style): input and output channel lists mapped to
// hardware, master output selection, and per-track input/output routing.

import { el, openDialog, toast } from '../controls.js';
import * as actions from '../actions.js';
import { newId } from '../store.js';

const ensureIo = (project) => {
  if (!project.io || typeof project.io !== 'object') {
    project.io = {
      inputs: [{ id: 'in1', name: 'Input 1' }, { id: 'in2', name: 'Input 2' }],
      outputs: [{ id: 'out1', name: 'Main L/R' }, { id: 'out2', name: 'Phones' }],
      masterOutput: 'out1',
    };
  }
  project.io.inputs = Array.isArray(project.io.inputs) && project.io.inputs.length
    ? project.io.inputs : [{ id: 'in1', name: 'Input 1' }];
  project.io.outputs = Array.isArray(project.io.outputs) && project.io.outputs.length
    ? project.io.outputs : [{ id: 'out1', name: 'Main L/R' }];
  return project.io;
};

export function openIOSetupDialog({ store }) {
  let tab = 'inputs';
  const body = el('div');

  const updateIo = (label, mutator) => {
    store.do(label, (draft) => {
      const io = ensureIo(draft);
      mutator(io, draft);
    });
  };

  const render = () => {
    body.replaceChildren();
    const project = store.project;
    const io = project.io || { inputs: [], outputs: [], masterOutput: '' };
    const tabs = el('div', { class: 'sc-tabs' },
      ...['inputs', 'outputs', 'routing'].map((id) => el('button', {
        class: `sc-tab${tab === id ? ' active' : ''}`,
        onclick: () => { tab = id; render(); },
      }, id === 'inputs' ? 'Inputs' : id === 'outputs' ? 'Outputs' : 'Track Routing')),
    );

    const content = el('div', { class: 'io-panel' });

    if (tab === 'inputs') {
      content.append(el('div', { class: 'hint-text' }, 'Input channels available on the audio interface (CoreAudio / ASIO / WASAPI). Tracks choose one of these in their Routing menu or the mixer IN selector.'));
      const list = el('div', { class: 'io-list' });
      (io.inputs || []).forEach((input, index) => {
        list.append(el('div', { class: 'io-row' },
          el('span', { class: 'io-index' }, String(index + 1).padStart(2, '0')),
          el('input', {
            class: 'input', value: input.name,
            onchange: (e) => updateIo('Rename input', (draftIo) => { draftIo.inputs[index].name = e.target.value.trim() || `Input ${index + 1}`; }),
          }),
          el('span', { class: 'io-meta' }, input.id),
          el('button', {
            class: 'btn sm ghost', title: 'Remove input channel',
            onclick: () => updateIo('Remove input', (draftIo, draft) => {
              if (draftIo.inputs.length <= 1) return;
              const removed = draftIo.inputs.splice(index, 1)[0];
              for (const track of draft.tracks || []) {
                if (track.input === removed.id) track.input = draftIo.inputs[0]?.id || 'in1';
              }
            }),
          }, '✕')));
      });
      list.append(el('button', {
        class: 'btn sm active', onclick: () => updateIo('Add input', (draftIo) => {
          draftIo.inputs.push({ id: newId('in'), name: `Input ${draftIo.inputs.length + 1}` });
        }),
      }, '＋ Add input channel'));
      content.append(list);
    } else if (tab === 'outputs') {
      content.append(el('div', { class: 'hint-text' }, 'Output channels and the master output destination. Buses and the master go to the selected output.'));
      const masterSelect = el('select', {
        class: 'input',
        onchange: (e) => updateIo('Master output', (draftIo) => { draftIo.masterOutput = e.target.value; }),
      });
      for (const output of io.outputs || []) {
        const option = el('option', { value: output.id }, output.name);
        if ((io.masterOutput || io.outputs[0]?.id) === output.id) option.selected = true;
        masterSelect.append(option);
      }
      content.append(el('div', { class: 'io-row' }, el('span', { class: 'io-label' }, 'Master output'), masterSelect));
      const list = el('div', { class: 'io-list' });
      (io.outputs || []).forEach((output, index) => {
        list.append(el('div', { class: 'io-row' },
          el('span', { class: 'io-index' }, String(index + 1).padStart(2, '0')),
          el('input', {
            class: 'input', value: output.name,
            onchange: (e) => updateIo('Rename output', (draftIo) => { draftIo.outputs[index].name = e.target.value.trim() || `Output ${index + 1}`; }),
          }),
          el('span', { class: 'io-meta' }, output.id),
          el('button', {
            class: 'btn sm ghost', title: 'Remove output channel',
            onclick: () => updateIo('Remove output', (draftIo) => {
              if (draftIo.outputs.length <= 1) return;
              const removed = draftIo.outputs.splice(index, 1)[0];
              if (draftIo.masterOutput === removed.id) draftIo.masterOutput = draftIo.outputs[0]?.id || '';
            }),
          }, '✕')));
      });
      list.append(el('button', {
        class: 'btn sm active', onclick: () => updateIo('Add output', (draftIo) => {
          draftIo.outputs.push({ id: newId('out'), name: `Output ${draftIo.outputs.length + 1}` });
        }),
      }, '＋ Add output channel'));
      content.append(list);
    } else {
      content.append(el('div', { class: 'hint-text' }, 'Per-track input and output routing. Output can go to the Master or to a bus / folder / FX track.'));
      const list = el('div', { class: 'io-track-list' });
      const buses = project.tracks.filter((t) => t.kind === 'bus' || t.kind === 'fx' || t.kind === 'group');
      for (const track of project.tracks) {
        if (track.kind === 'vca') {
          list.append(el('div', { class: 'io-track-row' }, el('span', { class: 'io-track-name' }, track.name), el('span', { class: 'hint-text' }, 'VCA — controls tracks, no I/O')));
          continue;
        }
        const inputSelect = el('select', {
          class: 'input', onchange: (e) => actions.updateTrack(store, track.id, { input: e.target.value }, 'Track input'),
        });
        for (const input of io.inputs || []) {
          const option = el('option', { value: input.id }, input.name);
          if ((track.input || io.inputs?.[0]?.id) === input.id) option.selected = true;
          inputSelect.append(option);
        }
        const outputSelect = el('select', {
          class: 'input', onchange: (e) => actions.updateTrack(store, track.id, { outputBus: e.target.value || null }, 'Track output'),
        });
        outputSelect.append(el('option', { value: '' }, `Master → ${(io.outputs || []).find((o) => o.id === io.masterOutput)?.name || 'Main L/R'}`));
        for (const bus of buses) {
          if (bus.id === track.id) continue;
          const option = el('option', { value: bus.id }, `${bus.kind === 'fx' ? 'FX' : bus.kind === 'group' ? 'Folder' : 'Bus'} · ${bus.name}`);
          if (track.outputBus === bus.id) option.selected = true;
          outputSelect.append(option);
        }
        list.append(el('div', { class: 'io-track-row' },
          el('span', { class: 'io-track-name', title: track.name }, track.name),
          el('span', { class: 'mini-label' }, 'IN'), inputSelect,
          el('span', { class: 'mini-label' }, 'OUT'), outputSelect));
      }
      content.append(list);
      content.append(el('div', { class: 'insp-row', style: { marginTop: '8px' } },
        el('button', { class: 'btn sm active', onclick: () => { actions.addTrack(store, null, 'bus'); render(); toast('Bus added'); } }, '＋ Add Bus'),
        el('button', { class: 'btn sm', onclick: () => { actions.addTrack(store, null, 'fx'); render(); toast('FX bus added'); } }, '＋ Add FX Bus'),
        el('button', { class: 'btn sm', onclick: () => { actions.addTrack(store, null, 'group'); render(); toast('Folder bus added'); } }, '＋ Add Folder Bus'),
      ));
    }

    body.append(
      el('div', { class: 'hint-text', style: { marginBottom: '8px' } },
        `${store.project.name} · ${store.project.sampleRate / 1000} kHz · ${(store.project.io?.inputs || []).length} inputs · ${(store.project.io?.outputs || []).length} outputs`),
      tabs,
      content,
    );
  };

  const dlg = openDialog({
    title: 'Audio I/O Setup',
    body,
    width: 'min(760px, 100%)',
    footer: [el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Close')],
  });
  const off = store.on('project', () => { if (dlg.root.isConnected) render(); });
  const originalClose = dlg.close;
  dlg.close = () => { if (typeof off === 'function') off(); originalClose(); };
  render();
  return dlg;
}
