// Mixer view: channel strips with fader, pan, inserts, reverb send, mute/solo,
// peak meters, and a master section with LUFS + true-peak readouts.

import { el, makeKnob, makeFader, Meter, clamp, fmtDb, fmtPan } from '../controls.js';
import * as actions from '../actions.js';
import { TICKS_PER_QUARTER } from '../store.js';
import { createTrackIcon, inferTrackIcon, hexToRgba, shade } from '../icons.js';
import { openTrackStyleMenu } from './trackstyle.js';
import { openTrackContextMenu, pluginInsertItems } from '../contextmenus.js';
import { openPopupMenu } from './popupmenu.js';
import { getPref } from '../prefs.js';

export function createMixerUI({ store, engine, app, ops = null }) {
  const localOps = ops || {
    selectTrack: (trackId) => store.selectTrack(trackId),
    commitParameter: (trackId, param, value, points) => actions.commitParameter(store, trackId, param, value, points),
    setSend: (trackId, sendId, value) => actions.setSend(store, trackId, sendId, value),
    updateTrack: (trackId, patch, label) => actions.updateTrack(store, trackId, patch, label),
    addInsert: (trackId, type) => actions.addInsert(store, trackId, type),
    toggleInsertBypass: (trackId, insertId) => actions.toggleInsertBypass(store, trackId, insertId),
    updateProject: (patch, label) => actions.updateProject(store, patch, label),
    openInsert: (trackId, insert) => {
      store.selectTrack(trackId);
      if (insert.format === 'VST3' || insert.format === 'AU') app?.openPluginEditor?.(insert.id);
      else app?.openInsertEditor?.(trackId, insert.id);
    },
    openStyleMenu: (args) => openTrackStyleMenu({ store, ...args }),
    liveTrack: (trackId, patch) => engine.liveTrack(trackId, patch),
    liveMaster: (value) => engine.liveMaster(value),
    positionTicks: () => store.positionTicks(),
    isPlaying: () => !!store.transport.playing,
  };
  const api = ops || localOps;
  const root = document.getElementById('mixer');
  let strips = [];
  let master = null;
  const hpfFreq = (norm) => 20 * Math.pow(20, norm);         // 20 Hz … 400 Hz
  const hpfNorm = (hz) => (hz > 0 ? Math.log(hz / 20) / Math.log(20) : 0);

  function buildStrip(track, index) {
    const points = [];

    const dbLabel = el('div', { class: 'strip-db' }, `${fmtDb(track.volumeDb)} dB`);

    const panKnob = makeKnob({
      value: track.pan, min: -1, max: 1, bipolar: true, defaultValue: 0, small: true, format: fmtPan,
      onInput: (v) => api.liveTrack(track.id, { pan: v }),
      onCommit: (v) => api.commitParameter(track.id, 'pan', v),
    });

    const fader = makeFader({
      value: track.volumeDb, min: -60, max: 6,
      onInput: (v) => {
        api.liveTrack(track.id, { volumeDb: v });
        dbLabel.textContent = `${fmtDb(v)} dB`;
        const lane = track.automation?.volume;
        if (api.isPlaying() && lane && lane.mode !== 'read' && lane.mode !== 'off') {
          points.push({ tick: api.positionTicks(), value: v });
        }
      },
      onCommit: (v) => {
        const recorded = points.splice(0, points.length);
        const lane = track.automation?.volume;
        const write = lane && (lane.mode === 'touch' || lane.mode === 'latch' || lane.mode === 'write');
        api.commitParameter(track.id, 'volume', v, write ? recorded : []);
      },
    });

    const meter = new Meter(12, 148);
    meter.canvas.style.width = '12px';
    meter.canvas.style.height = '100%';

    const openInsert = (insert) => api.openInsert(track.id, insert);

    const inserts = track.inserts.map((insert) => {
      const slot = el('div', {
        class: `insert-slot${insert.bypassed ? ' bypassed' : ''}`,
        title: `${insert.name}${insert.bypassed ? ' (bypassed)' : ''} — click to open, power button to bypass`,
        onclick: () => openInsert(insert),
      },
      el('span', { class: 'insert-power', title: insert.bypassed ? 'Enable (bypassed)' : 'Bypass' }, insert.bypassed ? '○' : '●'),
      el('span', { class: 'insert-name' }, insert.name));
      slot.querySelector('.insert-power').addEventListener('click', (e) => {
        e.stopPropagation();
        api.selectTrack(track.id);
        api.toggleInsertBypass(track.id, insert.id);
      });
      return slot;
    });

    const addInsert = el('div', {
      class: 'insert-slot empty', title: 'Insert Tune EQ',
      onclick: () => { api.selectTrack(track.id); api.addInsert(track.id, 'eq'); },
    }, '＋ EQ');
    const addComp = el('div', {
      class: 'insert-slot empty', title: 'Insert Tune Comp',
      onclick: () => { api.selectTrack(track.id); api.addInsert(track.id, 'comp'); },
    }, '＋ Comp');
    const addFx = el('div', {
      class: 'insert-slot empty', title: 'Insert any Tune plugin (Analog / Digital)',
      onclick: (event) => {
        event.stopPropagation();
        openPopupMenu({ items: pluginInsertItems(store, track.id, (id, type) => api.addInsert(id, type)), anchor: addFx, minWidth: 230 });
      },
    }, '＋ FX ▾');

    // Studio One style I/O selectors on the channel strip
    const io = store.project.io || { inputs: [], outputs: [] };
    const buses = store.project.tracks.filter((t) => t.id !== track.id && (t.kind === 'bus' || t.kind === 'fx' || t.kind === 'group'));
    const inputSelect = el('select', {
      class: 'strip-io-select', title: 'Track input channel',
      onchange: (e) => api.updateTrack(track.id, { input: e.target.value }, 'Track input'),
    });
    for (const input of io.inputs || []) {
      const option = el('option', { value: input.id }, input.name);
      if ((track.input || io.inputs?.[0]?.id) === input.id) option.selected = true;
      inputSelect.append(option);
    }
    const outputSelect = el('select', {
      class: 'strip-io-select', title: 'Track output bus',
      onchange: (e) => api.updateTrack(track.id, { outputBus: e.target.value || null }, 'Track output'),
    });
    outputSelect.append(el('option', { value: '' }, 'Master'));
    for (const bus of buses) {
      const option = el('option', { value: bus.id }, bus.kind === 'fx' ? `FX·${bus.name}` : bus.kind === 'group' ? `Fld·${bus.name}` : `Bus·${bus.name}`);
      if (track.outputBus === bus.id) option.selected = true;
      outputSelect.append(option);
    }

    const sendKnob = makeKnob({
      value: track.sends?.reverb ?? 0, min: 0, max: 1, defaultValue: 0, small: true,
      format: (v) => `${Math.round(v * 100)}%`, label: 'Reverb send',
      onInput: (v) => api.liveTrack(track.id, { send: v }),
      onCommit: (v) => api.setSend(track.id, 'reverb', v),
    });

    const inGainKnob = makeKnob({
      value: track.inputGainDb ?? 0, min: -24, max: 24, bipolar: true, defaultValue: 0, small: true,
      format: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`, label: 'Input gain',
      onInput: (v) => api.liveTrack(track.id, { inputGainDb: v }),
      onCommit: (v) => api.updateTrack(track.id, { inputGainDb: v }, 'Input gain'),
    });
    const hpfKnob = makeKnob({
      value: hpfNorm(track.hpfHz || 0), min: 0, max: 1, defaultValue: 0, small: true,
      format: (v) => (v <= 0.001 ? 'HPF off' : `HPF ${Math.round(hpfFreq(v))} Hz`), label: 'High-pass',
      onInput: (v) => api.liveTrack(track.id, { hpfHz: v <= 0.001 ? 0 : hpfFreq(v) }),
      onCommit: (v) => api.updateTrack(track.id, { hpfHz: v <= 0.001 ? 0 : Math.round(hpfFreq(v)) }, 'Track HPF'),
    });
    const phaseBtn = el('button', {
      class: `th-btn phase${track.phaseInvert ? ' on' : ''}`, title: 'Invert polarity (Ø)',
      onclick: () => {
        api.liveTrack(track.id, { phaseInvert: !track.phaseInvert });
        api.updateTrack(track.id, { phaseInvert: !track.phaseInvert }, 'Phase invert');
      },
    }, 'Ø');

    const band = el('button', {
      class: 'strip-band', title: 'Track color & icon — click to change',
      style: { background: `linear-gradient(180deg, ${shade(track.color, 0.2)} 0%, ${track.color} 46%, ${shade(track.color, -0.44)} 100%)` },
      onclick: (e) => { e.stopPropagation(); api.openStyleMenu({ trackId: track.id, anchor: band, focus: 'color' }); },
    },
    createTrackIcon(track.icon || inferTrackIcon(track), track.color, 22),
    el('span', { class: 'strip-band-num' }, String(index + 1).padStart(2, '0')),
    el('span', { class: 'strip-band-name', title: track.name }, track.name));

    const strip = el('div', {
      class: `strip console${store.selection.trackId === track.id ? ' selected' : ''}${getPref('colorizeStrips') ? ' colorized' : ''}`,
      dataset: { trackId: track.id },
      style: { '--strip-color': track.color, '--strip-tint': hexToRgba(track.color, 0.26) },
    },
    band,
    el('div', { class: 'strip-io' },
      el('span', { class: 'strip-io-label' }, 'IN'), inputSelect,
      el('span', { class: 'strip-io-label' }, 'OUT'), outputSelect),
    el('div', { class: 'strip-input' },
      el('div', { class: 'input-knob' }, inGainKnob.root, el('span', { class: 'input-label' }, 'GAIN')),
      el('div', { class: 'input-knob' }, hpfKnob.root, el('span', { class: 'input-label' }, 'HPF')),
      phaseBtn),
    el('div', { class: 'strip-console' },
      el('div', { class: 'console-knob' },
        el('div', { class: 'knob-ring' }, panKnob.root),
        el('span', { class: 'console-knob-label' }, 'PAN'),
        el('span', { class: 'console-knob-value' }, fmtPan(track.pan))),
      el('div', { class: 'console-knob' },
        sendKnob.root,
        el('span', { class: 'console-knob-label' }, 'SND'),
        el('span', { class: 'console-knob-value' }, `${Math.round((track.sends?.reverb ?? 0) * 100)}%`)),
    ),
    el('div', { class: 'strip-inserts' }, ...inserts, addInsert, addComp, addFx),
    el('div', { class: 'strip-body' },
      el('div', { class: 'strip-fader' }, fader.root, el('div', { class: 'fader-scale' })),
      el('div', { class: 'meter-bezel' }, meter.canvas)),
    el('div', { class: 'strip-btns' },
      el('button', {
        class: `th-btn mute${track.mute ? ' on' : ''}`, title: 'Mute',
        onclick: () => { api.liveTrack(track.id, { mute: !track.mute }); api.updateTrack(track.id, { mute: !track.mute }, 'Mute'); },
      }, 'M'),
      el('button', {
        class: `th-btn solo${track.solo ? ' on' : ''}`, title: 'Solo',
        onclick: () => { api.liveTrack(track.id, { solo: !track.solo }); api.updateTrack(track.id, { solo: !track.solo }, 'Solo'); },
      }, 'S'),
      el('button', {
        class: `th-btn rec${track.armed ? ' on' : ''}`, title: 'Arm for recording',
        onclick: () => api.updateTrack(track.id, { armed: !track.armed }, 'Arm track'),
      }, '●'),
    ),
    dbLabel);

    strip.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openTrackContextMenu({ store, app, trackId: track.id, x: event.clientX, y: event.clientY });
    });
    return { trackId: track.id, meter, strip };
  }

  function buildMaster(project) {
    const meter = new Meter(16, 120);
    meter.canvas.style.width = '22px';
    meter.canvas.style.height = '100%';
    const lufsM = el('div', { class: 'val' }, '—');
    const lufsS = el('div', { class: 'val' }, '—');
    const lufsI = el('div', { class: 'val' }, '—');
    const truePeak = el('div', { class: 'val' }, '—');
    const cpu = el('div', { class: 'val' }, '0%');

    const dbLabel = el('div', { class: 'strip-db' }, `${fmtDb(project.master.volumeDb)} dB`);
    const fader = makeFader({
      value: project.master.volumeDb, min: -40, max: 6,
      onInput: (v) => { api.liveMaster(v); dbLabel.textContent = `${fmtDb(v)} dB`; },
      onCommit: (v) => api.updateProject({ master: { ...store.project.master, volumeDb: v } }, 'Master volume'),
    });
    const returnKnob = makeKnob({
      value: project.master.reverbReturnDb, min: -40, max: 6, defaultValue: -8, small: true,
      format: (v) => `${fmtDb(v)} dB`,
      onCommit: (v) => api.updateProject({ master: { ...store.project.master, reverbReturnDb: v } }, 'Reverb return'),
    });

    // dBFS scale labels beside the master meter (−60 … +6 dB, same mapping as Meter)
    const dbScale = el('div', { class: 'mm-db-scale' });
    for (const db of [3, 0, -3, -6, -12, -18, -24, -36, -48]) {
      const bottom = ((db + 60) / 66) * 100;
      dbScale.append(el('span', { style: { bottom: `${bottom}%` } }, db > 0 ? `+${db}` : String(db)));
    }

    const node = el('div', { class: 'mixer-master console-master' },
      el('div', { class: 'mm-head' }, el('span', { class: 'mm-badge' }, 'MASTER'), 'Bus Out'),
      el('div', { class: 'mm-body' },
        el('div', { class: 'mm-meter-col' }, meter.canvas),
        dbScale,
        el('div', { class: 'mm-side' },
          el('div', { class: 'lufs-readout' },
            el('div', {}, el('div', { class: 'cap' }, 'LUFS-M'), lufsM),
            el('div', {}, el('div', { class: 'cap' }, 'LUFS-S'), lufsS),
          ),
          el('div', { class: 'lufs-readout' },
            el('div', {}, el('div', { class: 'cap' }, 'LUFS-I'), lufsI),
            el('div', {}, el('div', { class: 'cap' }, 'True Peak'), truePeak),
          ),
          el('div', { class: 'lufs-readout' },
            el('div', {}, el('div', { class: 'cap' }, 'Engine load'), cpu),
            el('div', {}, el('div', { class: 'cap' }, 'Reverb return'), returnKnob.root),
          ),
          el('div', { class: 'strip-body mm-fader' },
            el('div', { class: 'strip-fader' }, fader.root, el('div', { class: 'fader-scale' }))),
          dbLabel,
        )),
    );
    return { node, meter, lufsM, lufsS, lufsI, truePeak, cpu };
  }

  function render() {
    const scrollLeft = root.scrollLeft;
    root.replaceChildren();
    strips = [];
    const project = store.project;
    const mixer = el('div', { class: 'mixer' });
    project.tracks.forEach((track, index) => {
      const built = buildStrip(track, index);
      strips.push(built);
      mixer.append(built.strip);
    });
    const addTrackBtn = el('button', {
      class: 'btn sm mixer-addtrack', title: 'Add a track (audio, instrument, bus, FX, folder, VCA)',
      onclick: (event) => {
        event.stopPropagation();
        openPopupMenu({
          anchor: addTrackBtn, minWidth: 220,
          items: [
            ['Add Audio Track', () => actions.addTrack(store)],
            ['Add Instrument Track', () => actions.addInstrumentTrack(store)],
            ['Add Folder Bus', () => actions.addTrack(store, null, 'group')],
            ['Add Bus', () => actions.addTrack(store, null, 'bus')],
            ['Add FX Track', () => actions.addTrack(store, null, 'fx')],
            ['Add VCA Group', () => actions.addTrack(store, null, 'vca')],
          ],
        });
      },
    }, '＋ Track');
    mixer.append(addTrackBtn);
    master = buildMaster(project);
    mixer.append(master.node);
    root.append(mixer);
    root.scrollLeft = scrollLeft;
  }

  function tick(now) {
    const meters = engine.meters;
    const peaks = meters.trackPeaks || [];
    strips.forEach((s, i) => {
      const peak = peaks[i] || 0;
      s.meter.draw(peak, peak, now);
    });
    if (master) {
      master.meter.draw(meters.masterPeakL || 0, meters.masterPeakR || 0, now);
      const fmt = (v) => (Number.isFinite(v) ? v.toFixed(1) : '−∞');
      master.lufsM.textContent = fmt(meters.lufsM);
      master.lufsS.textContent = fmt(meters.lufsS);
      master.lufsI.textContent = fmt(meters.lufsI);
      const tp = meters.truePeak > 0 ? 20 * Math.log10(meters.truePeak) : -Infinity;
      master.truePeak.textContent = Number.isFinite(tp) ? `${tp.toFixed(1)}` : '—';
      master.truePeak.classList.toggle('over', tp > -0.1);
      master.cpu.textContent = `${Math.round(meters.cpu || 0)}%`;
    }
  }

  store.on('project', render);
  store.on('pref', render);
  store.on('selection', () => {
    for (const s of strips) s.strip.classList.toggle('selected', s.trackId === store.selection.trackId);
  });
  render();
  return { tick, refresh: render };
}
