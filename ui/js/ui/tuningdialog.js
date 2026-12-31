// Tuning & microtonal dialog: pick a tuning system (12-TET, quarter-tone,
// Persian koron/sori scales or a custom table), edit the per-degree cent
// offsets and reference pitch, and audition the scale on a microtonal keyboard.

import { el, openDialog } from '../controls.js';
import * as actions from '../actions.js';
import {
  TUNING_PRESETS, normalizeTuning, noteLabel, noteFrequency, PITCH_CLASS_NAMES,
} from '../tuning.js';

export function openTuningDialog({ store, engine }) {
  const body = el('div');
  let octave = 4;

  const selectedInstrument = () => {
    const selected = store.findTrack(store.selection.trackId);
    if (selected && selected.kind === 'instrument') return selected;
    return store.project.tracks.find((t) => t.kind === 'instrument') || null;
  };

  const render = () => {
    const tuning = normalizeTuning(store.project.tuning);
    body.replaceChildren();

    body.append(el('div', { class: 'hint-text', style: { marginBottom: '8px' } },
      'Tuning is stored in the project and used by both playback engines (JS and C++). '
      + 'Every note can also be bent individually in the MIDI editor (Cents).'));

    // preset, reference pitch and bend range
    const presetSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => {
      const preset = TUNING_PRESETS.find((p) => p.id === e.target.value);
      if (!preset) return;
      actions.setTuning(store, { system: preset.id, name: preset.name, offsets: preset.offsets.slice() }, `Tuning: ${preset.name}`);
      render();
    } });
    for (const preset of TUNING_PRESETS) {
      const option = el('option', { value: preset.id }, preset.name);
      if (preset.id === tuning.system) option.selected = true;
      presetSelect.append(option);
    }

    const refInput = el('input', {
      class: 'input', type: 'number', min: '400', max: '480', step: '0.1', value: String(tuning.referenceHz),
      style: { width: '72px' },
      onchange: (e) => {
        actions.setTuning(store, { referenceHz: Math.max(400, Math.min(480, Number(e.target.value) || 440)) }, 'Reference pitch');
        render();
      },
    });

    const bendSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => {
      actions.setTuning(store, { bendRange: Number(e.target.value) }, 'Pitch-bend range');
      render();
    } });
    for (const range of [1, 2, 3, 5, 7, 12]) {
      const option = el('option', { value: String(range) }, `±${range} st`);
      if (Math.abs(tuning.bendRange - range) < 0.01) option.selected = true;
      bendSelect.append(option);
    }

    body.append(el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '6px', marginBottom: '10px' } },
      el('span', { class: 'mini-label' }, 'System'), presetSelect,
      el('span', { class: 'mini-label' }, 'A4 Hz'), refInput,
      el('span', { class: 'mini-label' }, 'Bend'), bendSelect,
    ));

    // per-degree cent offsets
    const grid = el('div', { class: 'tuning-grid' });
    for (let pc = 0; pc < 12; pc++) {
      const input = el('input', {
        class: 'input', type: 'number', min: '-100', max: '100', step: '5', value: String(tuning.offsets[pc]),
        style: { width: '58px' },
        onchange: (e) => {
          const offsets = tuning.offsets.slice();
          offsets[pc] = Math.max(-100, Math.min(100, Math.round(Number(e.target.value) || 0)));
          const isCustom = offsets.some((v) => v !== 0);
          actions.setTuning(store, {
            offsets,
            system: isCustom ? 'custom' : '12tet',
            name: isCustom ? 'Custom' : '12-TET (standard)',
          }, 'Tuning offsets');
          render();
        },
      });
      grid.append(el('div', { class: 'tuning-cell' },
        el('div', { class: 'mini-label' }, PITCH_CLASS_NAMES[pc]), input));
    }
    body.append(el('div', { class: 'mini-label', style: { marginBottom: '4px' } }, 'Cents per degree (koron −, sori +)'), grid);

    // microtonal keyboard: two octaves that play through the selected instrument track
    const track = selectedInstrument();
    const keysRow = el('div', { class: 'tuning-keys' });
    const keyButtons = [];
    const releaseAll = () => {
      if (!track) return;
      for (const pitch of keyButtons) engine.noteOff(track.id, pitch);
    };
    const octaveRow = el('div', { class: 'insp-row', style: { gap: '6px', marginTop: '10px' } },
      el('button', { class: 'btn sm', onclick: () => { octave = Math.max(0, octave - 1); render(); } }, '−'),
      el('span', { class: 'mini-label' }, `Oct ${octave}`),
      el('button', { class: 'btn sm', onclick: () => { octave = Math.min(7, octave + 1); render(); } }, '+'),
      el('span', { style: { flex: '1' } }),
      el('span', { class: 'readout dim' }, `A4 ${noteFrequency(69, tuning).toFixed(1)} Hz`),
    );
    if (track) {
      for (let i = 0; i < 13; i++) {
        const pitch = octave * 12 + i;
        const label = noteLabel(pitch, tuning);
        const freq = noteFrequency(pitch, tuning);
        const black = PITCH_CLASS_NAMES[i % 12].includes('♯');
        const key = el('button', {
          class: `tuning-key${black ? ' black' : ''}`,
          title: `${label} · ${freq.toFixed(1)} Hz`,
          onpointerdown: (e) => { e.preventDefault(); try { key.setPointerCapture(e.pointerId); } catch (error) { /* synthetic */ } engine.noteOn(track.id, pitch, 0.8); },
          onpointerup: () => engine.noteOff(track.id, pitch),
          onpointercancel: () => engine.noteOff(track.id, pitch),
          onpointerleave: () => engine.noteOff(track.id, pitch),
        }, label.replace(/\s/g, '\u00a0'));
        keyButtons.push(pitch);
        keysRow.append(key);
      }
      body.append(
        el('div', { class: 'mini-label', style: { margin: '10px 0 4px' } }, `Keyboard · ${track.name}`),
        keysRow, octaveRow,
      );
    } else {
      body.append(
        el('div', { class: 'hint-text', style: { marginTop: '10px' } },
          'Add an instrument track to audition the tuning on the microtonal keyboard.'),
      );
    }

    body.append(el('div', { class: 'hint-text', style: { marginTop: '8px' } },
      `Current: ${tuning.name} · A4 = ${noteFrequency(69, tuning).toFixed(1)} Hz · bend range ±${tuning.bendRange} st`));
    releaseAll();
  };

  const dlg = openDialog({
    title: 'Tuning & Microtonal',
    body,
    footer: [el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Close')],
    width: 'min(560px, 100%)',
  });
  render();
  const off = store.on('project', () => { if (dlg.root.isConnected) render(); });
  const originalClose = dlg.close;
  dlg.close = () => { if (typeof off === 'function') off(); originalClose(); };
  return dlg;
}
