// Bottom editor: Clip (numeric editing + processes), MIDI (piano roll) and
// Automation (lane editor).

import { el, clamp, toast, fmtDb, fmtPan } from '../controls.js';
import { TICKS_PER_QUARTER, barTicks, projectEndTicks, newId } from '../store.js';
import { mediaRegistry } from '../media.js';
import * as actions from '../actions.js';
import { dbToGain } from '../audio/mixer.js';
import { PROCESSES } from '../audio/processing.js';
import { toMusicXml, fromMusicXml, scoreText, buildPrintableScoreHtml } from '../musicxml.js';
import { downloadBytes } from '../audio/wav.js';
import { INSERT_PARAM_DEFS } from '../audio/insertparams.js';
import { normalizeTuning } from '../tuning.js';
import { openTuningDialog } from './tuningdialog.js';
import { openMidiToolsDialog } from './miditools.js';
import { openVocalToolsDialog } from './vocaltools.js';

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
  let midiCents = 0;
  let midiCentsInput = null;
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
  for (const [id, label] of [['clip', 'Clip'], ['midi', 'MIDI'], ['score', 'Score'], ['automation', 'Automation']]) {
    const btn = el('button', { class: 'btn sm', onclick: () => { hostEl.classList.remove('collapsed'); tab = id; render(); } }, label);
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
      el('button', {
        class: 'btn sm', title: 'Vocal edit & repair: pitch/formant, noise, clicks, alignment, ARA analysis',
        onclick: () => openVocalToolsDialog({ store }),
      }, 'Vocal tools'),
    );

    const smartRow = el('div', { class: 'insp-row', style: { marginTop: '8px', flexWrap: 'wrap' } },
      el('span', { class: 'mini-label' }, 'Smart'),
      el('button', {
        class: 'btn sm', title: 'Detect tempo, key and chords; fills the chord track and keeps the transcription',
        onclick: () => {
          const result = actions.analyzeClip(store, clip.id);
          if (!result) { toast('Nothing to analyse'); return; }
          toast(`${result.tempo.toFixed(1)} BPM · ${result.key.name} · ${result.chords.length} chords · ${result.notes.length} notes`);
        },
      }, 'Analyze'),
      el('button', {
        class: 'btn sm', title: 'Split into drums / bass / melodic tracks (local DSP)',
        onclick: () => {
          toast('Separating stems…');
          setTimeout(() => {
            const stems = actions.separateClipStems(store, clip.id);
            toast(stems ? `${stems.length} stem tracks created` : 'Nothing to separate');
          }, 30);
        },
      }, 'Stems'),
      el('button', {
        class: 'btn sm', title: 'Transcribe the melody to a new MIDI instrument track',
        onclick: () => {
          toast('Transcribing…');
          setTimeout(() => {
            const count = actions.transcribeToMidiTrack(store, clip.id);
            toast(count ? `${count} notes transcribed` : 'No melody found');
          }, 30);
        },
      }, 'Audio → MIDI'),
      el('button', {
        class: 'btn sm', title: 'Detect drum hits (kick / snare / hat) and write them as MIDI notes',
        onclick: () => {
          toast('Detecting drum hits…');
          setTimeout(() => {
            const count = actions.transcribeDrumsToMidiTrack(store, clip.id);
            toast(count ? `${count} drum hits written` : 'No drum hits found');
          }, 30);
        },
      }, 'Drums → MIDI'),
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
    ), processRow, smartRow, el('div', { class: 'insp-row', style: { marginTop: '8px' } },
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
      if (note.cents) {
        ctx.fillStyle = '#1a1206';
        ctx.fillRect(x + 1, y + 1, 2, Math.max(2, rowH - 2));
        if (width > 30) {
          ctx.font = '9px system-ui, sans-serif';
          ctx.fillText(`${note.cents > 0 ? '+' : ''}${note.cents}¢`, x + 5, y + rowH - 3);
        }
      }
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

    const tuning = normalizeTuning(store.project.tuning);
    const centsSlider = el('input', {
      type: 'range', min: '-100', max: '100', step: '5', value: String(midiCents), style: { width: '64px' },
      title: 'Per-note pitch bend in cents',
      oninput: (e) => {
        midiCents = Number(e.target.value);
        const selected = (track.notes || []).find((n) => n.id === midiSelectedNoteId);
        if (selected) actions.updateNote(store, track.id, selected.id, { cents: midiCents }, 'Note cents');
      },
    });
    midiCentsInput = centsSlider;
    const centsReadout = el('span', { class: 'readout dim' }, `${midiCents > 0 ? '+' : ''}${midiCents}¢`);
    centsSlider.addEventListener('input', () => { centsReadout.textContent = `${midiCents > 0 ? '+' : ''}${midiCents}¢`; });
    const selectedNote = (track.notes || []).find((n) => n.id === midiSelectedNoteId);
    if (selectedNote) {
      midiCents = selectedNote.cents ?? 0;
      centsSlider.value = String(midiCents);
      centsReadout.textContent = `${midiCents > 0 ? '+' : ''}${midiCents}¢`;
    }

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
        el('span', { class: 'mini-label' }, 'Cents'), centsSlider, centsReadout,
        el('button', { class: 'btn sm', onclick: () => actions.quantizeNotes(store, track.id, midiGridTicks) }, 'Quantize'),
        el('button', {
          class: 'btn sm', title: 'Tuning & microtonal',
          onclick: () => openTuningDialog({ store, engine }),
        }, `Tuning · ${tuning.name}`),
        el('button', {
          class: 'btn sm', title: 'Drum editor, step sequencer, transforms, arpeggiator, CC, MIDI out',
          onclick: () => openMidiToolsDialog({ store, engine }),
        }, 'MIDI tools'),
        el('span', { style: { flex: '1' } }),
        el('div', { class: 'midi-keys-row' }, keysEl),
      ),
      midiWrap,
    );
    requestAnimationFrame(drawMidi);
    hint.textContent = 'Click to add a note · drag to move · drag the right edge to resize · double-click to delete · Cents bends the selected note';
  }

  // MIDI canvas interaction
  function attachMidiEvents() {
    if (!midiWrap || midiWrap.dataset.bound === '1') return;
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
        midiCents = hit.note.cents ?? 0;
        if (midiCentsInput) midiCentsInput.value = String(midiCents);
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
        const note = actions.createNote({ tick, pitch: cell.pitch, lengthTicks: midiGridTicks * midiGridSteps, velocity: midiVelocity, cents: midiCents });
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

  /** Range and resting value of any automation lane (track or insert parameter). */
  function autoLaneInfo(track, param) {
    if (param === 'volume') return { min: -60, max: 6, base: track?.volumeDb ?? 0 };
    if (param === 'pan') return { min: -1, max: 1, base: track?.pan ?? 0 };
    if (param.startsWith('ins:')) {
      const [, insertId, name] = param.split(':');
      const insert = track?.inserts?.find((i) => i.id === insertId);
      const def = insert ? (INSERT_PARAM_DEFS[insert.type] || []).find(([p]) => p === name) : null;
      if (!def) return { min: 0, max: 1, base: 0 };
      return { min: def[2], max: def[3], base: insert.params?.[name] ?? def[4] };
    }
    return { min: -1, max: 1, base: 0 };
  }

  function valueToY(param, value, height, track) {
    const info = autoLaneInfo(track, param);
    const span = info.max - info.min || 1;
    return (1 - clamp((value - info.min) / span, 0, 1)) * height;
  }

  function yToValue(param, y, height, track) {
    const info = autoLaneInfo(track, param);
    const t = 1 - y / height;
    return clamp(info.min + t * (info.max - info.min), info.min, info.max);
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
    const baseValue = autoLaneInfo(track, autoParam).base;
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    const baseY = valueToY(autoParam, baseValue, h, track);
    ctx.moveTo(0, baseY);
    ctx.lineTo(w, baseY);
    ctx.stroke();
    ctx.setLineDash([]);

    const points = localPoints || track.automation?.[autoParam]?.points || [];
    if (points.length) {
      ctx.beginPath();
      const first = points[0];
      ctx.moveTo(0, valueToY(autoParam, first.value, h, track));
      for (const p of points) ctx.lineTo((p.tick / range) * w, valueToY(autoParam, p.value, h, track));
      ctx.lineTo(w, valueToY(autoParam, points[points.length - 1].value, h, track));
      ctx.strokeStyle = '#e3a455';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    for (const p of points) {
      const x = (p.tick / range) * w;
      const y = valueToY(autoParam, p.value, h, track);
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

    const paramOptions = [['volume', 'Volume'], ['pan', 'Pan']];
    if (track) {
      for (const insert of track.inserts || []) {
        for (const [name, label] of INSERT_PARAM_DEFS[insert.type] || []) {
          paramOptions.push([`ins:${insert.id}:${name}`, `${insert.name} · ${label}`]);
        }
      }
    }
    if (!paramOptions.some(([value]) => value === autoParam)) autoParam = 'volume';

    const paramSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { autoParam = e.target.value; localPoints = null; render(); } });
    for (const [value, label] of paramOptions) {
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
      const py = valueToY(autoParam, p.value, h, track);
      if (Math.hypot(px - x, py - y) < 11) { hit = p; break; }
    }
    if (!hit) {
      hit = { tick: store.snapTick((x / w) * range), value: yToValue(autoParam, y, h, track) };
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
    dragPoint.value = yToValue(autoParam, y, rect.height, selectedAutomationTrack());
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
      t.automation = t.automation || {};
      if (!t.automation[param]) t.automation[param] = { mode: 'read', points: [] };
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
      const py = valueToY(autoParam, p.value, h, track);
      if (Math.hypot(px - x, py - y) < 11) index = i;
    });
    if (index >= 0) actions.removeAutomationPoint(store, track.id, autoParam, index);
  });

  // ── score tab ─────────────────────────────────────────────────────────
  let scoreWrap = null;
  let scoreCanvas = null;
  let scoreTrackId = null;
  const SHARP_PC = [1, 3, 6, 8, 10];

  function diatonicIndex(pitch) {
    const octave = Math.floor(pitch / 12) - 1;
    const pc = ((pitch % 12) + 12) % 12;
    const degree = { 0: 0, 1: 0, 2: 1, 3: 1, 4: 2, 5: 3, 6: 3, 7: 4, 8: 4, 9: 5, 10: 5, 11: 6 }[pc];
    return (octave + 1) * 7 + degree;
  }

  function pitchFromDiatonic(index) {
    const octave = Math.floor(index / 7) - 1;
    const degree = ((index % 7) + 7) % 7;
    return octave * 12 + 12 + [0, 2, 4, 5, 7, 9, 11][degree];
  }

  function scoreTrack() {
    const tracks = store.project.tracks;
    return tracks.find((t) => t.id === scoreTrackId && t.kind === 'instrument') || selectedInstrumentTrack();
  }

  function scoreGeometry() {
    const w = scoreWrap ? scoreWrap.clientWidth : 0;
    const h = scoreWrap ? scoreWrap.clientHeight : 0;
    const project = store.project;
    const bar = barTicks(project);
    const end = Math.max(projectEndTicks(project), bar * 4);
    const bars = Math.min(64, Math.max(4, Math.ceil(end / bar)));
    const left = 52;
    const spacing = 9;
    const top = Math.round(h * 0.34);
    const bottomLine = top + spacing * 4;
    return { w, h, bar, range: bars * bar, bars, left, spacing, top, bottomLine };
  }

  function drawScore() {
    if (!scoreCanvas || !scoreWrap) return;
    const g = scoreGeometry();
    if (!g.w || !g.h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    scoreCanvas.width = Math.round(g.w * dpr);
    scoreCanvas.height = Math.round(g.h * dpr);
    const ctx = scoreCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, g.w, g.h);
    ctx.fillStyle = '#101216';
    ctx.fillRect(0, 0, g.w, g.h);

    const xFor = (tick) => g.left + ((g.w - g.left - 12) * tick) / g.range;
    ctx.strokeStyle = 'rgba(236,229,216,0.75)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 5; i++) {
      const y = g.top + i * g.spacing + 0.5;
      ctx.beginPath(); ctx.moveTo(g.left, y); ctx.lineTo(g.w - 8, y); ctx.stroke();
    }
    ctx.fillStyle = '#ece5d8';
    ctx.font = `${g.spacing * 6}px "Times New Roman", serif`;
    ctx.fillText('𝄞', 8, g.bottomLine + g.spacing * 2);

    for (let barIndex = 0; barIndex <= g.bars; barIndex++) {
      const x = xFor(barIndex * g.bar);
      ctx.strokeStyle = 'rgba(236,229,216,0.35)';
      ctx.beginPath(); ctx.moveTo(x, g.top); ctx.lineTo(x, g.bottomLine); ctx.stroke();
      if (barIndex < g.bars) {
        ctx.fillStyle = 'rgba(236,229,216,0.4)';
        ctx.font = '10px ui-monospace, monospace';
        ctx.fillText(String(barIndex + 1), x + 4, g.top - 6);
      }
    }

    for (const chord of store.project.chords || []) {
      ctx.fillStyle = '#e3a455';
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.fillText(chord.name, xFor(chord.tick) + 4, g.top - 16);
    }

    const track = scoreTrack();
    if (!track) return;
    for (const note of track.notes || []) {
      const x = xFor(note.tick);
      const y = g.bottomLine - (diatonicIndex(note.pitch) - diatonicIndex(64)) * (g.spacing / 2);
      ctx.fillStyle = note.id === midiSelectedNoteId ? '#f8d08c' : '#ece5d8';
      ctx.beginPath();
      ctx.ellipse(x, y, g.spacing * 0.62, g.spacing * 0.44, -0.35, 0, Math.PI * 2);
      ctx.fill();
      const stemUp = y > g.top + g.spacing * 2;
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x + (stemUp ? g.spacing * 0.58 : -g.spacing * 0.58), y);
      ctx.lineTo(x + (stemUp ? g.spacing * 0.58 : -g.spacing * 0.58), y + (stemUp ? -g.spacing * 3 : g.spacing * 3));
      ctx.stroke();
      if (SHARP_PC.includes(((note.pitch % 12) + 12) % 12)) {
        ctx.font = 'bold 12px system-ui, sans-serif';
        ctx.fillText('#', x - g.spacing * 1.6, y + 4);
      }
    }
  }

  function scorePointToCell(event) {
    const g = scoreGeometry();
    const rect = scoreWrap.getBoundingClientRect();
    const x = clamp(event.clientX - rect.left, g.left, g.w - 12);
    const y = clamp(event.clientY - rect.top, g.top - g.spacing * 2, g.bottomLine + g.spacing * 2);
    const tick = ((x - g.left) / Math.max(1, g.w - g.left - 12)) * g.range;
    const diatonic = Math.round((g.bottomLine - y) / (g.spacing / 2) + diatonicIndex(64));
    return { tick, pitch: pitchFromDiatonic(diatonic) };
  }

  function renderScoreTab() {
    const track = scoreTrack();
    const exportBtn = el('button', {
      class: 'btn sm', title: 'Download a MusicXML file (Dorico, Sibelius, MuseScore, Finale)',
      onclick: () => {
        const xml = toMusicXml(store.project);
        downloadBytes(new TextEncoder().encode(xml), `${(store.project.name || 'score').replace(/[^\w-]+/g, '_')}.musicxml`, 'application/vnd.recordare.musicxml+xml');
        toast('MusicXML exported');
      },
    }, 'Export MusicXML');

    const printBtn = el('button', {
      class: 'btn sm', title: 'Printable page — open it and use Print → Save as PDF',
      onclick: () => {
        const html = buildPrintableScoreHtml(store.project, scoreText(store.project));
        downloadBytes(new TextEncoder().encode(html), `${(store.project.name || 'score').replace(/[^\w-]+/g, '_')}_score.html`, 'text/html');
        toast('Printable score page saved');
      },
    }, 'Print / PDF');

    const fileInput = el('input', {
      type: 'file', accept: '.musicxml,.xml,text/xml', style: { display: 'none' },
      onchange: async () => {
        const file = fileInput.files[0];
        fileInput.value = '';
        if (!file) return;
        try {
          const parts = fromMusicXml(await file.text(), store.bpm);
          if (!parts.length) { toast('No notes found in that MusicXML file'); return; }
          const newTracks = parts.map((part, i) => {
            const trackNew = {
              id: `imp-${Date.now().toString(36)}-${i}`,
              name: `Score · ${part.name}`,
              kind: 'instrument',
              color: '#c98a4b',
              volumeDb: 0, pan: 0, mute: false, solo: false, armed: false,
              clips: [], inserts: [],
              sends: { reverb: 0 },
              automation: { volume: { mode: 'read', points: [] }, pan: { mode: 'read', points: [] } },
              instrument: { type: 'synth', wave: 'tri', attack: 0.015, sustain: 0.65, release: 0.3, detune: 0.004, level: 0.2 },
              notes: part.notes.map((note) => ({ id: `n-${Math.random().toString(36).slice(2, 9)}`, ...note })),
            };
            return trackNew;
          });
          store.do('Import MusicXML', (draft) => { draft.tracks.push(...newTracks); });
          scoreTrackId = newTracks[0].id;
          toast(`${parts.length} part${parts.length > 1 ? 's' : ''} imported`);
        } catch (error) {
          toast(`Could not import: ${error.message}`);
        }
      },
    });
    const importBtn = el('button', { class: 'btn sm', onclick: () => fileInput.click() }, 'Import MusicXML');

    scoreWrap = el('div', { class: 'midi-wrap score-wrap' });
    scoreCanvas = el('canvas');
    scoreWrap.append(scoreCanvas);

    body.replaceChildren(
      el('div', { class: 'insp-row', style: { flexWrap: 'wrap' } },
        el('span', { class: 'mini-label' }, track ? `Score · ${track.name}` : 'Score'),
        exportBtn, importBtn, printBtn, fileInput,
        el('span', { class: 'readout dim', style: { flex: '1', textAlign: 'right' } },
          store.project.chords?.length ? `${store.project.chords.length} chords in the chord track` : ''),
      ),
      scoreWrap,
    );
    drawScore();
    requestAnimationFrame(drawScore);
    hint.textContent = 'Score view — click the staff to add a note, double-click a note to remove it';
  }

  function attachScoreEvents() {
    if (!scoreWrap || scoreWrap.dataset.bound === '1') return;
    scoreWrap.dataset.bound = '1';
    scoreWrap.addEventListener('click', (event) => {
      const track = scoreTrack();
      if (!track) return;
      const cell = scorePointToCell(event);
      const pitch = clamp(cell.pitch, 48, 88);
      const note = actions.createNote({
        tick: store.snapTick(cell.tick),
        pitch,
        lengthTicks: Math.max(120, TICKS_PER_QUARTER / 2),
        velocity: 0.8,
      });
      actions.addNote(store, track.id, note);
      engine.noteOn(track.id, pitch, 0.8);
      setTimeout(() => engine.noteOff(track.id, pitch), 160);
    });
    scoreWrap.addEventListener('dblclick', (event) => {
      const track = scoreTrack();
      if (!track) return;
      const g = scoreGeometry();
      const rect = scoreWrap.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      let best = null, bestDist = 18;
      for (const note of track.notes || []) {
        const nx = g.left + ((g.w - g.left - 12) * note.tick) / g.range;
        const ny = g.bottomLine - (diatonicIndex(note.pitch) - diatonicIndex(64)) * (g.spacing / 2);
        const dist = Math.hypot(nx - x, ny - y);
        if (dist < bestDist) { bestDist = dist; best = note; }
      }
      if (best) actions.removeNote(store, track.id, best.id);
    });
  }

  function render() {
    for (const [id, btn] of tabButtons) btn.classList.toggle('active', id === tab);
    body.classList.toggle('hidden', hostEl.classList.contains('collapsed'));
    if (tab === 'midi' || tab === 'score') hostEl.style.height = '310px';
    else hostEl.style.height = '';

    if (tab === 'clip') {
      body.replaceChildren();
      renderClipTab();
    } else if (tab === 'midi') {
      body.replaceChildren();
      renderMidiTab();
      attachMidiEvents();
    } else if (tab === 'score') {
      body.replaceChildren();
      renderScoreTab();
      attachScoreEvents();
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
    if (tab === 'score') drawScore();
  });
  return {
    refresh: render,
    showTab(nextTab) {
      if (!['clip', 'midi', 'score', 'automation'].includes(nextTab)) return;
      hostEl.classList.remove('collapsed');
      tab = nextTab;
      render();
    },
  };
}
