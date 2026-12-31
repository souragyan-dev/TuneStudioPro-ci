// Audio Analysis workspace: live and offline spectrum, spectrogram, stereo
// vectorscope, phase correlation, loudness history and dynamic range — all
// drawn from the engine's real audio data.

import { el, toast } from '../controls.js';
import { renderMix } from '../audio/export.js';
import { analyzeChannels, stereoCorrelation } from '../audio/mastering.js';
import {
  drawSpectrum, drawSpectrogram, drawVectorscope, drawCorrelation, drawLoudnessHistory,
  bandsFromAnalyser, liveScopePoints,
} from './visuals.js';

export function createAnalysisView({ store, engine, app }) {
  const root = document.getElementById('analysis');
  let result = null;
  let liveSpectrum = null;

  const spectrumCanvas = el('canvas', { dataset: { height: '190' } });
  const spectrogramCanvas = el('canvas', { dataset: { height: '130' } });
  const scopeCanvas = el('canvas', { dataset: { height: '150' } });
  const correlationCanvas = el('canvas', { dataset: { height: '56' } });
  const historyCanvas = el('canvas', { dataset: { height: '120' } });

  const values = {};
  const metric = (key, label, unit = '') => {
    const value = el('span', { class: 'readout' }, '—');
    values[key] = { node: value, unit };
    return el('div', { class: 'master-stat' }, el('span', { class: 'mini-label' }, label), value);
  };

  const analyzeBtn = el('button', {
    class: 'btn sm active',
    onclick: async () => {
      analyzeBtn.disabled = true;
      toast('Analyzing the mix…');
      try {
        const mix = await renderMix(store.project, { report: true });
        result = analyzeChannels(mix.channels, mix.sampleRate, { lufsI: mix.lufsI, truePeakDb: mix.truePeakDb });
        renderStatic();
        toast('Analysis ready');
      } catch (error) {
        toast(`Analysis failed: ${error.message}`);
      }
      analyzeBtn.disabled = false;
    },
  }, 'Analyze mix');

  root.append(
    el('div', { class: 'ws-header' },
      el('div', { class: 'ws-title' }, 'Audio Analysis'),
      el('span', { class: 'hint-text' }, 'Live metering while playing · full-mix analysis from the render engine'),
      el('div', { class: 'spacer' }),
      analyzeBtn,
    ),
    el('div', { class: 'ws-grid' },
      el('div', { class: 'ws-col ws-side' },
        el('div', { class: 'card' },
          el('div', { class: 'card-title' }, 'Measurements'),
          metric('lufsI', 'Integrated LUFS'), metric('lra', 'Loudness range', 'LU'),
          metric('truePeak', 'True peak', 'dBTP'), metric('peak', 'Sample peak', 'dBFS'),
          metric('corr', 'Stereo correlation'), metric('clipped', 'Clipped samples'),
          metric('duration', 'Duration', 's'), metric('sr', 'Sample rate', 'Hz'),
        ),
        el('div', { class: 'card' },
          el('div', { class: 'card-title' }, 'Phase correlation'),
          correlationCanvas),
      ),
      el('div', { class: 'ws-col' },
        el('div', { class: 'card graph-card' },
          el('div', { class: 'card-title' }, 'Spectrum analyzer'),
          spectrumCanvas),
        el('div', { class: 'card graph-card' },
          el('div', { class: 'card-title' }, 'Spectrogram'),
          spectrogramCanvas),
        el('div', { class: 'ws-grid two' },
          el('div', { class: 'card graph-card' },
            el('div', { class: 'card-title' }, 'Stereo vectorscope'),
            scopeCanvas),
          el('div', { class: 'card graph-card' },
            el('div', { class: 'card-title' }, 'Loudness & dynamic range'),
            historyCanvas),
        ),
      ),
    ),
  );

  function renderStatic() {
    if (!result) return;
    const set = (key, text) => { if (values[key]) values[key].node.textContent = text; };
    set('lufsI', Number.isFinite(result.lufsI) ? result.lufsI.toFixed(1) : '—');
    set('lra', result.loudnessRange.toFixed(1));
    set('truePeak', result.truePeakDb.toFixed(1));
    set('peak', result.samplePeakDb.toFixed(1));
    set('corr', result.correlation.toFixed(2));
    set('clipped', String(result.clipped));
    set('duration', result.seconds.toFixed(1));
    set('sr', String(result.sampleRate));
    drawSpectrum(spectrumCanvas, result.spectrum);
    drawSpectrogram(spectrogramCanvas, result.spectrogram, result.columns, result.bands);
    drawVectorscope(scopeCanvas, result.scope);
    drawCorrelation(correlationCanvas, result.correlation);
    drawLoudnessHistory(historyCanvas, result.history, result.loudnessRange);
  }

  function renderEmpty() {
    drawSpectrum(spectrumCanvas, null);
    drawSpectrogram(spectrogramCanvas, null, 0, 64);
    drawVectorscope(scopeCanvas, null);
    drawCorrelation(correlationCanvas, NaN);
    drawLoudnessHistory(historyCanvas, null);
  }

  function tick(now) {
    if (root.hidden) return;
    const playing = store.transport.playing;
    if (playing && engine.analyserL && engine.analyserR) {
      liveSpectrum = bandsFromAnalyser(engine.analyserL, store.project.sampleRate, 64);
      drawSpectrum(spectrumCanvas, liveSpectrum);
      const points = liveScopePoints(engine.analyserL, engine.analyserR, 700);
      drawVectorscope(scopeCanvas, points);
      let lr = 0, ll = 0, rr = 0;
      for (const [l, r] of points) { lr += l * r; ll += l * l; rr += r * r; }
      const denom = Math.sqrt(ll * rr);
      const corr = denom > 1e-12 ? lr / denom : NaN;
      drawCorrelation(correlationCanvas, corr);
    } else if (!playing && result) {
      drawSpectrum(spectrumCanvas, result.spectrum);
      drawVectorscope(scopeCanvas, result.scope);
      drawCorrelation(correlationCanvas, result.correlation);
    }
  }

  function refresh() {
    if (result) renderStatic();
    else renderEmpty();
  }

  store.on('project', () => { if (!root.hidden) refresh(); });
  window.addEventListener('resize', () => { if (!root.hidden) refresh(); });
  refresh();
  return { tick, refresh };
}
