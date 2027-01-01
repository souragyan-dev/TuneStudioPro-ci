// Song Setup / Project Info dialog: session metadata, tempo and time
// signature, loop range and audio info — Studio One Song Setup style.

import { el, openDialog, toast } from '../controls.js';
import * as actions from '../actions.js';
import { barTicks, TICKS_PER_QUARTER } from '../store.js';

export function openSongSetupDialog({ store, app = null }) {
  let tab = 'general';
  const body = el('div');

  const textField = (label, value, onCommit) => {
    const input = el('input', {
      class: 'input', value: value || '',
      onchange: (e) => onCommit(e.target.value.trim()),
    });
    return el('div', { class: 'ss-row' }, el('span', { class: 'ss-label' }, label), input);
  };

  const render = () => {
    body.replaceChildren();
    const project = store.project;
    const meta = project.metadata || {};
    const tabs = el('div', { class: 'sc-tabs' },
      ...[['general', 'General'], ['time', 'Tempo & Signature'], ['audio', 'Audio']].map(([id, label]) => el('button', {
        class: `sc-tab${tab === id ? ' active' : ''}`,
        onclick: () => { tab = id; render(); },
      }, label)),
    );
    const panel = el('div', { class: 'ss-panel' });

    if (tab === 'general') {
      panel.append(
        el('div', { class: 'hint-text', style: { marginBottom: '8px' } }, 'Project and session information — stored in the project file and used by exports and reports.'),
        textField('Project name', project.name, (value) => { if (value) actions.updateProject(store, { name: value }, 'Rename project'); }),
        textField('Title', meta.title, (value) => store.do('Metadata', (d) => { d.metadata = { ...(d.metadata || {}), title: value }; })),
        textField('Artist', meta.artist, (value) => store.do('Metadata', (d) => { d.metadata = { ...(d.metadata || {}), artist: value }; })),
        textField('Album / release', meta.album, (value) => store.do('Metadata', (d) => { d.metadata = { ...(d.metadata || {}), album: value }; })),
        textField('Year', meta.year, (value) => store.do('Metadata', (d) => { d.metadata = { ...(d.metadata || {}), year: value }; })),
        textField('ISRC', meta.isrc, (value) => store.do('Metadata', (d) => { d.metadata = { ...(d.metadata || {}), isrc: value }; })),
        textField('Comment', meta.comment, (value) => store.do('Metadata', (d) => { d.metadata = { ...(d.metadata || {}), comment: value }; })),
      );
    } else if (tab === 'time') {
      const bar = barTicks(project);
      const bpmInput = el('input', { class: 'input ss-small', type: 'number', min: '20', max: '300', step: '0.01', value: String(project.tempo.bpm) });
      const numSel = el('select', { class: 'input ss-small' });
      for (const n of [2, 3, 4, 5, 6, 7, 9, 12]) numSel.append(el('option', { value: n, selected: project.tempo.timeNumerator === n && 'selected' }, String(n)));
      const denSel = el('select', { class: 'input ss-small' });
      for (const d of [2, 4, 8, 16]) denSel.append(el('option', { value: d }, String(d)));
      denSel.value = String(project.tempo.timeDenominator);
      const loopOn = el('input', { type: 'checkbox', checked: project.loop.enabled ? 'checked' : undefined });
      const loopStart = el('input', { class: 'input ss-small', type: 'number', min: '1', value: String(Math.floor(project.loop.startTicks / bar) + 1) });
      const loopEnd = el('input', { class: 'input ss-small', type: 'number', min: '1', value: String(Math.max(1, Math.round(project.loop.endTicks / bar))) });
      panel.append(
        el('div', { class: 'hint-text', style: { marginBottom: '8px' } }, 'Tempo, time signature and loop range for this session.'),
        el('div', { class: 'ss-row' }, el('span', { class: 'ss-label' }, 'Tempo (BPM)'), bpmInput,
          el('button', { class: 'btn sm active', onclick: () => actions.updateTempo(store, Number(bpmInput.value) || project.tempo.bpm) }, 'Set')),
        el('div', { class: 'ss-row' }, el('span', { class: 'ss-label' }, 'Time signature'), numSel, el('span', { class: 'ex-hint' }, '/'), denSel,
          el('button', { class: 'btn sm active', onclick: () => actions.updateTimeSignature(store, Number(numSel.value), Number(denSel.value)) }, 'Set')),
        el('div', { class: 'ss-row' }, el('span', { class: 'ss-label' }, 'Loop enabled'), loopOn),
        el('div', { class: 'ss-row' }, el('span', { class: 'ss-label' }, 'Loop range (bars)'), loopStart, el('span', { class: 'ex-hint' }, 'to'), loopEnd,
          el('button', {
            class: 'btn sm active',
            onclick: () => {
              const start = Math.max(1, Math.round(Number(loopStart.value) || 1));
              const end = Math.max(start, Math.round(Number(loopEnd.value) || start));
              actions.setLoop(store, { enabled: loopOn.checked, startTicks: (start - 1) * bar, endTicks: end * bar });
            },
          }, 'Apply')),
      );
    } else {
      panel.append(
        el('div', { class: 'hint-text', style: { marginBottom: '8px' } }, 'Audio engine and I/O for this session. Device, buffer and sample rate are set in Audio Settings; channel names and routing are in Audio I/O Setup.'),
        el('div', { class: 'ss-row' }, el('span', { class: 'ss-label' }, 'Sample rate'), el('span', { class: 'readout' }, `${project.sampleRate} Hz`)),
        el('div', { class: 'ss-row' }, el('span', { class: 'ss-label' }, 'Timebase'), el('span', { class: 'readout' }, `${project.tempo.bpm} BPM · ${project.tempo.timeNumerator}/${project.tempo.timeDenominator}`)),
        el('div', { class: 'ss-row' }, el('span', { class: 'ss-label' }, 'Inputs'), el('span', { class: 'readout' }, String((project.io?.inputs || []).length))),
        el('div', { class: 'ss-row' }, el('span', { class: 'ss-label' }, 'Outputs'), el('span', { class: 'readout' }, String((project.io?.outputs || []).length))),
        el('div', { class: 'insp-row', style: { marginTop: '10px' } },
          el('button', { class: 'btn sm active', onclick: () => { if (app?.openAudioSettings) app.openAudioSettings(); } }, 'Audio Settings…'),
          el('button', { class: 'btn sm', onclick: () => { if (app?.openIOSetup) app.openIOSetup(); } }, 'Audio I/O Setup…'),
        ),
      );
    }
    body.append(tabs, panel);
  };

  const dlg = openDialog({
    title: 'Song Setup · Project Info',
    body,
    width: 'min(620px, 100%)',
    footer: [el('button', { class: 'btn active', onclick: () => dlg.close() }, 'OK')],
  });
  const off = store.on('project', () => { if (dlg.root.isConnected) render(); });
  const original = dlg.close;
  dlg.close = () => { if (typeof off === 'function') off(); original(); };
  render();
  return dlg;
}
