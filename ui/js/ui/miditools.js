// MIDI tools dialog: drum map + step sequencer, humanize and transforms,
// arpeggiator, CC automation lanes, articulations, chord-chain assistant and
// hardware MIDI output.

import { el, openDialog, toast } from '../controls.js';
import * as actions from '../actions.js';
import { createTrack, TICKS_PER_QUARTER, barTicks, newId } from '../store.js';
import {
  DRUM_MAP, ARTICULATIONS, CHORD_CHAINS, patternToNotes, humanizeNotes, transformNotes,
  arpeggiate, buildChordChain, midiOut,
} from '../midiTools.js';
import { midiTuningMessages, tuningOf } from '../tuning.js';

export function openMidiToolsDialog({ store, engine }) {
  const body = el('div');
  let steps = 16;
  const pattern = { kick: [], snare: [], hat: [], openhat: [], clap: [], tomMid: [], crash: [], perc: [] };
  for (const drum of DRUM_MAP) pattern[drum.id] = new Array(32).fill(0);
  // start with a simple beat so the grid is not empty
  pattern.kick[0] = 1; pattern.kick[8] = 1;
  pattern.snare[4] = 1; pattern.snare[12] = 1;
  for (let i = 0; i < 16; i += 2) pattern.hat[i] = 1;
  let arpPitches = '60 64 67';
  let arpPattern = 'up';
  let arpRate = TICKS_PER_QUARTER / 4;
  let arpOctaves = 1;
  let ccNumber = 1;
  let chainMode = 'minor';
  let chainIndex = 0;
  let chainBars = 8;
  let midiPorts = [];
  let articulation = 'normal';

  const instrumentTrack = () => {
    const selected = store.findTrack(store.selection.trackId);
    if (selected && selected.kind === 'instrument') return selected;
    return store.project.tracks.find((t) => t.kind === 'instrument') || null;
  };

  const ensureInstrumentTrack = () => {
    const existing = instrumentTrack();
    if (existing) return existing;
    const track = createTrack(store.project.tracks.length, 'Tune Drums');
    store.do('Add instrument track', (draft) => {
      const t = { ...track, kind: 'instrument', icon: 'drums', instrument: { type: 'synth', wave: 'square', attack: 0.002, sustain: 0.25, release: 0.12, detune: 0.002, level: 0.3 }, notes: [] };
      draft.tracks.push(t);
    });
    const created = store.project.tracks[store.project.tracks.length - 1];
    store.selectTrack(created.id);
    return created;
  };

  const render = () => {
    body.replaceChildren();
    const track = instrumentTrack();

    // ── drum editor / step sequencer ──────────────────────────────────────
    const stepSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { steps = Number(e.target.value); render(); } });
    for (const n of [16, 32]) {
      const option = el('option', { value: String(n) }, `${n} steps`);
      if (n === steps) option.selected = true;
      stepSelect.append(option);
    }
    const grid = el('div', { class: 'drum-grid', style: { gridTemplateColumns: `56px repeat(${steps}, minmax(14px, 1fr))` } });
    const gridDrums = DRUM_MAP.filter((d) => Array.isArray(pattern[d.id]));
    for (const drum of gridDrums) {
      grid.append(el('div', { class: 'mini-label', style: { textAlign: 'right', paddingRight: '4px' } }, drum.label));
      for (let i = 0; i < steps; i++) {
        const on = !!pattern[drum.id][i];
        const beat = i % 4 === 0;
        grid.append(el('button', {
          class: `drum-step${on ? ' on' : ''}${beat ? ' beat' : ''}`,
          title: `${drum.label} · step ${i + 1}`,
          onclick: () => { pattern[drum.id][i] = on ? 0 : 1; render(); },
        }));
      }
    }
    const drumTools = el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '6px', marginTop: '8px' } },
      el('span', { class: 'mini-label' }, 'Step sequencer'), stepSelect,
      el('button', {
        class: 'btn sm active',
        onclick: () => {
          const target = ensureInstrumentTrack();
          const bpm = store.project.tempo.bpm;
          const stepTicks = TICKS_PER_QUARTER / 4;
          void bpm;
          const notes = patternToNotes(pattern, { steps, stepTicks, startTick: store.positionTicks() });
          if (!notes.length) { toast('No steps active'); return; }
          actions.addNotes(store, target.id, notes, 'Drum pattern');
          toast(`${notes.length} drum notes added to ${target.name}`);
        },
      }, 'Insert pattern'),
      el('button', {
        class: 'btn sm',
        onclick: () => { for (const drum of DRUM_MAP) pattern[drum.id] = new Array(32).fill(0); render(); },
      }, 'Clear'),
      el('span', { class: 'hint-text' }, track ? `Target: ${track.name}` : 'A new instrument track will be created'),
    );

    // ── transforms & humanize ─────────────────────────────────────────────
    const applyTransform = (op, value, label) => {
      if (!track || !(track.notes || []).length) { toast('Add notes to an instrument track first'); return; }
      const result = transformNotes(track.notes, op, value);
      actions.replaceNotes(store, track.id, result, label);
      toast(`${label}: ${result.length} notes`);
    };
    const arpSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { arpPattern = e.target.value; } });
    for (const [v, l] of [['up', 'Up'], ['down', 'Down'], ['updown', 'Up-Down'], ['random', 'Random']]) {
      const o = el('option', { value: v }, l); if (v === arpPattern) o.selected = true; arpSelect.append(o);
    }
    const arpRateSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { arpRate = Number(e.target.value); } });
    for (const [v, l] of [[TICKS_PER_QUARTER / 2, '1/8'], [TICKS_PER_QUARTER / 4, '1/16'], [TICKS_PER_QUARTER / 8, '1/32']]) {
      const o = el('option', { value: String(v) }, l); if (v === arpRate) o.selected = true; arpRateSelect.append(o);
    }
    const arpInput = el('input', { class: 'input', value: arpPitches, style: { width: '110px' }, onchange: (e) => { arpPitches = e.target.value; } });
    const arpOct = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { arpOctaves = Number(e.target.value); } });
    for (const n of [1, 2, 3]) {
      const o = el('option', { value: String(n) }, `${n} oct`); if (n === arpOctaves) o.selected = true; arpOct.append(o);
    }
    const artSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { articulation = e.target.value; } });
    for (const art of ARTICULATIONS) {
      const o = el('option', { value: art }, art[0].toUpperCase() + art.slice(1)); if (art === articulation) o.selected = true; artSelect.append(o);
    }

    const transformRow = el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '5px', marginTop: '10px' } },
      el('span', { class: 'mini-label' }, 'Notes'),
      el('button', { class: 'btn sm', onclick: () => applyTransform('transpose', 1, 'Transpose +1') }, 'Transpose +1'),
      el('button', { class: 'btn sm', onclick: () => applyTransform('transpose', -1, 'Transpose −1') }, '−1'),
      el('button', { class: 'btn sm', onclick: () => applyTransform('legato', 0, 'Legato') }, 'Legato'),
      el('button', { class: 'btn sm', onclick: () => applyTransform('staccato', 0, 'Staccato') }, 'Staccato'),
      el('button', { class: 'btn sm', onclick: () => applyTransform('quantize', 0, 'Quantize 1/16') }, 'Quantize 1/16'),
      el('button', { class: 'btn sm', onclick: () => applyTransform('velocityScale', 0.8, 'Velocity ×0.8') }, 'Vel ×0.8'),
      el('button', { class: 'btn sm', onclick: () => applyTransform('velocityScale', 1.25, 'Velocity ×1.25') }, 'Vel ×1.25'),
      el('button', {
        class: 'btn sm',
        onclick: () => {
          if (!track || !(track.notes || []).length) { toast('No notes to humanise'); return; }
          const result = humanizeNotes(track.notes, { timingTicks: 15, velocityRange: 0.12, seed: Date.now() & 0xffff });
          actions.replaceNotes(store, track.id, result, 'Humanize');
          toast('Humanised timing and velocity');
        },
      }, 'Humanize'),
      artSelect,
      el('button', { class: 'btn sm', onclick: () => applyTransform('articulation', articulation, `Articulation ${articulation}`) }, 'Apply articulation'),
    );

    // ── arpeggiator ───────────────────────────────────────────────────────
    const arpRow = el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '5px', marginTop: '8px' } },
      el('span', { class: 'mini-label' }, 'Arpeggiator'), arpInput, arpSelect, arpRateSelect, arpOct,
      el('button', {
        class: 'btn sm active',
        onclick: () => {
          const pitches = arpPitches.split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n) && n >= 0 && n <= 127);
          if (!pitches.length) { toast('Enter MIDI note numbers, e.g. 60 64 67'); return; }
          const target = ensureInstrumentTrack();
          const notes = arpeggiate(pitches, {
            pattern: arpPattern, rateTicks: arpRate, octaves: arpOctaves,
            lengthTicks: 4 * TICKS_PER_QUARTER, startTick: store.positionTicks(),
          });
          actions.addNotes(store, target.id, notes, 'Arpeggio');
          toast(`${notes.length} arpeggio notes added`);
        },
      }, 'Generate'),
    );

    // ── CC automation lane ────────────────────────────────────────────────
    const ccSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { ccNumber = Number(e.target.value); } });
    for (const [v, l] of [[1, 'CC1 Mod'], [11, 'CC11 Expression'], [7, 'CC7 Volume'], [74, 'CC74 Brightness'], [64, 'CC64 Sustain']]) {
      const o = el('option', { value: String(v) }, l); if (v === ccNumber) o.selected = true; ccSelect.append(o);
    }
    const ccRow = el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '5px', marginTop: '8px' } },
      el('span', { class: 'mini-label' }, 'CC automation'), ccSelect,
      el('button', {
        class: 'btn sm',
        onclick: () => {
          if (!track) { toast('Select a track first'); return; }
          const bar = barTicks(store.project);
          const start = store.positionTicks();
          const points = [
            { tick: start, value: 0 },
            { tick: start + bar * 4, value: 64 },
            { tick: start + bar * 8, value: 127 },
          ];
          actions.setCcLane(store, track.id, ccNumber, points, `CC${ccNumber} ramp`);
          toast(`CC${ccNumber} ramp written over 8 bars`);
        },
      }, 'Write ramp (8 bars)'),
      el('button', {
        class: 'btn sm',
        onclick: () => { if (track) actions.setCcLane(store, track.id, ccNumber, [], 'Clear CC lane'); },
      }, 'Clear'),
      el('span', { class: 'readout dim' }, track?.cc?.points?.length ? `CC${track.cc.cc} · ${track.cc.points.length} pts` : 'no CC lane'),
    );

    // ── chord chain assistant ─────────────────────────────────────────────
    const chainModeSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { chainMode = e.target.value; chainIndex = 0; render(); } });
    for (const mode of Object.keys(CHORD_CHAINS)) {
      const o = el('option', { value: mode }, mode[0].toUpperCase() + mode.slice(1)); if (mode === chainMode) o.selected = true; chainModeSelect.append(o);
    }
    const chains = CHORD_CHAINS[chainMode] || [];
    const chainSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { chainIndex = Number(e.target.value); } });
    chains.forEach((chain, i) => {
      const o = el('option', { value: String(i) }, chain.name); if (i === chainIndex) o.selected = true; chainSelect.append(o);
    });
    const barsSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { chainBars = Number(e.target.value); } });
    for (const n of [4, 8, 16]) {
      const o = el('option', { value: String(n) }, `${n} bars`); if (n === chainBars) o.selected = true; barsSelect.append(o);
    }
    const chainRow = el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '5px', marginTop: '8px' } },
      el('span', { class: 'mini-label' }, 'Chord chain'), chainModeSelect, chainSelect, barsSelect,
      el('button', {
        class: 'btn sm active',
        onclick: () => {
          const chain = (CHORD_CHAINS[chainMode] || [])[chainIndex];
          if (!chain) return;
          const events = buildChordChain(chain, { bars: chainBars, barTicks: barTicks(store.project), startTick: store.positionTicks() })
            .map((c) => ({ ...c, id: newId('chord') }));
          actions.setChords(store, events, 'Chord chain');
          toast(`${chain.name}: ${events.length} chords in the chord track`);
        },
      }, 'Write to chord track'),
    );

    // ── hardware MIDI output ──────────────────────────────────────────────
    const outRow = el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '6px', marginTop: '8px' } },
      el('span', { class: 'mini-label' }, 'MIDI out'),
      el('button', {
        class: 'btn sm',
        onclick: async () => { midiPorts = await midiOut.connect(); render(); },
      }, 'Scan outputs'),
      el('button', {
        class: 'btn sm',
        onclick: () => {
          if (!midiPorts.length) { toast('No MIDI output found — scan outputs'); return; }
          const tuning = tuningOf(store.project);
          const note = midiTuningMessages(60, tuning, { velocity: 100 });
          const off = { status: 0x80, data: [note[note.length - 1].data[0], 0] };
          midiOut.send(midiPorts[0].id, [...note, off]);
          toast(`Sent C4 (with tuning messages) to ${midiPorts[0].name}`);
        },
      }, 'Test note C4'),
      el('span', { class: 'hint-text' }, midiPorts.length ? midiPorts.map((p) => p.name).join(', ') : 'no MIDI outputs scanned'),
    );

    body.append(
      el('div', { class: 'mini-label', style: { marginBottom: '4px' } }, 'Drum editor · step sequencer'),
      grid, drumTools,
      transformRow, arpRow, ccRow, chainRow, outRow,
    );
  };

  const dlg = openDialog({
    title: 'MIDI Tools',
    body,
    footer: [el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Close')],
    width: 'min(660px, 100%)',
  });
  render();
  const off = store.on('project', () => { if (dlg.root.isConnected) render(); });
  const originalClose = dlg.close;
  dlg.close = () => { if (typeof off === 'function') off(); originalClose(); };
  return dlg;
}
