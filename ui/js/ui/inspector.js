// Inspector: context panel for the selected clip, the selected track and the project.

import { el, makeKnob, fmtDb, fmtPan, toast, promptDialog } from '../controls.js';
import { TICKS_PER_QUARTER, barTicks, projectEndTicks, ticksToSamples } from '../store.js';
import { mediaRegistry } from '../media.js';
import { dbToGain } from '../audio/mixer.js';
import * as actions from '../actions.js';

const AUTOMATION_MODES = [
  ['read', 'Read'],
  ['touch', 'Touch'],
  ['latch', 'Latch'],
  ['write', 'Write'],
  ['off', 'Off'],
];

const TRACK_COLORS = ['#c98a4b', '#6fa8c9', '#8fbf7a', '#c9695f', '#a48ad1', '#d0b45e', '#5fb3a5', '#c47fa8'];

export function createInspector({ store, engine, app }) {
  const root = document.getElementById('inspector');
  const head = el('div', { class: 'panel-head' },
    el('div', { class: 'panel-title' }, 'Inspector'),
    el('button', { class: 'btn sm ghost', title: 'Close inspector', onclick: () => app.togglePanel('inspector') }, '✕'),
  );
  const scroll = el('div', { class: 'insp-scroll' });
  root.append(head, scroll);

  let selectedInsertId = null;

  function section(title, ...children) {
    return el('div', { class: 'insp-section' }, el('div', { class: 'insp-title' }, title), ...children);
  }

  function knobField(label, opts) {
    const knob = makeKnob(opts);
    return {
      root: el('div', { class: 'field', style: { alignItems: 'center', gap: '2px' } }, knob.root, el('div', { class: 'mini-label', style: { textAlign: 'center' } }, label)),
      knob,
    };
  }

  // ── clip section ──────────────────────────────────────────────────────
  function clipSection(project, track, clip) {
    const entry = mediaRegistry.get(clip.source);
    const bpm = project.tempo.bpm;
    const startBeats = clip.startTicks / TICKS_PER_QUARTER;
    const lengthBeats = clip.lengthTicks / TICKS_PER_QUARTER;
    const totalBeats = entry ? entry.seconds * bpm / 60 : 0;

    const gainDb = 20 * Math.log10(clip.gain || 1);
    const gainField = knobField('Clip gain', {
      value: gainDb, min: -24, max: 12, defaultValue: 0, format: (v) => `${fmtDb(v)} dB`,
      onCommit: (v) => actions.updateClip(store, clip.id, { gain: dbToGain(v) }, 'Clip gain'),
    });
    const fadeInField = knobField('Fade in', {
      value: clip.fadeInTicks / TICKS_PER_QUARTER, min: 0, max: 8, defaultValue: 0, format: (v) => `${v.toFixed(2)} beats`,
      onCommit: (v) => actions.updateClip(store, clip.id, {
        fadeInTicks: Math.min(Math.round(v * TICKS_PER_QUARTER), clip.lengthTicks - clip.fadeOutTicks),
      }, 'Fade in'),
    });
    const fadeOutField = knobField('Fade out', {
      value: clip.fadeOutTicks / TICKS_PER_QUARTER, min: 0, max: 8, defaultValue: 0, format: (v) => `${v.toFixed(2)} beats`,
      onCommit: (v) => actions.updateClip(store, clip.id, {
        fadeOutTicks: Math.min(Math.round(v * TICKS_PER_QUARTER), clip.lengthTicks - clip.fadeInTicks),
      }, 'Fade out'),
    });

    const nameInput = el('input', {
      class: 'input', value: clip.name,
      onchange: (e) => actions.updateClip(store, clip.id, { name: e.target.value.trim() || clip.name }, 'Rename clip'),
    });

    const startInput = el('input', {
      class: 'input', type: 'number', step: '0.25', min: '0', value: String(Math.round(startBeats * 1000) / 1000),
      onchange: (e) => actions.updateClip(store, clip.id, { startTicks: Math.max(0, Math.round(Number(e.target.value) * TICKS_PER_QUARTER)) }, 'Move clip'),
    });
    const lengthInput = el('input', {
      class: 'input', type: 'number', step: '0.25', min: '0.125', value: String(Math.round(lengthBeats * 1000) / 1000),
      onchange: (e) => actions.updateClip(store, clip.id, { lengthTicks: Math.max(120, Math.round(Number(e.target.value) * TICKS_PER_QUARTER)) }, 'Clip length'),
    });

    return section('Clip',
      el('div', { class: 'field' }, el('label', {}, 'Name'), nameInput),
      el('div', { class: 'insp-grid', style: { marginTop: '8px' } },
        el('div', { class: 'field' }, el('label', {}, 'Start (beats)'), startInput),
        el('div', { class: 'field' }, el('label', {}, 'Length (beats)'), lengthInput),
      ),
      el('div', { class: 'insp-row', style: { marginTop: '10px', justifyContent: 'space-around' } },
        gainField.root, fadeInField.root, fadeOutField.root,
      ),
      el('div', { class: 'insp-row', style: { marginTop: '10px', flexWrap: 'wrap' } },
        el('button', { class: 'btn sm', title: 'Split selected clip at the playhead (S)', onclick: () => { if (!actions.splitAtPlayhead(store)) toast('Move the playhead inside the clip first'); } }, 'Split'),
        el('button', { class: 'btn sm', onclick: () => actions.duplicateSelectedClips(store) }, 'Duplicate'),
        el('button', { class: 'btn sm warn', onclick: () => actions.deleteSelectedClips(store) }, 'Delete'),
      ),
      el('div', { class: 'readout dim', style: { marginTop: '8px' } },
        `${entry ? entry.name : 'missing source'} · ${entry ? entry.seconds.toFixed(2) : '0'}s source · track ${track.name}`),
    );
  }

  // ── track section ─────────────────────────────────────────────────────
  function trackSection(project, track) {
    const livePoints = { volume: [], pan: [] };

    const volumeField = knobField('Volume', {
      value: track.volumeDb, min: -60, max: 6, defaultValue: 0, format: (v) => `${fmtDb(v)} dB`,
      onInput: (v) => {
        engine.liveTrack(track.id, { volumeDb: v });
        if (store.transport.playing) livePoints.volume.push({ tick: store.positionTicks(), value: v });
      },
      onCommit: (v) => {
        const points = livePoints.volume;
        livePoints.volume = [];
        const lane = track.automation.volume;
        actions.commitParameter(store, track.id, 'volume', v, lane.mode === 'touch' || lane.mode === 'latch' || lane.mode === 'write' ? points : []);
      },
    });
    const panField = knobField('Pan', {
      value: track.pan, min: -1, max: 1, bipolar: true, defaultValue: 0, format: fmtPan,
      onInput: (v) => {
        engine.liveTrack(track.id, { pan: v });
        if (store.transport.playing) livePoints.pan.push({ tick: store.positionTicks(), value: v });
      },
      onCommit: (v) => {
        const points = livePoints.pan;
        livePoints.pan = [];
        const lane = track.automation.pan;
        actions.commitParameter(store, track.id, 'pan', v, lane.mode === 'touch' || lane.mode === 'latch' || lane.mode === 'write' ? points : []);
      },
    });

    const inputGainField = knobField('In Gain', {
      value: track.inputGainDb ?? 0, min: -24, max: 24, bipolar: true, defaultValue: 0,
      format: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`,
      onInput: (v) => engine.liveTrack(track.id, { inputGainDb: v }),
      onCommit: (v) => actions.updateTrack(store, track.id, { inputGainDb: v }, 'Input gain'),
    });
    const hpfField = knobField('HPF', {
      value: track.hpfHz > 0 ? Math.log(track.hpfHz / 20) / Math.log(20) : 0, min: 0, max: 1, defaultValue: 0,
      format: (v) => (v <= 0.001 ? 'Off' : `${Math.round(20 * Math.pow(20, v))} Hz`),
      onInput: (v) => engine.liveTrack(track.id, { hpfHz: v <= 0.001 ? 0 : 20 * Math.pow(20, v) }),
      onCommit: (v) => actions.updateTrack(store, track.id, { hpfHz: v <= 0.001 ? 0 : Math.round(20 * Math.pow(20, v)) }, 'Track HPF'),
    });
    const phaseField = el('button', {
      class: `btn sm${track.phaseInvert ? ' active' : ''}`, title: 'Invert polarity (Ø)',
      onclick: () => actions.updateTrack(store, track.id, { phaseInvert: !track.phaseInvert }, 'Phase invert'),
    }, 'Ø Phase');

    const nameInput = el('input', {
      class: 'input', value: track.name,
      onchange: (e) => actions.updateTrack(store, track.id, { name: e.target.value.trim() || track.name }, 'Rename track'),
    });

    const insertRows = track.inserts.map((insert) => {
      const row = el('div', { class: 'insert-slot', style: { height: '24px', fontSize: '10.5px', cursor: 'pointer' } },
        el('span', { class: 'dot' }),
        el('span', { style: { flex: '1', overflow: 'hidden', textOverflow: 'ellipsis' } }, insert.name),
        (insert.format === 'VST3' || insert.format === 'AU')
          ? el('button', {
              class: 'btn sm ghost', style: { height: '18px', padding: '0 4px' }, title: 'Open plugin editor',
              onclick: (e) => { e.stopPropagation(); app.openPluginEditor(insert.id); },
            }, 'ed')
          : null,
        el('button', {
          class: 'btn sm ghost', style: { height: '18px', padding: '0 4px' },
          title: 'Bypass',
          onclick: (e) => { e.stopPropagation(); actions.toggleInsertBypass(store, track.id, insert.id); },
        }, insert.bypassed ? 'off' : 'on'),
        el('button', {
          class: 'btn sm ghost', style: { height: '18px', padding: '0 4px' }, title: 'Remove',
          onclick: (e) => { e.stopPropagation(); actions.removeInsert(store, track.id, insert.id); },
        }, '✕'),
      );
      row.classList.toggle('bypassed', insert.bypassed);
      row.addEventListener('click', () => {
        selectedInsertId = selectedInsertId === insert.id ? null : insert.id;
        render();
      });
      return row;
    });

    const selectedInsert = track.inserts.find((i) => i.id === selectedInsertId) || null;
    let insertEditor = null;
    if (selectedInsert && selectedInsert.type === 'eq') {
      const mk = (label, param) => knobField(label, {
        value: selectedInsert.params[param] ?? 0, min: -15, max: 15, bipolar: true, defaultValue: 0, small: true,
        format: (v) => `${fmtDb(v)} dB`,
        onInput: (v) => engine.liveTrack(track.id, { inserts: track.inserts }),
        onCommit: (v) => actions.setInsertParam(store, track.id, selectedInsert.id, param, v, 'Insert EQ'),
      }).root;
      insertEditor = el('div', { class: 'insp-row', style: { justifyContent: 'space-around', marginTop: '6px' } },
        mk('Low 180Hz', 'lowDb'), mk('Mid 1kHz', 'midDb'), mk('High 6.5kHz', 'highDb'));
    } else if (selectedInsert && selectedInsert.type === 'comp') {
      const mk = (label, param, min, max, def, fmt) => knobField(label, {
        value: selectedInsert.params[param] ?? def, min, max, defaultValue: def, small: true, format: fmt,
        onCommit: (v) => actions.setInsertParam(store, track.id, selectedInsert.id, param, v, 'Insert Comp'),
      }).root;
      insertEditor = el('div', { class: 'insp-row', style: { justifyContent: 'space-around', marginTop: '6px' } },
        mk('Threshold', 'thresholdDb', -50, 0, -18, (v) => `${fmtDb(v)} dB`),
        mk('Ratio', 'ratio', 1, 20, 4, (v) => `${v.toFixed(1)}:1`),
        mk('Makeup', 'makeupDb', 0, 24, 0, (v) => `+${v.toFixed(1)} dB`),
      );
    }

    const sendInput = el('input', {
      type: 'range', min: '0', max: '1', step: '0.01', value: String(track.sends?.reverb ?? 0),
      oninput: (e) => engine.liveTrack(track.id, { send: Number(e.target.value) }),
      onchange: (e) => actions.setSend(store, track.id, 'reverb', Number(e.target.value)),
    });

    const autoRows = ['volume', 'pan'].map((param) => {
      const select = el('select', {
        class: 'input',
        onchange: (e) => actions.setAutomationMode(store, track.id, param, e.target.value),
      });
      for (const [value, label] of AUTOMATION_MODES) {
        const option = el('option', { value }, label);
        if ((track.automation?.[param]?.mode || 'read') === value) option.selected = true;
        select.append(option);
      }
      return el('div', { class: 'insp-row between' },
        el('span', { class: 'mini-label' }, param === 'volume' ? 'Volume' : 'Pan'),
        select,
      );
    });

    let instrumentEditor = null;
    if (track.kind === 'instrument') {
      if (track.instrument?.type === 'sampler') {
        const rootField = knobField('Root note', {
          value: track.instrument.rootPitch ?? 60, min: 36, max: 84, defaultValue: 60, small: true,
          format: (v) => String(Math.round(v)),
          onCommit: (v) => actions.updateInstrument(store, track.id, { rootPitch: Math.round(v) }, 'Sampler root'),
        });
        const levelField = knobField('Level', {
          value: (track.instrument.level ?? 0.9) * 100, min: 0, max: 100, defaultValue: 90, small: true,
          format: (v) => `${Math.round(v)}%`,
          onCommit: (v) => actions.updateInstrument(store, track.id, { level: v / 100 }, 'Sampler level'),
        });
        instrumentEditor = el('div', { class: 'insp-row', style: { justifyContent: 'space-around', marginTop: '10px' } }, rootField.root, levelField.root);
      } else {
        const waveSelect = el('select', {
          class: 'input',
          onchange: (e) => actions.updateInstrument(store, track.id, { wave: e.target.value }, 'Synth wave'),
        });
        for (const [value, label] of [['saw', 'Saw'], ['square', 'Square'], ['tri', 'Triangle'], ['sine', 'Sine']]) {
          const option = el('option', { value }, label);
          if ((track.instrument?.wave || 'saw') === value) option.selected = true;
          waveSelect.append(option);
        }
        const mk = (label, key, min, max, def, fmt) => knobField(label, {
          value: track.instrument?.[key] ?? def, min, max, defaultValue: def, small: true, format: fmt,
          onCommit: (v) => actions.updateInstrument(store, track.id, { [key]: v }, `Synth ${label}`),
        }).root;
        instrumentEditor = el('div', {},
          el('div', { class: 'insp-row', style: { marginTop: '10px' } }, el('span', { class: 'mini-label' }, 'Wave'), waveSelect),
          el('div', { class: 'insp-row', style: { justifyContent: 'space-around', marginTop: '8px', flexWrap: 'wrap' } },
            mk('Attack', 'attack', 0.001, 0.5, 0.01, (v) => `${(v * 1000).toFixed(0)}ms`),
            mk('Release', 'release', 0.01, 2, 0.25, (v) => `${(v * 1000).toFixed(0)}ms`),
            mk('Sustain', 'sustain', 0, 1, 0.7, (v) => `${Math.round(v * 100)}%`),
            mk('Level', 'level', 0, 1, 0.22, (v) => `${Math.round(v * 100)}%`),
          ),
          el('div', { class: 'hint-text', style: { marginTop: '6px' } }, `Instrument track · ${(track.notes || []).length} notes — edit them in the MIDI tab below.`),
        );
      }
    }

    return section('Track',
      el('div', { class: 'field' }, el('label', {}, 'Name'), nameInput),
      instrumentEditor,
      el('div', { class: 'insp-row', style: { justifyContent: 'space-around', marginTop: '10px' } }, volumeField.root, panField.root),
      el('div', { class: 'insp-row', style: { justifyContent: 'space-around', alignItems: 'center', marginTop: '6px' } },
        inputGainField.root, hpfField.root, phaseField),
      el('div', { class: 'insp-row', style: { marginTop: '10px' } },
        el('button', { class: `btn sm${track.mute ? ' active warn' : ''}`, onclick: () => actions.updateTrack(store, track.id, { mute: !track.mute }) }, 'Mute'),
        el('button', { class: `btn sm${track.solo ? ' active' : ''}`, onclick: () => actions.updateTrack(store, track.id, { solo: !track.solo }) }, 'Solo'),
        el('button', { class: `btn sm${track.armed ? ' active warn' : ''}`, onclick: () => actions.updateTrack(store, track.id, { armed: !track.armed }) }, 'Arm'),
        el('span', { style: { flex: '1' } }),
        el('button', { class: 'btn sm', title: 'Move track up', onclick: () => actions.moveTrack(store, track.id, -1) }, '↑'),
        el('button', { class: 'btn sm', title: 'Move track down', onclick: () => actions.moveTrack(store, track.id, 1) }, '↓'),
        el('button', { class: 'btn sm warn', title: 'Delete this track', onclick: () => actions.deleteTrack(store, track.id) }, 'Delete'),
      ),
      el('div', { class: 'insp-row', style: { marginTop: '8px', flexWrap: 'wrap' } },
        el('span', { class: 'mini-label' }, 'Takes'),
        el('button', { class: `btn sm${track.showLanes ? ' active' : ''}`, title: 'Show take lanes for comping', onclick: () => actions.toggleLanes(store, track.id) }, 'Lanes'),
        el('button', { class: 'btn sm', title: 'Add equal-power crossfades between overlapping clips', onclick: () => actions.crossfadeOverlaps(store, track.id) }, 'Crossfade'),
        el('button', { class: 'btn sm', title: 'Keep the top lane where clips overlap', onclick: () => actions.flattenLanes(store, track.id) }, 'Flatten'),
      ),
      el('div', { class: 'mini-label', style: { marginTop: '12px' } }, 'Colour'),
      el('div', { class: 'insp-row', style: { marginTop: '6px', flexWrap: 'wrap', gap: '6px' } },
        TRACK_COLORS.map((color) => el('button', {
          title: color,
          style: {
            width: '18px', height: '18px', borderRadius: '50%', border: track.color === color ? '2px solid var(--amber-hi)' : '1px solid #2b2f36',
            background: color, padding: 0,
          },
          onclick: () => actions.updateTrack(store, track.id, { color }, 'Track colour'),
        })),
      ),
      el('div', { class: 'mini-label', style: { marginTop: '12px' } }, 'Inserts'),
      el('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '6px' } },
        ...insertRows,
        insertRows.length === 0 ? el('div', { class: 'hint-text' }, 'No inserts. Pick a plugin from the menu below (Analog or Digital).') : null,
        el('div', { class: 'insp-row', style: { marginTop: '4px' } },
          (() => {
            const select = el('select', {
              class: 'input add-plugin-select',
              title: 'Add a Tune plugin insert',
              onchange: (e) => {
                const type = e.target.value;
                if (type) actions.addInsert(store, track.id, type);
                e.target.value = '';
              },
            });
            select.append(el('option', { value: '' }, '＋ Add plugin…'));
            for (const section of [
              ['Analog emulations', [
                ['compo', 'Tune Opto Comp — analog opto compressor'],
                ['compf', 'Tune FET Comp — analog FET compressor'],
                ['eqa', 'Tune Tube EQ — vintage tube EQ'],
                ['tapedelay', 'Tune Tape Delay — tape delay with wow/flutter'],
                ['bbdchorus', 'Tune Analog Chorus — BBD ensemble'],
                ['overdrive', 'Tune Tube Drive — analog overdrive'],
                ['plate', 'Tune Plate — plate reverb'],
                ['spring', 'Tune Spring — spring reverb'],
              ]],
              ['Digital', [
                ['eq', 'Tune EQ — channel EQ'],
                ['lineareq', 'Tune Linear EQ — linear phase EQ'],
                ['comp', 'Tune Comp — digital compressor'],
                ['multiband', 'Tune Multipressor — multiband compressor'],
                ['deesser', 'Tune De-Esser'],
                ['dyneq', 'Tune Dynamic EQ'],
                ['gate', 'Tune Gate — noise gate'],
                ['expander', 'Tune Expander'],
                ['transient', 'Tune Transient'],
                ['tilt', 'Tune Tilt EQ'],
                ['delay', 'Tune Delay'],
                ['stereodelay', 'Tune Stereo Delay'],
                ['chorus', 'Tune Chorus'],
                ['flanger', 'Tune Flanger'],
                ['phaser', 'Tune Phaser'],
                ['distortion', 'Tune Distortion'],
                ['bitcrusher', 'Tune Bit Crusher'],
                ['pitchshifter', 'Tune Pitch Shift'],
                ['chroma', 'Tune Digital Reverb — algorithmic reverb'],
              ]],
            ]) {
              const group = el('optgroup', { label: section[0] });
              for (const [type, label] of section[1]) group.append(el('option', { value: type }, label));
              select.append(group);
            }
            return select;
          })(),
        ),
        insertEditor,
      ),
      el('div', { class: 'mini-label', style: { marginTop: '12px' } }, 'Reverb send'),
      el('div', { class: 'insp-row', style: { marginTop: '4px' } },
        sendInput, el('span', { class: 'readout dim' }, `${Math.round((track.sends?.reverb ?? 0) * 100)}%`),
        el('label', { style: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: '10.5px', color: 'var(--text-dim)' } },
          el('input', {
            type: 'checkbox',
            onchange: (e) => actions.updateTrack(store, track.id, { sends: { ...track.sends, preFader: e.target.checked } }, 'Send pre/post'),
          }), 'Pre'),
      ),
      ...routingRows(track),
      el('div', { class: 'mini-label', style: { marginTop: '12px' } }, 'Automation'),
      ...autoRows,
    );
  }

  /** Bus output, VCA, sidechain and track delay controls for a track. */
  function routingRows(track) {
    const project = store.project;
    const buses = project.tracks.filter((t) => (t.kind === 'bus' || t.kind === 'fx' || t.kind === 'group') && t.id !== track.id);
    const vcas = project.tracks.filter((t) => t.kind === 'vca' && t.id !== track.id);
    const others = project.tracks.filter((t) => t.id !== track.id && t.kind !== 'vca' && t.kind !== 'bus' && t.kind !== 'fx' && t.kind !== 'group');

    const outputSelect = el('select', {
      class: 'input', style: { width: 'auto' },
      onchange: (e) => actions.updateTrack(store, track.id, { outputBus: e.target.value || null }, 'Track output'),
    });
    outputSelect.append(el('option', { value: '' }, 'Master'));
    for (const bus of buses) {
      const option = el('option', { value: bus.id }, `${bus.kind === 'fx' ? 'FX' : bus.kind === 'group' ? 'Folder' : 'Bus'} · ${bus.name}`);
      if (bus.id === track.outputBus) option.selected = true;
      outputSelect.append(option);
    }

    const vcaSelect = el('select', {
      class: 'input', style: { width: 'auto' },
      onchange: (e) => actions.updateTrack(store, track.id, { vcaId: e.target.value || null }, 'Track VCA'),
    });
    vcaSelect.append(el('option', { value: '' }, 'None'));
    for (const vca of vcas) {
      const option = el('option', { value: vca.id }, vca.name);
      if (vca.id === track.vcaId) option.selected = true;
      vcaSelect.append(option);
    }

    const sidechainSelect = el('select', {
      class: 'input', style: { width: 'auto' },
      onchange: (e) => actions.updateTrack(store, track.id, { sidechainId: e.target.value || null }, 'Sidechain source'),
    });
    sidechainSelect.append(el('option', { value: '' }, 'Self'));
    for (const other of others) {
      const option = el('option', { value: other.id }, other.name);
      if (other.id === track.sidechainId) option.selected = true;
      sidechainSelect.append(option);
    }

    const delayInput = el('input', {
      class: 'input', type: 'number', min: '0', max: '500', step: '5', value: String(track.delayMs || 0),
      style: { width: '64px' },
      onchange: (e) => actions.updateTrack(store, track.id, { delayMs: Math.max(0, Math.min(500, Number(e.target.value) || 0)) }, 'Track delay'),
    });

    if (track.kind === 'vca') {
      return [el('div', { class: 'hint-text', style: { marginTop: '10px' } },
        'VCA track: its fader scales every track assigned to it; it carries no audio of its own.')];
    }
    return [
      el('div', { class: 'mini-label', style: { marginTop: '12px' } }, 'Routing'),
      el('div', { class: 'insp-row', style: { marginTop: '4px', flexWrap: 'wrap', gap: '6px' } },
        el('span', { class: 'mini-label' }, 'Out'), outputSelect,
        el('span', { class: 'mini-label' }, 'VCA'), vcaSelect,
      ),
      el('div', { class: 'insp-row', style: { marginTop: '6px', flexWrap: 'wrap', gap: '6px' } },
        el('span', { class: 'mini-label' }, 'Sidechain'), sidechainSelect,
        el('span', { class: 'mini-label' }, 'Delay ms'), delayInput,
      ),
    ];
  }

  // ── project section ───────────────────────────────────────────────────
  function projectSection(project) {
    const masterKnob = knobField('Master', {
      value: project.master.volumeDb, min: -40, max: 6, defaultValue: 0, format: (v) => `${fmtDb(v)} dB`, small: true,
      onInput: (v) => engine.liveMaster(v),
      onCommit: (v) => actions.updateProject(store, { master: { ...project.master, volumeDb: v } }, 'Master volume'),
    });
    const returnKnob = knobField('Reverb return', {
      value: project.master.reverbReturnDb, min: -40, max: 6, defaultValue: -8, format: (v) => `${fmtDb(v)} dB`, small: true,
      onCommit: (v) => actions.updateProject(store, { master: { ...project.master, reverbReturnDb: v } }, 'Reverb return'),
    });

    const bar = barTicks(project);
    const loopCheck = el('input', {
      type: 'checkbox',
      onchange: () => actions.setLoop(store, { enabled: loopCheck.checked }),
    });
    loopCheck.checked = !!project.loop.enabled;
    const loopStart = el('input', {
      class: 'input', type: 'number', min: '1', step: '1', value: String(Math.round(project.loop.startTicks / bar) + 1),
      onchange: (e) => actions.setLoop(store, { startTicks: Math.max(0, (Number(e.target.value) - 1)) * bar }),
    });
    const loopEnd = el('input', {
      class: 'input', type: 'number', min: '1', step: '1', value: String(Math.max(1, Math.round(project.loop.endTicks / bar))),
      onchange: (e) => actions.setLoop(store, { endTicks: Math.max(1, Number(e.target.value)) * bar, enabled: true }),
    });

    const duration = ticksToSamples(projectEndTicks(project), project.tempo.bpm, project.sampleRate);

    return section('Project',
      el('div', { class: 'insp-row', style: { justifyContent: 'space-around' } }, masterKnob.root, returnKnob.root),
      el('div', { class: 'insp-row', style: { marginTop: '8px' } },
        el('button', {
          class: `btn sm${project.master?.limiter ? ' active' : ''}`,
          title: 'Master limiter: keeps peaks below -0.3 dBFS in exports',
          onclick: () => actions.updateProject(store, { master: { ...project.master, limiter: !project.master?.limiter } }, 'Master limiter'),
        }, 'Limiter −0.3 dB'),
      ),
      el('div', { class: 'insp-row', style: { marginTop: '12px' } },
        el('label', { style: { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: 'var(--text-dim)' } }, loopCheck, 'Loop'),
        el('span', { style: { flex: '1' } }),
        el('input', { class: 'input', style: { width: '56px' }, value: String(store.snap).toUpperCase(), readonly: true, title: 'Snap setting (status bar)' }),
      ),
      el('div', { class: 'insp-grid', style: { marginTop: '8px' } },
        el('div', { class: 'field' }, el('label', {}, 'Loop start (bar)'), loopStart),
        el('div', { class: 'field' }, el('label', {}, 'Loop end (bar)'), loopEnd),
      ),
      el('div', { class: 'insp-row', style: { marginTop: '8px', flexWrap: 'wrap', gap: '6px' } },
        el('span', { class: 'mini-label' }, 'Add'),
        el('button', { class: 'btn sm', title: 'Add a folder track that buses the selected tracks', onclick: () => actions.addTrack(store, null, 'group') }, '+ Folder'),
        el('button', { class: 'btn sm', title: 'Add a bus track (routing bus)', onclick: () => actions.addTrack(store, null, 'bus') }, '+ Bus'),
        el('button', { class: 'btn sm', title: 'Add an FX track (parallel processing)', onclick: () => actions.addTrack(store, null, 'fx') }, '+ FX'),
        el('button', { class: 'btn sm', title: 'Add a VCA track (group fader)', onclick: () => actions.addTrack(store, null, 'vca') }, '+ VCA'),
        el('button', { class: 'btn sm', title: 'Surround / Atmos render and ADM-BWF export', onclick: () => store.emit('open-surround') }, 'Surround…'),
        el('button', { class: 'btn sm', title: 'Controllers (MCU / OSC / EuCon) and Dante / AES67 network audio', onclick: () => store.emit('open-controllers') }, 'Devices…'),
        el('button', { class: 'btn sm', title: 'Review link, session library, collaboration', onclick: () => store.emit('open-cloud') }, 'Cloud…'),
      ),
      el('div', { class: 'readout dim', style: { marginTop: '10px' } },
        `${project.sampleRate / 1000} kHz · ${project.tracks.length} tracks · ${(duration / project.sampleRate).toFixed(1)}s`),
    );
  }

  function render() {
    scroll.replaceChildren();
    const project = store.project;
    const track = store.findTrack(store.selection.trackId);
    const firstClip = store.selection.clipIds.length ? store.findClip(store.selection.clipIds[0]) : null;

    if (firstClip) scroll.append(clipSection(project, firstClip.track, firstClip.clip));
    if (track) scroll.append(trackSection(project, track));
    else scroll.append(el('div', { class: 'empty-note' }, 'Select a track to edit its mixer channel.'));
    scroll.append(projectSection(project));
  }

  store.on('project', render);
  store.on('selection', render);
  render();
  return { refresh: render };
}
