// Audio Analysis workspace, built around three metering-only analyzer plugins
// (unity gain 1:1 — they never process the audio):
//   Tune PAZ   — spectrum + peak + RMS + balance + correlation, PAZ Analyzer style
//   Tune LM-2  — loudness meter in dB, LM-2 style (no limiting, 1:1 metering only)
//   Tune WLM   — stereo broadcast loudness meter with target and history
// Below the rack: full-mix offline analysis (spectrogram, vectorscope, loudness,
// dynamic range) rendered through the same engine as Export.

import { el, toast, Meter } from '../controls.js';
import { renderMix } from '../audio/export.js';
import { analyzeChannels } from '../audio/mastering.js';
import { AnalyzerMeter, WLM_TARGETS, targetStatus } from '../audio/analyzerplugins.js';
import {
  drawSpectrum, drawSpectrogram, drawVectorscope, drawCorrelation, drawLoudnessHistory,
  drawBalance, drawLoudnessLadder, drawLamp, bandsFromAnalyser, liveScopePoints,
} from './visuals.js';

function fmt(value, digits = 1, empty = '—') {
  return Number.isFinite(value) ? value.toFixed(digits) : empty;
}

export function createAnalysisView({ store, engine, app }) {
  const root = document.getElementById('analysis');
  let result = null;
  let liveSpectrum = null;
  let liveCorrelation = NaN;
  let lastUi = 0;
  let targetIndex = 0;

  const paz = new AnalyzerMeter('PAZ');
  const lm2 = new AnalyzerMeter('LM-2');
  const wlm = new AnalyzerMeter('WLM');

  const meters = {
    paz: { peakL: new Meter(14, 92), peakR: new Meter(14, 92) },
  };

  const text = {};
  const readout = (key, label, cls = 'val') => {
    const value = el('div', { class: cls }, '—');
    text[key] = value;
    return el('div', { class: 'ap-readout' }, el('div', { class: 'cap' }, label), value);
  };

  const spectrumCanvas = el('canvas', { dataset: { height: '176' }, style: { height: '176px' } });
  const balanceCanvas = el('canvas', { dataset: { height: '46' }, style: { height: '46px' } });
  const lm2Ladder = el('canvas', { dataset: { height: '96' }, style: { height: '96px' } });
  const wlmLadder = el('canvas', { dataset: { height: '84' }, style: { height: '84px' } });
  const wlmHistory = el('canvas', { dataset: { height: '104' }, style: { height: '104px' } });
  const wlmLamp = el('canvas', { dataset: { height: '22' }, style: { width: '22px', height: '22px', flex: 'none' } });

  const spectrogramCanvas = el('canvas', { dataset: { height: '120' }, style: { height: '120px' } });
  const scopeCanvas = el('canvas', { dataset: { height: '140' }, style: { height: '140px' } });
  const historyCanvas = el('canvas', { dataset: { height: '112' }, style: { height: '112px' } });
  const correlationCanvas = el('canvas', { dataset: { height: '52' }, style: { height: '52px' } });

  const analyzeBtn = el('button', {
    class: 'btn sm active',
    onclick: async () => {
      analyzeBtn.disabled = true;
      toast('Analyzing the mix…');
      try {
        const mix = await renderMix(store.project, { report: true });
        result = analyzeChannels(mix.channels, mix.sampleRate, { lufsI: mix.lufsI, truePeakDb: mix.truePeakDb });
        for (const meter of [paz, lm2, wlm]) meter.updateFromAnalysis(result);
        renderOffline();
        updateReadouts();
        toast(`Mix: ${fmt(result.lufsI)} LUFS · TP ${fmt(result.truePeakDb)} dBTP · LRA ${fmt(result.loudnessRange)} LU`);
      } catch (error) {
        toast(`Analysis failed: ${error.message}`);
      }
      analyzeBtn.disabled = false;
    },
  }, 'Analyze mix');

  const resetPlugins = el('button', {
    class: 'btn sm',
    onclick: () => {
      for (const meter of [paz, lm2, wlm]) { meter.reset(); meter.resetPeaks(); }
      liveSpectrum = null;
      if (result) result = null;
      renderEmpty();
      updateReadouts();
      toast('Analyzer plugins reset');
    },
  }, 'Reset meters');

  // ── plugin faceplates ────────────────────────────────────────────────
  const pazBig = {};
  const lmBig = el('span', {}, '—');
  text.lmBig = lmBig;
  const wlmTargetText = el('span', {}, '—');
  text.wlmTarget = wlmTargetText;
  pazBig.placeholder = el('span', {});

  const pazFace = el('div', { class: 'plugin-face paz' },
    el('div', { class: 'pf-head' },
      el('span', { class: 'pf-brand' }, 'TUNE'),
      el('span', { class: 'pf-name' }, 'PAZ Analyzer'),
      el('span', { class: 'pf-tag' }, 'SPECTRUM · PEAK · RMS · BALANCE'),
    ),
    el('div', { class: 'pf-body' },
      el('div', { class: 'pf-spectrum' }, spectrumCanvas),
      el('div', { class: 'pf-side' },
        el('div', { class: 'pf-meters' },
          el('div', {}, el('span', { class: 'cap' }, 'L'), meters.paz.peakL.canvas),
          el('div', {}, el('span', { class: 'cap' }, 'R'), meters.paz.peakR.canvas),
        ),
        el('div', { class: 'pf-readouts' },
          readout('pazPeakL', 'Peak L'), readout('pazPeakR', 'Peak R'),
          readout('pazRms', 'RMS'), readout('pazBal', 'Balance'),
          readout('pazCorr', 'Correlation'),
        ),
      ),
    ),
    el('div', { class: 'pf-balance' }, balanceCanvas),
  );

  const lm2Face = el('div', { class: 'plugin-face lm2' },
    el('div', { class: 'pf-head' },
      el('span', { class: 'pf-brand' }, 'TUNE'),
      el('span', { class: 'pf-name' }, 'LM-2 Loudness Meter'),
      el('span', { class: 'pf-tag' }, '1:1 UNITY · METERING ONLY · dB'),
    ),
    el('div', { class: 'lm2-main' },
      el('div', { class: 'lm2-big' },
        el('div', { class: 'cap' }, 'Momentary LUFS'),
        el('div', { class: 'big-digits' }, lmBig),
      ),
      el('div', { class: 'ap-readout-grid' },
        readout('lmM', 'Momentary'), readout('lmS', 'Short-term'), readout('lmI', 'Integrated'),
        readout('lmTp', 'True Peak dBTP'), readout('lmMaxTp', 'Max True Peak'),
        readout('lmMaxM', 'Max Momentary'), readout('lmMaxS', 'Max Short-term'), readout('lmLra', 'LRA LU'),
      ),
    ),
    el('div', { class: 'pf-ladder' }, lm2Ladder),
  );

  const targetSelect = el('select', {
    class: 'input', style: { width: '150px', height: '24px', fontSize: '11px' },
    onchange: (e) => { targetIndex = Number(e.target.value); updateReadouts(); },
  });
  WLM_TARGETS.forEach((target, index) => targetSelect.append(el('option', { value: String(index) }, target.label)));

  const wlmFace = el('div', { class: 'plugin-face wlm' },
    el('div', { class: 'pf-head' },
      el('span', { class: 'pf-brand' }, 'TUNE'),
      el('span', { class: 'pf-name' }, 'WLM Stereo'),
      el('span', { class: 'pf-tag' }, 'M · S · I · LRA · TRUE PEAK'),
      el('span', { class: 'pf-spacer' }),
      targetSelect,
    ),
    el('div', { class: 'lm2-main' },
      el('div', { class: 'wlm-target' },
        wlmLamp,
        el('div', {},
          el('div', { class: 'cap' }, 'Target'),
          el('div', { class: 'wlm-target-text' }, wlmTargetText),
        ),
      ),
      el('div', { class: 'ap-readout-grid' },
        readout('wlmM', 'Momentary'), readout('wlmS', 'Short-term'), readout('wlmI', 'Integrated'),
        readout('wlmTp', 'True Peak dBTP'), readout('wlmMaxS', 'Max Short-term'), readout('wlmLra', 'LRA LU'),
      ),
    ),
    el('div', { class: 'pf-ladder' }, wlmLadder),
    el('div', { class: 'pf-ladder' }, wlmHistory),
  );

  // ── offline session analysis ─────────────────────────────────────────
  const offline = {};
  const metric = (key, label) => {
    const value = el('span', { class: 'readout' }, '—');
    offline[key] = value;
    return el('div', { class: 'master-stat' }, el('span', { class: 'mini-label' }, label), value);
  };

  root.append(
    el('div', { class: 'ws-header' },
      el('div', { class: 'ws-title' }, 'Audio Analysis'),
      el('span', { class: 'hint-text' }, 'Analyzer plugins run live while playing · full-mix analysis from the render engine'),
      el('div', { class: 'spacer' }),
      resetPlugins,
      analyzeBtn,
    ),
    el('div', { class: 'plugin-rack' }, pazFace, lm2Face, wlmFace),
    el('div', { class: 'ws-grid' },
      el('div', { class: 'ws-col ws-side' },
        el('div', { class: 'card' },
          el('div', { class: 'card-title' }, 'Session measurements'),
          metric('lufsI', 'Integrated LUFS'), metric('lra', 'Loudness range (LU)'),
          metric('truePeak', 'True peak (dBTP)'), metric('peak', 'Sample peak (dBFS)'),
          metric('corr', 'Stereo correlation'), metric('clipped', 'Clipped samples'),
          metric('duration', 'Duration (s)'), metric('sr', 'Sample rate (Hz)'),
        ),
        el('div', { class: 'card' },
          el('div', { class: 'card-title' }, 'Phase correlation'),
          correlationCanvas),
      ),
      el('div', { class: 'ws-col' },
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

  function renderOffline() {
    if (!result) return;
    const set = (key, value) => { if (offline[key]) offline[key].textContent = value; };
    set('lufsI', fmt(result.lufsI));
    set('lra', fmt(result.loudnessRange));
    set('truePeak', fmt(result.truePeakDb));
    set('peak', fmt(result.samplePeakDb));
    set('corr', result.correlation.toFixed(2));
    set('clipped', String(result.clipped));
    set('duration', result.seconds.toFixed(1));
    set('sr', String(result.sampleRate));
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

  function updateReadouts() {
    const set = (key, value) => { if (text[key]) text[key].textContent = value; };
    set('pazPeakL', `${fmt(paz.peakDbL)} dB`);
    set('pazPeakR', `${fmt(paz.peakDbR)} dB`);
    set('pazRms', `${fmt(paz.rmsDbL)} / ${fmt(paz.rmsDbR)} dB`);
    set('pazBal', `${paz.balanceDb >= 0 ? 'R ' : 'L '}${fmt(Math.abs(paz.balanceDb), 2)} dB`);
    set('pazCorr', Number.isFinite(liveCorrelation) ? liveCorrelation.toFixed(2) : fmt(paz.correlation, 2));

    set('lmBig', fmt(lm2.lufsM));
    set('lmM', `${fmt(lm2.lufsM)} LUFS`);
    set('lmS', `${fmt(lm2.lufsS)} LUFS`);
    set('lmI', `${fmt(lm2.lufsI)} LUFS`);
    set('lmTp', `${fmt(lm2.truePeakDb)} dBTP`);
    set('lmMaxTp', `${fmt(lm2.maxTruePeakDb)} dBTP`);
    set('lmMaxM', `${fmt(lm2.maxMomentary)} LUFS`);
    set('lmMaxS', `${fmt(lm2.maxShortTerm)} LUFS`);
    set('lmLra', fmt(lm2.lra));

    const target = WLM_TARGETS[targetIndex];
    const status = targetStatus(wlm.lufsI, target.target, target.tolerance);
    set('wlmM', `${fmt(wlm.lufsM)} LUFS`);
    set('wlmS', `${fmt(wlm.lufsS)} LUFS`);
    set('wlmI', `${fmt(wlm.lufsI)} LUFS`);
    set('wlmTp', `${fmt(wlm.truePeakDb)} dBTP`);
    set('wlmMaxS', `${fmt(wlm.maxShortTerm)} LUFS`);
    set('wlmLra', fmt(wlm.lra));
    set('wlmTarget', Number.isFinite(status.delta)
      ? `${fmt(wlm.lufsI)} / ${target.target} LUFS (${status.delta >= 0 ? '+' : ''}${status.delta.toFixed(1)} LU)`
      : `${target.target} LUFS ±${target.tolerance}`);
    drawLamp(wlmLamp, status.ok);
  }

  function drawPlugins(now) {
    const live = store.transport.playing && engine.analyserL;
    if (live) {
      liveSpectrum = bandsFromAnalyser(engine.analyserL, store.project.sampleRate, 64);
      drawSpectrum(spectrumCanvas, liveSpectrum);
    } else if (result) {
      drawSpectrum(spectrumCanvas, result.spectrum);
    } else if (!liveSpectrum) {
      drawSpectrum(spectrumCanvas, null);
    }
    const peaks = engine.meters || {};
    meters.paz.peakL.draw(peaks.masterPeakL || 0, peaks.masterPeakL || 0, now);
    meters.paz.peakR.draw(peaks.masterPeakR || 0, peaks.masterPeakR || 0, now);
    drawBalance(balanceCanvas, paz.balanceDb);

    const rows = (meter) => ([
      { label: 'M', value: meter.lufsM, color: '#e3a455' },
      { label: 'S', value: meter.lufsS, color: '#72d79a' },
      { label: 'I', value: meter.lufsI, color: '#6fb3c9' },
      { label: 'TP', value: meter.truePeakDb, color: meter.truePeakDb > -0.1 ? '#e05a4c' : '#f1e6d2' },
    ]);
    drawLoudnessLadder(lm2Ladder, rows(lm2), { min: -42, max: 3 });
    drawLoudnessLadder(wlmLadder, rows(wlm), { min: -42, max: 3 });
    drawLoudnessHistory(wlmHistory, wlm.history.map((point) => ({ t: point.t, lufs: point.s })), wlm.lra);
  }

  function tick(now) {
    if (root.hidden) return;
    const live = store.transport.playing;
    for (const meter of [paz, lm2, wlm]) meter.updateLive(live ? engine.meters : null, now);
    if (live && engine.analyserL && engine.analyserR) {
      const points = liveScopePoints(engine.analyserL, engine.analyserR, 500);
      let lr = 0, ll = 0, rr = 0;
      for (const [l, r] of points) { lr += l * r; ll += l * l; rr += r * r; }
      const denom = Math.sqrt(ll * rr);
      liveCorrelation = denom > 1e-12 ? lr / denom : NaN;
      drawVectorscope(scopeCanvas, points);
    } else if (result) {
      liveCorrelation = NaN;
      drawVectorscope(scopeCanvas, result.scope);
    }
    drawPlugins(now);
    if (now - lastUi > 100) { lastUi = now; updateReadouts(); }
  }

  function refresh() {
    if (result) renderOffline();
    else renderEmpty();
    updateReadouts();
  }

  store.on('project', () => { if (!root.hidden) refresh(); });
  store.on('view', () => {
    if (store.view !== 'analysis') return;
    refresh();
    drawPlugins(performance.now());
  });
  window.addEventListener('resize', () => {
    if (root.hidden) return;
    drawPlugins(performance.now());
    if (result) renderOffline();
  });
  renderEmpty();
  updateReadouts();
  return { tick, refresh };
}
