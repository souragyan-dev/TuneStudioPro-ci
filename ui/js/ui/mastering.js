// Mastering Suite workspace: master chain, live loudness meters, offline mix
// analysis (LUFS / LRA / true peak / spectrum), reference-track comparison with
// loudness matching, metadata editor and WAV / AIFF / batch export with dither.

import { el, toast, Meter, fmtDb } from '../controls.js';
import * as actions from '../actions.js';
import { renderMix } from '../audio/export.js';
import { downloadBytes, createZip } from '../audio/wav.js';
import {
  analyzeChannels, encodeAiff, encodeWavWithInfo, ditherChannels, matchingGain,
} from '../audio/mastering.js';
import { drawSpectrum, drawCorrelation, drawLoudnessHistory, bandsFromAnalyser } from './visuals.js';

const FORMATS = [
  ['wav16', 'WAV 16-bit PCM'],
  ['wav24', 'WAV 24-bit PCM'],
  ['wav32', 'WAV 32-bit float'],
  ['aiff24', 'AIFF 24-bit'],
];

function safeName(text) {
  return String(text || 'mix').replace(/[^\w\u0600-\u06FF-]+/g, '_');
}

async function decodeFile(file) {
  const bytes = await file.arrayBuffer();
  const ctx = new OfflineAudioContext(2, 1, 44100);
  const decoded = await ctx.decodeAudioData(bytes);
  const channels = [];
  for (let c = 0; c < Math.min(2, decoded.numberOfChannels); c++) channels.push(decoded.getChannelData(c).slice());
  return { channels, sampleRate: decoded.sampleRate };
}

