// Bottom editor: Clip (numeric editing + processes), MIDI (piano roll) and
// Automation (lane editor).

import { el, clamp, toast, fmtDb, fmtPan } from '../controls.js';
import { TICKS_PER_QUARTER, barTicks, projectEndTicks, newId } from '../store.js';
import { mediaRegistry } from '../media.js';
import * as actions from '../actions.js';
import { dbToGain } from '../audio/mixer.js';
import { PROCESSES } from '../audio/processing.js';

const AUTOMATION_MODES = [
  ['read', 'Read'], ['touch', 'Touch'], ['latch', 'Latch'], ['write', 'Write'], ['off', 'Off'],
];

const LOWEST_PITCH = 48;
const PITCH_ROWS = 36;
const BLACK_KEYS = [1, 3, 6, 8, 10];
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function createEditor({ store, engine, hostEl }) {
  let tab = 'clip';
  let autoParam = 'volume';
  let autoTrackId = null;
  let localPoints = null;
  let dragPoint = null;

  // MIDI state
  let midiGridSteps = 4;       // note length in grid units for new notes (1 = grid)
  let midiGridTicks = TICKS_PER_QUARTER / 4;
  let midiVelocity = 0.8;
  let midiOctave = 4;
  let midiSelectedNoteId = null;
  let midiPreview = null;
  let midiDrag = null;
  let midiCanvas = null;
  let midiWrap = null;
  const heldNotes = [];

  const head = el('div', { class: 'editor-head' });
  const body = el('div', { class: 'editor-body' });
  hostEl.append(head, body);

  const tabButtons = new Map();
  for (const [id, label] of [['clip', 'Clip'], ['midi', 'MIDI'], ['automation', 'Automation']]) {
    const btn = el('button', { class: 'btn sm', onclick: () => { tab = id; render(); } }, label);
    tabButtons.set(id, btn);
    head.append(btn);
  }
  const hint = el('span', { class: 'hint-text', style: { flex: '1', textAlign: 'right' } });
  const collapseBtn = el('button', { class: 'btn sm ghost', title: 'Collapse editor', onclick: () => hostEl.classList.toggle('collapsed') }, '▾');
  head.append(hint, collapseBtn);

  const laneWrap = el('div', { class: 'auto-lane', style: { marginTop: '8px' } });
  const canvas = el('canvas');
  const gridEl = el('div', { class: 'auto-grid' });
  laneWrap.append(gridEl, canvas);

  // ── clip tab ──────────────────────────────────────────────────────────
  function renderClipTab() {
    const clipId = store.selection.clipIds[0];
    const found = clipId ? store.findClip(clipId) : null;
    if (!found) {
      body.replaceChildren(el('div', { class: 'hint-text' }, 'Select a clip in the timeline to edit its timing, gain and fades here.'));
      hint.textContent = 'Drag clips on the timeline · S splits at the playhead';
      return;
    }
    const { clip } = found;
    const entry = mediaRegistry.get(clip.source);

    const num = (label, value, step, onChange) => el('div', { class: 'field' },
      el('label', {}, label),
      el('input', {
        class: 'input', type: 'number', step, value: String(value),
        onchange: (e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(v); },
      }),
    );

    const processRow = el('div', { class: 'insp-row', style: { marginTop: '8px', flexWrap: 'wrap' } },
      el('span', { class: 'mini-label' }, 'Process'),
      ...PROCESSES.map((def) => el('button', {
        class: 'btn sm', title: def.label,
        onclick: () => {
          const done = actions.processClipSource(store, clip.id, def.id);
          toast(done ? `${def.label} ✓` : 'Nothing to process');
        },
      }, def.label.split(' ')[0])),
    );

    body.replaceChildren(el('div', { class: 'clip-info-grid' },
      num('Start (beats)', Math.round((clip.startTicks / TICKS_PER_QUARTER) * 1000) / 1000, '0.25',
        (v) => actions.updateClip(store, clip.id, { startTicks: Math.max(0, Math.round(v * TICKS_PER_QUARTER)) }, 'Move clip')),
      num('Length (beats)', Math.round((clip.lengthTicks / TICKS_PER_QUARTER) * 1000) / 1000, '0.25',
        (v) => actions.updateClip(store, clip.id, { lengthTicks: Math.max(120, Math.round(v * TICKS_PER_QUARTER)) }, 'Clip length')),
      num('Source offset (beats)', Math.round((clip.offsetTicks / TICKS_PER_QUARTER) * 1000) / 1000, '0.25',
        (v) => actions.updateClip(store, clip.id, { offsetTicks: Math.max(0, Math.round(v * TICKS_PER_QUARTER)) }, 'Clip offset')),
      num('Gain (dB)', Math.round(20 * Math.log10(clip.gain || 1) * 100) / 100, '0.5',
        (v) => actions.updateClip(store, clip.id, { gain: dbToGain(clamp(v, -60, 24)) }, 'Clip gain')),
      num('Fade in (beats)', Math.round((clip.fadeInTicks / TICKS_PER_QUARTER) * 1000) / 1000, '0.25',
        (v) => actions.updateClip(store, clip.id, { fadeInTicks: clamp(Math.round(v * TICKS_PER_QUARTER), 0, clip.lengthTicks - clip.fadeOutTicks) }, 'Fade in')),
      num('Fade out (beats)', Math.round((clip.fadeOutTicks / TICKS_PER_QUARTER) * 1000) / 1000, '0.25',
        (v) => actions.updateClip(store, clip.id, { fadeOutTicks: clamp(Math.round(v * TICKS_PER_QUARTER), 0, clip.lengthTicks - clip.fadeInTicks) }, 'Fade out')),
      num('Pitch (semitones)', clip.pitchSemitones || 0, '1',
        (v) => actions.setClipPitch(store, clip.id, Math.round(v))),
      num('Lane', clip.lane || 0, '1',
        (v) => actions.setClipLane(store, clip.id, Math.round(v))),
    ), processRow, el('div', { class: 'insp-row', style: { marginTop: '8px' } },
      el('span', { class: 'readout dim', style: { flex: '1' } },
        `${clip.name} · ${entry ? entry.name : 'source missing'} · ${clip.startTicks} → ${clip.startTicks + clip.lengthTicks} ticks`),
      el('button', { class: 'btn sm', onclick: () => { if (!actions.splitAtPlayhead(store)) toast('Move the playhead inside the clip first'); } }, 'Split at playhead'),
      el('button', { class: 'btn sm', onclick: () => actions.duplicateSelectedClips(store) }, 'Duplicate'),
      el('button', { class: 'btn sm warn', onclick: () => actions.deleteSelectedClips(store) }, 'Delete'),
    ));
    hint.textContent = 'Clip mode — numbers for exact timing, processes for repair and stretch';
  }

  // ── MIDI tab ──────────────────────────────────────────────────────────
  function selectedInstrumentTrack() {
    const tracks = store.project.tracks;
    const selected = store.findTrack(store.selection.trackId);
    if (selected && selected.kind === 'instrument') return selected;
    return tracks.find((t) => t.kind === 'instrument') || null;
  }

  function midiRangeTicks() {
    const project = store.project;
    const bar = barTicks(project);
    return Math.max(projectEndTicks(project) + bar, bar * 4);
  }

  function pitchToRow(pitch) {
    return LOWEST_PITCH + PITCH_ROWS - 1 - pitch;
  }

  function drawMidi() {
    const track = selectedInstrumentTrack();
    if (!midiCanvas || !midiWrap) return;
    const w = midiWrap.clientWidth;
    const h = midiWrap.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    midiCanvas.width = Math.round(w * dpr);
    midiCanvas.height = Math.round(h * dpr);
    const ctx = midiCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const range = midiRangeTicks();
    const rowH = h / PITCH_ROWS;

    for (let row = 0; row < PITCH_ROWS; row++) {
      const pitch = LOWEST_PITCH + PITCH_ROWS - 1 - row;
      const isBlack = BLACK_KEYS.includes(((pitch % 12) + 12) % 12);
      ctx.fillStyle = isBlack ? 'rgba(255,255,255,0.02)' : 'rgba(255,255,255,0.05)';
      ctx.fillRect(26, row * rowH, w - 26, rowH);
    }

    ctx.fillStyle = '#0b0d0f';
    ctx.fillRect(0, 0, 26, h);
    for (let row = 0; row < PITCH_ROWS; row++) {
      const pitch = LOWEST_PITCH + PITCH_ROWS - 1 - row;
      const isBlack = BLACK_KEYS.includes(((pitch % 12) + 12) % 12);
      ctx.fillStyle = isBlack ? '#1a1d21' : '#d9d3c5';
      ctx.fillRect(2, row * rowH + 0.5, 22, Math.max(1, rowH - 1));
      if (pitch % 12 === 0) {
        ctx.fillStyle = '#0b0d0f';
        ctx.font = '8px ui-monospace';
        ctx.fillText(`C${Math.floor(pitch / 12) - 1}`, 4, row * rowH + rowH - 1.5);
      }
    }

    for (let t = 0; t <= range; t += midiGridTicks) {
      const x = Math.round(26 + ((w - 26) * t) / range);
      const strong = t % TICKS_PER_QUARTER === 0;
      ctx.fillStyle = strong ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.035)';
      ctx.fillRect(x, 0, 1, h);
    }

    if (!track) return;
    for (const note of track.notes || []) {
      const preview = midiPreview && midiPreview.noteId === note.id ? midiPreview : null;
      const tick = preview ? preview.tick : note.tick;
      const pitch = preview ? preview.pitch : note.pitch;
      const length = preview ? preview.lengthTicks : note.lengthTicks;
      const row = pitchToRow(pitch);
      if (row < 0 || row >= PITCH_ROWS) continue;
      const x = 26 + ((w - 26) * tick) / range;
      const width = Math.max(4, ((w - 26) * length) / range);
      const y = row * rowH;
      ctx.fillStyle = note.id === midiSelectedNoteId ? '#f8d08c' : '#e3a455';
      ctx.globalAlpha = 0.4 + 0.6 * (note.velocity ?? 0.8);
      ctx.fillRect(x, y + 1, width, Math.max(2, rowH - 2));
      ctx.globalAlpha = 1;
    }
  }

  function midiPointToCell(event) {
    const rect = midiWrap.getBoundingClientRect();
    const x = clamp(event.clientX - rect.left, 26, rect.width);
    const y = clamp(event.clientY - rect.top, 0, rect.height - 1);
    const range = midiRangeTicks();
    const rowH = rect.height / PITCH_ROWS;
    const row = Math.floor(y / rowH);
    const tick = ((x - 26) / (rect.width - 26)) * range;
    return { tick, pitch: LOWEST_PITCH + PITCH_ROWS - 1 - row, x, y, width: rect.width, range };
  }

  function hitNote(track, event) {
    const cell = midiPointToCell(event);
    const range = midiRangeTicks();
    const rect = midiWrap.getBoundingClientRect();
    for (let i = (track.notes || []).length - 1; i >= 0; i--) {
      const note = track.notes[i];
      if (note.pitch !== cell.pitch) continue;
      const x0 = 26 + ((rect.width - 26) * note.tick) / range;
      const wpx = Math.max(4, ((rect.width - 26) * note.lengthTicks) / range);
      if (cell.x >= x0 - 3 && cell.x <= x0 + wpx + 3) {
        return { note, onRightEdge: cell.x > x0 + wpx - 5 };
      }
    }
    return null;
  }

  function previewToY(pitch) {
    const rect = midiWrap.getBoundingClientRect();
    return (pitchToRow(pitch) + 0.5) * (rect.height / PITCH_ROWS);
  }

  function renderMidiTab() {
    const track = selectedInstrumentTrack();
    if (!track) {
      body.replaceChildren(el('div', { class: 'hint-text' },
        'No instrument track yet. Open the browser → Instruments and add Tune Synth (or drop a sample as a sampler).'));
      hint.textContent = 'MIDI';
      midiCanvas = null;
      midiWrap = null;
      return;
    }

    const gridSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { midiGridTicks = Number(e.target.value); render(); } });
    for (const [value, label] of [[TICKS_PER_QUARTER, 'Grid 1/4'], [TICKS_PER_QUARTER / 2, 'Grid 1/8'], [TICKS_PER_QUARTER / 4, 'Grid 1/16'], [TICKS_PER_QUARTER / 8, 'Grid 1/32']]) {
      const option = el('option', { value }, label);
      if (Number(value) === midiGridTicks) option.selected = true;
      gridSelect.append(option);
    }

    const lengthSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { midiGridSteps = Number(e.target.value); } });
    for (const [value, label] of [[1, 'Len 1 step'], [2, 'Len 2 steps'], [4, 'Len 4 steps'], [8, 'Len 8 steps']]) {
      const option = el('option', { value }, label);
      if (value === midiGridSteps) option.selected = true;
      lengthSelect.append(option);
    }

    const velocitySlider = el('input', {
      type: 'range', min: '0.1', max: '1', step: '0.05', value: String(midiVelocity), style: { width: '70px' },
      oninput: (e) => { midiVelocity = Number(e.target.value); },
    });

    const instrumentLabel = track.instrument?.type === 'sampler' ? 'Sampler' : `Synth · ${track.instrument?.wave || 'saw'}`;

    // on-screen keyboard (one octave + the C above, plus octave buttons)
    const keysEl = el('div', { class: 'midi-keys' });
    const playNote = (pitch) => {
      engine.noteOn(track.id, pitch, midiVelocity);
      heldNotes.push(pitch);
    };
    const releaseNote = (pitch) => {
      engine.noteOff(track.id, pitch);
      const i = heldNotes.indexOf(pitch);
      if (i >= 0) heldNotes.splice(i, 1);
    };
    const buildKeys = () => {
      keysEl.replaceChildren();
      keysEl.append(
        el('button', { class: 'btn sm', onclick: () => { midiOctave = Math.max(0, midiOctave - 1); render(); } }, '−'),
        el('span', { class: 'mini-label', style: { padding: '0 4px' } }, `Oct ${midiOctave}`),
        el('button', { class: 'btn sm', onclick: () => { midiOctave = Math.min(8, midiOctave + 1); render(); } }, '+'),
      );
      for (let i = 0; i <= 12; i++) {
        const pitch = midiOctave * 12 + i;
        const name = `${NOTE_NAMES[i % 12]}${Math.floor(pitch / 12) - 1}`;
        const black = BLACK_KEYS.includes(i % 12);
        const key = el('button', {
          class: `midi-key${black ? ' black' : ''}`,
          title: `${name} (${pitch})`,
          onpointerdown: (e) => { e.preventDefault(); key.setPointerCapture(e.pointerId); playNote(pitch); },
          onpointerup: () => releaseNote(pitch),
          onpointercancel: () => releaseNote(pitch),
        }, name);
        keysEl.append(key);
      }
    };
    buildKeys();

    midiWrap = el('div', { class: 'midi-wrap' });
    midiCanvas = el('canvas');
    midiWrap.append(midiCanvas);

    body.replaceChildren(
      el('div', { class: 'insp-row', style: { flexWrap: 'wrap' } },
        el('span', { class: 'mini-label' }, `${track.name} · ${instrumentLabel}`),
        gridSelect, lengthSelect,
        el('span', { class: 'mini-label' }, 'Velocity'), velocitySlider,
        el('button', { class: 'btn sm', onclick: () => actions.quantizeNotes(store, track.id, midiGridTicks) }, 'Quantize'),
        el('span', { style: { flex: '1' } }),
        el('div', { class: 'midi-keys-row' }, keysEl),
      ),
      midiWrap,
    );
    requestAnimationFrame(drawMidi);
    hint.textContent = 'Click to add a note · drag to move · drag the right edge to resize · double-click to delete';
  }

  // MIDI canvas interaction
  function attachMidiEvents() {
    if (midiWrap.dataset.bound === '1') return;
    midiWrap.dataset.bound = '1';

    midiWrap.addEventListener('pointerdown', (event) => {
      const track = selectedInstrumentTrack();
      if (!track) return;
      const rect = midiWrap.getBoundingClientRect();
      const cell = midiPointToCell(event);

      if (cell.x <= 27) {                       // keyboard strip: audition
        engine.noteOn(track.id, cell.pitch, midiVelocity);
        heldNotes.push(cell.pitch);
        midiWrap.dataset.keyNote = String(heldNotes.length - 1);
        return;
      }

      const hit = hitNote(track, event);
      if (hit) {
        midiSelectedNoteId = hit.note.id;
        midiDrag = {
          mode: hit.onRightEdge ? 'resize' : 'move',
          trackId: track.id,
          note: hit.note,
          startX: event.clientX,
          startY: event.clientY,
          preview: { noteId: hit.note.id, tick: hit.note.tick, pitch: hit.note.pitch, lengthTicks: hit.note.lengthTicks },
        };
        midiPreview = midiDrag.preview;
        engine.noteOn(track.id, hit.note.pitch, midiVelocity);
        setTimeout(() => engine.noteOff(track.id, hit.note.pitch), 160);
      } else {
        const tick = store.snapTick(cell.tick);
        const note = actions.createNote({ tick, pitch: cell.pitch, lengthTicks: midiGridTicks * midiGridSteps, velocity: midiVelocity });
        midiSelectedNoteId = note.id;
        actions.addNote(store, track.id, note);
        midiDrag = {
          mode: 'move',
          trackId: track.id,
          note,
          startX: event.clientX,
          startY: event.clientY,
          preview: { noteId: note.id, tick: note.tick, pitch: note.pitch, lengthTicks: note.lengthTicks },
        };
        midiPreview = midiDrag.preview;
        engine.noteOn(track.id, note.pitch, midiVelocity);
        setTimeout(() => engine.noteOff(track.id, note.pitch), 160);
      }
      requestAnimationFrame(drawMidi);
      event.preventDefault();
    });

    midiWrap.addEventListener('pointermove', (event) => {
      if (!midiDrag) return;
      const rect = midiWrap.getBoundingClientRect();
      const range = midiRangeTicks();
      const dx = event.clientX - midiDrag.startX;
      const dy = event.clientY - midiDrag.startY;
      const dTicks = (dx / Math.max(1, rect.width - 26)) * range;
      const dPitch = -Math.round(dy / Math.max(1, rect.height / PITCH_ROWS));
      const origin = midiDrag.note;
      if (midiDrag.mode === 'move') {
        midiDrag.preview.tick = store.snapTick(Math.max(0, origin.tick + dTicks));
        midiDrag.preview.pitch = clamp(origin.pitch + dPitch, LOWEST_PITCH, LOWEST_PITCH + PITCH_ROWS - 1);
      } else {
        midiDrag.preview.lengthTicks = Math.max(midiGridTicks, store.snapTick(Math.max(0, origin.lengthTicks + dTicks)) || midiGridTicks);
      }
      requestAnimationFrame(drawMidi);
    });

    midiWrap.addEventListener('dblclick', (event) => {
      const track = selectedInstrumentTrack();
      if (!track) return;
      const hit = hitNote(track, event);
      if (hit) actions.removeNote(store, track.id, hit.note.id);
    });
  }

  function finishMidiDrag() {
    if (midiWrap && midiWrap.dataset.keyNote !== undefined) {
      const index = Number(midiWrap.dataset.keyNote);
      const pitch = heldNotes[index];
      if (pitch !== undefined) {
        engine.noteOff(selectedInstrumentTrack()?.id, pitch);
        heldNotes.splice(index, 1);
      }
      delete midiWrap.dataset.keyNote;
    }
    if (!midiDrag) return;
    const drag = midiDrag;
    midiDrag = null;
    midiPreview = null;
    const preview = drag.preview;
    if (drag.mode === 'move') {
      if (preview.tick !== drag.note.tick || preview.pitch !== drag.note.pitch) {
        actions.updateNote(store, drag.trackId, preview.noteId, { tick: preview.tick, pitch: preview.pitch }, 'Move note');
      }
    } else if (preview.lengthTicks !== drag.note.lengthTicks) {
      actions.updateNote(store, drag.trackId, preview.noteId, { lengthTicks: preview.lengthTicks }, 'Resize note');
    }
    requestAnimationFrame(drawMidi);
  }
  window.addEventListener('pointerup', finishMidiDrag);
  window.addEventListener('pointercancel', finishMidiDrag);

  // ── automation tab ────────────────────────────────────────────────────
  function automationRange() {
    const project = store.project;
    const bar = barTicks(project);
    return Math.max(projectEndTicks(project) + bar * 2, bar * 8);
  }

  function valueToY(param, value, height) {
    if (param === 'volume') return (1 - (value + 60) / 66) * height;
    return (1 - (value + 1) / 2) * height;
  }

  function yToValue(param, y, height) {
    const t = 1 - y / height;
    if (param === 'volume') return clamp(-60 + t * 66, -60, 6);
    return clamp(t * 2 - 1, -1, 1);
  }

  function selectedAutomationTrack() {
    const tracks = store.project.tracks;
    return tracks.find((t) => t.id === autoTrackId) || store.findTrack(store.selection.trackId) || tracks[0] || null;
  }

  function drawAutomation() {
    const track = selectedAutomationTrack();
    const w = laneWrap.clientWidth;
    const h = laneWrap.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const range = automationRange();
    const bar = barTicks(store.project);
    const barPx = (bar / range) * w;
    gridEl.style.backgroundSize = `${Math.max(6, barPx)}px 100%`;

    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const y = (h / 4) * i + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    if (!track) return;
    const baseValue = autoParam === 'volume' ? track.volumeDb : track.pan;
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    const baseY = valueToY(autoParam, baseValue, h);
    ctx.moveTo(0, baseY);
    ctx.lineTo(w, baseY);
    ctx.stroke();
    ctx.setLineDash([]);

    const points = localPoints || track.automation?.[autoParam]?.points || [];
    if (points.length) {
      ctx.beginPath();
      const first = points[0];
      ctx.moveTo(0, valueToY(autoParam, first.value, h));
      for (const p of points) ctx.lineTo((p.tick / range) * w, valueToY(autoParam, p.value, h));
      ctx.lineTo(w, valueToY(autoParam, points[points.length - 1].value, h));
      ctx.strokeStyle = '#e3a455';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    for (const p of points) {
      const x = (p.tick / range) * w;
      const y = valueToY(autoParam, p.value, h);
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#f6c27a';
      ctx.fill();
      ctx.strokeStyle = '#1a1206';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  function renderAutomationTab() {
    const track = selectedAutomationTrack();
    if (track && autoTrackId !== track.id) {
      autoTrackId = track.id;
      localPoints = null;
    }
    localPoints = localPoints || (track ? structuredClone(track.automation?.[autoParam]?.points || []) : []);

    const trackSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { autoTrackId = e.target.value; localPoints = null; render(); } });
    for (const t of store.project.tracks) {
      const option = el('option', { value: t.id }, t.name);
      if (track && t.id === track.id) option.selected = true;
      trackSelect.append(option);
    }

    const paramSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { autoParam = e.target.value; localPoints = null; render(); } });
    for (const [value, label] of [['volume', 'Volume'], ['pan', 'Pan']]) {
      const option = el('option', { value }, label);
      if (value === autoParam) option.selected = true;
      paramSelect.append(option);
    }

    const modeSelect = el('select', {
      class: 'input', style: { width: 'auto' },
      onchange: (e) => { if (track) actions.setAutomationMode(store, track.id, autoParam, e.target.value); },
    });
    for (const [value, label] of AUTOMATION_MODES) {
      const option = el('option', { value }, label);
      if ((track?.automation?.[autoParam]?.mode || 'read') === value) option.selected = true;
      modeSelect.append(option);
    }

    body.replaceChildren(
      el('div', { class: 'insp-row', style: { flexWrap: 'wrap' } },
        el('span', { class: 'mini-label' }, 'Track'), trackSelect,
        el('span', { class: 'mini-label' }, 'Parameter'), paramSelect,
        el('span', { class: 'mini-label' }, 'Mode'), modeSelect,
        el('span', { style: { flex: '1' } }),
        el('button', {
          class: 'btn sm', onclick: () => { if (track) actions.clearAutomation(store, track.id, autoParam); },
        }, 'Clear'),
      ),
      laneWrap,
      el('div', { class: 'hint-text', style: { marginTop: '6px' } },
        'Click to add a point · drag to move · double-click a point to remove. Touch/Latch/Write record fader moves while the transport is rolling.'),
    );
    requestAnimationFrame(drawAutomation);
    hint.textContent = 'Automation lane';
  }

  laneWrap.addEventListener('pointerdown', (event) => {
    const track = selectedAutomationTrack();
    if (!track) return;
    const rect = laneWrap.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const w = rect.width;
    const h = rect.height;
    const range = automationRange();

    if (!localPoints) localPoints = structuredClone(track.automation?.[autoParam]?.points || []);
    let hit = null;
    for (const p of localPoints) {
      const px = (p.tick / range) * w;
      const py = valueToY(autoParam, p.value, h);
      if (Math.hypot(px - x, py - y) < 11) { hit = p; break; }
    }
    if (!hit) {
      hit = { tick: store.snapTick((x / w) * range), value: yToValue(autoParam, y, h) };
      localPoints.push(hit);
      localPoints.sort((a, b) => a.tick - b.tick);
    }
    dragPoint = hit;
    try { laneWrap.setPointerCapture(event.pointerId); } catch (error) { /* synthetic events */ }
    drawAutomation();
    event.preventDefault();
  });

  laneWrap.addEventListener('pointermove', (event) => {
    if (!dragPoint) return;
    const rect = laneWrap.getBoundingClientRect();
    const x = clamp(event.clientX - rect.left, 0, rect.width);
    const y = clamp(event.clientY - rect.top, 0, rect.height);
    const range = automationRange();
    dragPoint.tick = store.snapTick((x / rect.width) * range);
    dragPoint.value = yToValue(autoParam, y, rect.height);
    drawAutomation();
  });

  function endAutomationDrag() {
    if (!dragPoint) return;
    dragPoint = null;
    const track = selectedAutomationTrack();
    if (!track || !localPoints) return;
    const points = localPoints.map((p) => ({ tick: Math.max(0, Math.round(p.tick)), value: p.value })).sort((a, b) => a.tick - b.tick);
    const trackId = track.id;
    const param = autoParam;
    store.do('Edit automation', (draft) => {
      const t = draft.tracks.find((x) => x.id === trackId);
      if (!t) return;
      t.automation[param].points = points;
      if (t.automation[param].mode === 'off') t.automation[param].mode = 'read';
    });
    localPoints = points;
  }
  window.addEventListener('pointerup', endAutomationDrag);
  window.addEventListener('pointercancel', endAutomationDrag);

  laneWrap.addEventListener('dblclick', (event) => {
    const track = selectedAutomationTrack();
    if (!track) return;
    const rect = laneWrap.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const w = rect.width;
    const h = rect.height;
    const range = automationRange();
    const points = localPoints || track.automation?.[autoParam]?.points || [];
    let index = -1;
    points.forEach((p, i) => {
      const px = (p.tick / range) * w;
      const py = valueToY(autoParam, p.value, h);
      if (Math.hypot(px - x, py - y) < 11) index = i;
    });
    if (index >= 0) actions.removeAutomationPoint(store, track.id, autoParam, index);
  });

  function render() {
    for (const [id, btn] of tabButtons) btn.classList.toggle('active', id === tab);
    body.classList.toggle('hidden', hostEl.classList.contains('collapsed'));
    if (tab === 'midi') hostEl.style.height = '310px';
    else if (tab === 'automation') hostEl.style.height = '';
    else hostEl.style.height = '';

    if (tab === 'clip') {
      body.replaceChildren();
      renderClipTab();
    } else if (tab === 'midi') {
      body.replaceChildren();
      renderMidiTab();
      attachMidiEvents();
    } else {
      renderAutomationTab();
    }
  }

  store.on('project', () => { localPoints = null; midiPreview = null; render(); });
  store.on('selection', () => { if (tab !== 'automation') render(); else render(); });
  render();
  window.addEventListener('resize', () => {
    if (tab === 'automation') drawAutomation();
    if (tab === 'midi') drawMidi();
  });
  return { refresh: render };
}