export function createMasteringView({ store, engine, app }) {
  const root = document.getElementById('mastering');
  let analysis = null;
  let reference = null;
  const peakMeter = new Meter(18, 96);

  const masterPatch = (patch, label = 'Master') => {
    store.do(label, (draft) => { draft.master = { ...(draft.master || {}), ...patch }; });
  };
  const metaPatch = (patch, label = 'Metadata') => {
    store.do(label, (draft) => { draft.metadata = { ...(draft.metadata || {}), ...patch }; });
  };

  // ── controls ─────────────────────────────────────────────────────────
  const volValue = el('span', { class: 'readout' }, '0.0 dB');
  const volSlider = el('input', {
    type: 'range', min: '-24', max: '12', step: '0.1', value: '0', style: { flex: '1' },
    oninput: (e) => { volValue.textContent = `${Number(e.target.value).toFixed(1)} dB`; engine.liveMaster(Number(e.target.value)); },
    onchange: (e) => masterPatch({ volumeDb: Number(e.target.value) }, 'Master volume'),
  });
  const limiterBox = el('input', {
    type: 'checkbox',
    onchange: (e) => masterPatch({ limiter: e.target.checked }, 'Master limiter'),
  });
  const ceilingInput = el('input', {
    class: 'input', type: 'number', min: '-6', max: '0', step: '0.1', value: '-0.3', style: { width: '68px' },
    onchange: (e) => masterPatch({ ceilingDb: Math.max(-6, Math.min(0, Number(e.target.value) || -0.3)) }, 'Limiter ceiling'),
  });
  const ditherBox = el('input', {
    type: 'checkbox',
    onchange: (e) => masterPatch({ dither: e.target.checked }, 'Dither'),
  });

  const metaInputs = {};
  const metaField = (key, label, placeholder = '') => {
    const input = el('input', {
      class: 'input', type: 'text', placeholder,
      onchange: (e) => metaPatch({ [key]: e.target.value.trim() }, 'Metadata'),
    });
    metaInputs[key] = input;
    return el('label', { class: 'master-field' }, el('span', { class: 'mini-label' }, label), input);
  };

  const statsRows = {};
  const statRow = (key, label) => {
    const value = el('span', { class: 'readout' }, '—');
    statsRows[key] = value;
    return el('div', { class: 'master-stat' }, el('span', { class: 'mini-label' }, label), value);
  };

  const spectrumCanvas = el('canvas', { dataset: { height: '150' } });
  const correlationCanvas = el('canvas', { dataset: { height: '56' } });
  const historyCanvas = el('canvas', { dataset: { height: '110' } });

  const analyzeBtn = el('button', {
    class: 'btn sm active',
    onclick: async () => {
      analyzeBtn.disabled = true;
      toast('Analyzing the mix…');
      try {
        analysis = await analyzeProject();
        renderAnalysis();
        toast(`Mix: ${fmtLufs(analysis.lufsI)} LUFS · true peak ${analysis.truePeakDb.toFixed(1)} dBTP`);
      } catch (error) {
        toast(`Analysis failed: ${error.message}`);
      }
      analyzeBtn.disabled = false;
    },
  }, 'Analyze mix');

  const refInput = el('input', {
    type: 'file', accept: 'audio/*', style: { display: 'none' },
    onchange: async () => {
      const file = refInput.files[0];
      refInput.value = '';
      if (!file) return;
      try {
        toast('Reading reference track…');
        const decoded = await decodeFile(file);
        const result = analyzeChannels(decoded.channels, decoded.sampleRate);
        reference = { name: file.name, spectrum: result.spectrum, lufsI: result.lufsI, truePeakDb: result.truePeakDb, correlation: result.correlation };
        renderAnalysis();
        toast(`Reference: ${fmtLufs(reference.lufsI)} LUFS · TP ${reference.truePeakDb.toFixed(1)} dB`);
      } catch (error) {
        toast(`Could not read that audio file: ${error.message}`);
      }
    },
  });

  const matchBtn = el('button', {
    class: 'btn sm',
    onclick: () => {
      if (!analysis || !reference) { toast('Analyze the mix and load a reference first'); return; }
      const delta = matchingGain(analysis.lufsI, reference.lufsI);
      const next = Math.max(-24, Math.min(12, (store.project.master?.volumeDb ?? 0) + delta));
      masterPatch({ volumeDb: Math.round(next * 100) / 100 }, 'Match loudness to reference');
      toast(`Master gain ${delta >= 0 ? '+' : ''}${delta.toFixed(1)} dB → ${next.toFixed(1)} dB`);
    },
  }, 'Match loudness to reference');

  async function analyzeProject() {
    const mix = await renderMix(store.project, { report: true });
    return analyzeChannels(mix.channels, mix.sampleRate, { lufsI: mix.lufsI, truePeakDb: mix.truePeakDb });
  }

  async function renderAndEncode(format) {
    const project = store.project;
    const mix = await renderMix(project, { report: false });
    if (!mix.channels[0].length) throw new Error('Nothing to render — the project is empty');
    const meta = project.metadata || {};
    const dither = project.master?.dither !== false;
    if (format === 'wav32') return encodeWavWithInfo(mix.channels, mix.sampleRate, 32, meta);
    if (format === 'wav24') return encodeWavWithInfo(dither ? ditherChannels(mix.channels, 24) : mix.channels, mix.sampleRate, 24, meta);
    if (format === 'wav16') return encodeWavWithInfo(dither ? ditherChannels(mix.channels, 16) : mix.channels, mix.sampleRate, 16, meta);
    if (format === 'aiff24') return encodeAiff(dither ? ditherChannels(mix.channels, 24) : mix.channels, mix.sampleRate, 24);
    throw new Error(`Unknown format ${format}`);
  }

  const formatSelect = el('select', { class: 'input', style: { width: '170px' } });
  for (const [id, label] of FORMATS) formatSelect.append(el('option', { value: id }, label));

  const exportBtn = el('button', {
    class: 'btn sm active',
    onclick: async () => {
      try {
        toast('Rendering master…');
        const format = formatSelect.value;
        const bytes = await renderAndEncode(format);
        downloadBytes(bytes, `${safeName(store.project.name)}_master.${format === 'aiff24' ? 'aiff' : 'wav'}`);
        toast('Master exported');
      } catch (error) {
        toast(`Export failed: ${error.message}`);
      }
    },
  }, 'Export master');

  const batchBtn = el('button', {
    class: 'btn sm',
    title: 'Render WAV 16/24/32-bit float and AIFF 24-bit in one ZIP',
    onclick: async () => {
      try {
        toast('Batch rendering…');
        const files = [];
        for (const [id] of FORMATS) {
          const bytes = await renderAndEncode(id);
          files.push({ name: `${safeName(store.project.name)}_${id}.${id === 'aiff24' ? 'aiff' : 'wav'}`, data: bytes });
        }
        const zip = createZip(files);
        downloadBytes(zip, `${safeName(store.project.name)}_masters.zip`, 'application/zip');
        toast(`${files.length} master files zipped`);
      } catch (error) {
        toast(`Batch export failed: ${error.message}`);
      }
    },
  }, 'Batch export (ZIP)');

  const refInfo = el('div', { class: 'hint-text' }, 'No reference loaded');

  // ── layout ───────────────────────────────────────────────────────────
  root.append(
    el('div', { class: 'ws-header' },
      el('div', { class: 'ws-title' }, 'Mastering Suite'),
      el('span', { class: 'hint-text' }, 'Master chain, loudness analysis, reference matching and delivery encoding'),
      el('div', { class: 'spacer' }),
      analyzeBtn,
    ),
    el('div', { class: 'ws-grid' },
      el('div', { class: 'ws-col ws-side' },
        el('div', { class: 'card' },
          el('div', { class: 'card-title' }, 'Master chain'),
          el('div', { class: 'master-row' }, el('span', { class: 'mini-label' }, 'Master volume'), volSlider, volValue),
          el('label', { class: 'master-row' }, limiterBox, el('span', { style: { flex: '1' } }, 'Brickwall limiter'), el('span', { class: 'mini-label' }, 'Ceiling dB'), ceilingInput),
          el('label', { class: 'master-row' }, ditherBox, el('span', { style: { flex: '1' } }, 'Dither (TPDF) on 16/24-bit export')),
        ),
        el('div', { class: 'card' },
          el('div', { class: 'card-title' }, 'Delivery'),
          el('div', { class: 'master-row' }, formatSelect, exportBtn, batchBtn),
          el('div', { class: 'meta-grid' },
            metaField('title', 'Title'), metaField('artist', 'Artist'), metaField('album', 'Album'),
            metaField('year', 'Year'), metaField('isrc', 'ISRC'), metaField('comment', 'Comment')),
        ),
        el('div', { class: 'card' },
          el('div', { class: 'card-title' }, 'Reference track'),
          el('div', { class: 'master-row' },
            el('button', { class: 'btn sm', onclick: () => refInput.click() }, 'Load reference…'),
            refInput, matchBtn),
          refInfo),
      ),
      el('div', { class: 'ws-col' },
        el('div', { class: 'card meters-card' },
          el('div', { class: 'master-live' },
            peakMeter.canvas,
            el('div', { class: 'master-stats' },
              statRow('lufsM', 'LUFS-M'), statRow('lufsS', 'LUFS-S'), statRow('lufsI', 'LUFS-I'),
              statRow('truePeak', 'True Peak'), statRow('lra', 'Loudness Range'), statRow('corr', 'Correlation'),
              statRow('peak', 'Sample Peak'), statRow('dur', 'Duration')),
          ),
        ),
        el('div', { class: 'card graph-card' },
          el('div', { class: 'card-title' }, 'Spectrum'),
          spectrumCanvas),
        el('div', { class: 'card graph-card' },
          el('div', { class: 'card-title' }, 'Loudness over time (short-term)'),
          historyCanvas),
        el('div', { class: 'card graph-card' },
          el('div', { class: 'card-title' }, 'Stereo correlation'),
          correlationCanvas),
      ),
    ),
  );

  function fmtLufs(value) {
    return Number.isFinite(value) ? value.toFixed(1) : '—';
  }

  function renderAnalysis() {
    if (analysis) {
      statsRows.lufsI.textContent = fmtLufs(analysis.lufsI);
      statsRows.lra.textContent = `${analysis.loudnessRange.toFixed(1)} LU`;
      statsRows.truePeak.textContent = `${analysis.truePeakDb.toFixed(1)} dBTP`;
      statsRows.peak.textContent = `${analysis.samplePeakDb.toFixed(1)} dBFS`;
      statsRows.corr.textContent = analysis.correlation.toFixed(2);
      statsRows.dur.textContent = `${Math.floor(analysis.seconds / 60)}:${String(Math.round(analysis.seconds % 60)).padStart(2, '0')}`;
      drawLoudnessHistory(historyCanvas, analysis.history, analysis.loudnessRange);
    }
    drawSpectrum(spectrumCanvas, analysis ? analysis.spectrum : null, { reference: reference ? reference.spectrum : null });
    drawCorrelation(correlationCanvas, analysis ? analysis.correlation : NaN);
    if (reference) {
      refInfo.textContent = `${reference.name} · ${fmtLufs(reference.lufsI)} LUFS · TP ${reference.truePeakDb.toFixed(1)} dB · corr ${reference.correlation.toFixed(2)}`;
    } else {
      refInfo.textContent = 'No reference loaded';
    }
  }

  function refresh() {
    const master = store.project.master || {};
    volSlider.value = String(master.volumeDb ?? 0);
    volValue.textContent = `${Number(master.volumeDb ?? 0).toFixed(1)} dB`;
    limiterBox.checked = !!master.limiter;
    ceilingInput.value = String(master.ceilingDb ?? -0.3);
    ditherBox.checked = master.dither !== false;
    const metadata = store.project.metadata || {};
    for (const [key, input] of Object.entries(metaInputs)) input.value = metadata[key] || '';
    renderAnalysis();
  }

  function tick(now) {
    const meters = engine.meters;
    peakMeter.draw(meters.masterPeakL || 0, meters.masterPeakR || 0, now);
    statsRows.lufsM.textContent = fmtLufs(meters.lufsM);
    statsRows.lufsS.textContent = fmtLufs(meters.lufsS);
    if (!analysis) statsRows.lufsI.textContent = fmtLufs(meters.lufsI);
    const tp = meters.truePeak > 0 ? 20 * Math.log10(meters.truePeak) : -Infinity;
    statsRows.truePeak.textContent = Number.isFinite(tp) ? `${tp.toFixed(1)} dBTP` : '—';
    if (engine.analyserL && store.transport.playing) {
      const live = bandsFromAnalyser(engine.analyserL, store.project.sampleRate, 64);
      drawSpectrum(spectrumCanvas, live, { reference: reference ? reference.spectrum : null });
    }
  }

  store.on('project', () => { if (!root.hidden) refresh(); });
  store.on('view', () => { if (store.view === 'master') renderAnalysis(); });
  window.addEventListener('resize', () => { if (!root.hidden) renderAnalysis(); });
  refresh();
  return { tick, refresh };
}
