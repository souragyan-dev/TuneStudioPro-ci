// Professional plugin window for the internal Tune effects: live response /
// transfer / LFO / echo / decay display that follows the knobs, grouped knob
// panel with value readouts, preset bar, per-parameter automation arming,
// resizable window (drag the corner or pick a size in plugin settings) and a
// sidechain source on every plugin.

import { el, toast, openDialog, promptDialog, makeKnob } from '../controls.js';
import * as actions from '../actions.js';
import { INSERT_PARAM_DEFS } from '../audio/insertparams.js';
import { getPresets, savePreset, deletePreset } from '../audio/pluginpresets.js';

const PLUGIN_SIZE_KEY = 'tune.plugin.window.v1';
const SIZE_PRESETS = [
  { id: 'small', label: 'Small', width: 420, height: 360 },
  { id: 'medium', label: 'Medium', width: 560, height: 500 },
  { id: 'large', label: 'Large', width: 720, height: 620 },
  { id: 'xl', label: 'Extra large', width: 900, height: 760 },
];

function loadPluginSizes() {
  try {
    const raw = localStorage.getItem(PLUGIN_SIZE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (error) { return {}; }
}

function getPluginSize(type) {
  const saved = loadPluginSizes()[type];
  return saved && saved.width >= 320 && saved.height >= 280 ? saved : null;
}

function savePluginSize(type, size) {
  try {
    const all = loadPluginSizes();
    all[type] = { width: Math.round(size.width), height: Math.round(size.height) };
    localStorage.setItem(PLUGIN_SIZE_KEY, JSON.stringify(all));
  } catch (error) { /* storage unavailable */ }
}

function forgetPluginSize(type) {
  try {
    const all = loadPluginSizes();
    delete all[type];
    localStorage.setItem(PLUGIN_SIZE_KEY, JSON.stringify(all));
  } catch (error) { /* storage unavailable */ }
}

/** Plugin settings dialog: window size presets + custom width/height. */
function openPluginSizeSettings({ type, name, getSize, applySize }) {
  let current = getSize();
  const widthInput = el('input', { class: 'input', type: 'number', min: '320', max: '2000', step: '10', value: String(current.width), style: { width: '84px' } });
  const heightInput = el('input', { class: 'input', type: 'number', min: '280', max: '1600', step: '10', value: String(current.height), style: { width: '84px' } });
  const sizeLabel = el('span', { class: 'readout dim' }, `${current.width} × ${current.height} px`);
  const refresh = () => {
    current = getSize();
    widthInput.value = String(current.width);
    heightInput.value = String(current.height);
    sizeLabel.textContent = `${current.width} × ${current.height} px`;
  };
  const presetGrid = el('div', { class: 'pw-size-presets' });
  for (const preset of SIZE_PRESETS) {
    presetGrid.append(el('button', {
      class: 'btn sm', title: `${preset.width} × ${preset.height}`,
      onclick: () => {
        applySize({ width: preset.width, height: preset.height }, true);
        refresh();
      },
    }, preset.label));
  }
  const dlg = openDialog({
    title: `${name} · Plugin settings`,
    width: 'min(400px, 100%)',
    body: el('div', { class: 'pw-settings-body' },
      el('div', { class: 'mini-label' }, 'Window size'),
      el('div', { class: 'hint-text' }, 'Pick a size preset or type an exact size; you can also drag the bottom-right corner of the plugin window. The size is remembered for this plugin.'),
      presetGrid,
      el('div', { class: 'pw-size-row' },
        el('span', { class: 'mini-label' }, 'Width'), widthInput,
        el('span', { class: 'mini-label' }, 'Height'), heightInput,
        el('button', {
          class: 'btn sm active',
          onclick: () => {
            applySize({
              width: Math.max(320, Math.min(2000, Number(widthInput.value) || current.width)),
              height: Math.max(280, Math.min(1600, Number(heightInput.value) || current.height)),
            }, true);
            refresh();
          },
        }, 'Apply'),
      ),
      el('div', { class: 'pw-size-row' },
        sizeLabel,
        el('span', { style: { flex: '1' } }),
        el('button', {
          class: 'btn sm',
          onclick: () => {
            forgetPluginSize(type);
            applySize({ width: 560, height: 520 }, false);
            refresh();
          },
        }, 'Reset default'),
      ),
      el('div', { class: 'mini-label', style: { marginTop: '8px' } }, 'Sidechain'),
      el('div', { class: 'hint-text' }, 'Every plugin has a Sidechain source on its window: dynamics use it as the detector key, other effects duck smoothly to it.'),
    ),
    footer: [el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Done')],
  });
  return dlg;
}

const CATEGORIES = {
  eq: 'Digital · Channel EQ', lineareq: 'Digital · Linear phase EQ', tilt: 'Digital · Tilt EQ',
  comp: 'Digital · Compressor', compo: 'Analog · Opto compressor', compf: 'Analog · FET compressor',
  eqa: 'Analog · Vintage tube EQ', tapedelay: 'Analog · Tape delay', bbdchorus: 'Analog · Chorus ensemble',
  overdrive: 'Analog · Tube overdrive', chroma: 'Digital · Reverb', plate: 'Analog · Plate reverb', spring: 'Analog · Spring reverb',
  multiband: 'Digital · Multipressor', expander: 'Digital · Expander', gate: 'Digital · Noise gate', transient: 'Digital · Transient shaper',
  dyneq: 'Digital · Dynamic EQ', deesser: 'Digital · De-esser',
  delay: 'Digital · Delay', stereodelay: 'Digital · Stereo delay',
  chorus: 'Digital · Chorus', flanger: 'Digital · Flanger', phaser: 'Digital · Phaser',
  distortion: 'Digital · Distortion', bitcrusher: 'Digital · Bitcrusher', pitchshifter: 'Digital · Pitch shifter',
};

// ── biquad magnitude helpers (same cookbook as the engines) ───────────────
function biquad(type, freq, gainDb, q, sr = 48000) {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freq) / sr;
  const cw = Math.cos(w0);
  const sw = Math.sin(w0);
  if (type === 'lowShelf') {
    const alpha = (sw / 2) * Math.sqrt((A + 1 / A) * (1 / 0.9 - 1) + 2);
    const two = 2 * Math.sqrt(A) * alpha;
    const a0 = A + 1 + (A - 1) * cw + two;
    return [(A * (A + 1 - (A - 1) * cw + two)) / a0, (2 * A * ((A - 1) - (A + 1) * cw)) / a0, (A * (A + 1 - (A - 1) * cw - two)) / a0, (-2 * ((A - 1) + (A + 1) * cw)) / a0, (A + 1 + (A - 1) * cw - two) / a0];
  }
  if (type === 'highShelf') {
    const alpha = (sw / 2) * Math.sqrt((A + 1 / A) * (1 / 0.9 - 1) + 2);
    const two = 2 * Math.sqrt(A) * alpha;
    const a0 = A + 1 - (A - 1) * cw + two;
    return [(A * (A + 1 + (A - 1) * cw + two)) / a0, (-2 * A * ((A - 1) + (A + 1) * cw)) / a0, (A * (A + 1 + (A - 1) * cw - two)) / a0, (2 * ((A - 1) - (A + 1) * cw)) / a0, (A + 1 - (A - 1) * cw - two) / a0];
  }
  if (type === 'peaking') {
    const alpha = sw / (2 * (q || 1));
    const a0 = 1 + alpha / A;
    return [(1 + alpha * A) / a0, (-2 * cw) / a0, (1 - alpha * A) / a0, (-2 * cw) / a0, (1 - alpha / A) / a0];
  }
  if (type === 'highpass') {
    const alpha = sw / (2 * (q || 0.7071));
    const a0 = 1 + alpha;
    return [((1 + cw) / 2) / a0, -(1 + cw) / a0, ((1 + cw) / 2) / a0, (-2 * cw) / a0, (1 - alpha) / a0];
  }
  return [1, 0, 0, 0, 0];
}

function magnitudeDb(coeffs, freq, sr = 48000) {
  const [b0, b1, b2, a1, a2] = coeffs;
  const w = (2 * Math.PI * freq) / sr;
  const c1 = Math.cos(-w), s1 = Math.sin(-w);
  const c2 = Math.cos(-2 * w), s2 = Math.sin(-2 * w);
  const nr = b0 + b1 * c1 + b2 * c2, ni = b1 * s1 + b2 * s2;
  const dr = 1 + a1 * c1 + a2 * c2, di = a1 * s1 + a2 * s2;
  const mag = Math.sqrt((nr * nr + ni * ni) / (dr * dr + di * di));
  return 20 * Math.log10(Math.max(mag, 1e-6));
}

function filterResponse(type, p) {
  return (freq) => {
    if (type === 'eq' || type === 'lineareq') {
      return magnitudeDb(biquad('lowShelf', 180, p.lowDb ?? 0), freq)
        + magnitudeDb(biquad('peaking', 1000, p.midDb ?? 0, 0.9), freq)
        + magnitudeDb(biquad('highShelf', 6500, p.highDb ?? 0), freq);
    }
    if (type === 'tilt') {
      const tilt = p.tiltDb ?? 0;
      return magnitudeDb(biquad('lowShelf', 1000, tilt), freq) + magnitudeDb(biquad('highShelf', 1000, -tilt), freq);
    }
    if (type === 'dyneq') {
      const q = p.q ?? 1.4;
      return magnitudeDb(biquad('peaking', p.freqHz ?? 2500, -(p.rangeDb ?? 8), q), freq);
    }
    if (type === 'deesser') {
      return (f) => {
        const f0 = Math.max(500, p.freqHz ?? 6000);
        const range = p.rangeDb ?? 10;
        return -range * clamp01(Math.log2(Math.max(f, 20) / f0) * 2.2) * 0.6;
      };
    }
    return () => 0;
  };
}

function clamp01(v) { return Math.max(0, Math.min(1, v)); }

// ── drawing ───────────────────────────────────────────────────────────────
function prepCanvas(canvas) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(120, Math.round(rect.width || 360));
  const h = Math.max(80, Math.round(rect.height || 128));
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#14161a');
  bg.addColorStop(1, '#0c0e11');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  return { ctx, w, h };
}

function gridLines(ctx, w, h, xDivs = 8, yDivs = 4) {
  ctx.strokeStyle = 'rgba(255,255,255,0.055)';
  ctx.lineWidth = 1;
  for (let i = 1; i < xDivs; i++) {
    const x = (w * i) / xDivs + 0.5;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  for (let i = 1; i < yDivs; i++) {
    const y = (h * i) / yDivs + 0.5;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }
}

function drawResponse(ctx, w, h, fn, { minDb = -18, maxDb = 18, markers = [] } = {}) {
  gridLines(ctx, w, h, 8, 6);
  const yFor = (db) => h - ((db - minDb) / (maxDb - minDb)) * h;
  const xFor = (freq) => (Math.log10(freq / 20) / Math.log10(1000)) * w;
  // 0 dB line
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.moveTo(0, yFor(0) + 0.5); ctx.lineTo(w, yFor(0) + 0.5); ctx.stroke();
  // frequency labels
  ctx.fillStyle = 'rgba(255,255,255,0.32)';
  ctx.font = '8.5px ui-monospace, monospace';
  for (const [f, label] of [[100, '100'], [1000, '1k'], [10000, '10k']]) {
    const x = xFor(f);
    ctx.fillText(label, x + 2, h - 4);
  }
  // curve
  const pts = [];
  for (let i = 0; i <= 160; i++) {
    const freq = 20 * Math.pow(1000, i / 160);
    const db = Math.max(minDb, Math.min(maxDb, fn(freq)));
    pts.push([xFor(freq), yFor(db)]);
  }
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts) ctx.lineTo(x, y);
  ctx.strokeStyle = '#f0b36a';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.lineTo(w, yFor(0));
  ctx.lineTo(0, yFor(0));
  ctx.closePath();
  const fill = ctx.createLinearGradient(0, 0, 0, h);
  fill.addColorStop(0, 'rgba(240,179,106,0.22)');
  fill.addColorStop(1, 'rgba(240,179,106,0.02)');
  ctx.fillStyle = fill;
  ctx.fill();
  for (const marker of markers) {
    const x = xFor(marker.freq);
    ctx.strokeStyle = 'rgba(240,179,106,0.4)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#f0b36a';
    ctx.fillText(marker.label, Math.min(w - 46, x + 4), 12);
  }
}

function drawTransfer(ctx, w, h, curveFn, { threshold = -18 } = {}) {
  gridLines(ctx, w, h, 6, 6);
  const xFor = (db) => ((db + 60) / 60) * w;
  const yFor = (db) => h - ((db + 60) / 60) * h;
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.setLineDash([3, 3]);
  ctx.beginPath(); ctx.moveTo(0, h); ctx.lineTo(w, 0); ctx.stroke();
  ctx.setLineDash([]);
  // threshold marker
  const tx = xFor(threshold);
  ctx.strokeStyle = 'rgba(240,179,106,0.45)';
  ctx.beginPath(); ctx.moveTo(tx + 0.5, 0); ctx.lineTo(tx + 0.5, h); ctx.stroke();
  ctx.fillStyle = '#f0b36a';
  ctx.font = '8.5px ui-monospace, monospace';
  ctx.fillText(`TH ${threshold.toFixed(1)} dB`, Math.min(w - 78, tx + 4), 12);
  // curve
  ctx.beginPath();
  for (let i = 0; i <= 120; i++) {
    const inDb = -60 + (60 * i) / 120;
    const outDb = Math.max(-60, Math.min(6, curveFn(inDb)));
    const x = xFor(inDb), y = yFor(outDb);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = '#f0b36a';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.font = '8.5px ui-monospace, monospace';
  ctx.fillStyle = 'rgba(255,255,255,0.32)';
  ctx.fillText('IN →', w - 34, h - 4);
}

function drawEchogram(ctx, w, h, times, feedback, stereo = false) {
  gridLines(ctx, w, h, 8, 4);
  const maxT = Math.max(1, ...times) * 3.1;
  const xFor = (ms) => (ms / maxT) * w;
  ctx.font = '8.5px ui-monospace, monospace';
  times.forEach((ms, index) => {
    if (!ms) return;
    for (let tap = 1; tap <= 4; tap++) {
      const t = ms * tap * (stereo && index === 1 ? 1 : 1);
      if (t > maxT) break;
      const amp = Math.pow(feedback, tap - 1);
      const x = xFor(t) + 0.5;
      const lane = stereo ? (tap % 2 === 0 ? 0 : 1) : index;
      const top = lane === 0 ? 6 : h / 2 + 4;
      const bottom = lane === 0 ? h / 2 - 4 : h - 6;
      const mid = (top + bottom) / 2;
      const half = ((bottom - top) / 2) * amp;
      ctx.strokeStyle = index === 0 ? '#f0b36a' : '#8ec5e8';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, mid - half); ctx.lineTo(x, mid + half); ctx.stroke();
    }
  });
  ctx.fillStyle = 'rgba(255,255,255,0.32)';
  ctx.fillText(`L`, 6, 14);
  if (stereo) { ctx.fillStyle = '#8ec5e8'; ctx.fillText('R', 6, h - 6); }
}

function drawLfo(ctx, w, h, rateHz, depth, label) {
  gridLines(ctx, w, h, 8, 4);
  ctx.beginPath();
  for (let i = 0; i <= 160; i++) {
    const t = (i / 160) * 2; // two cycles of the display window
    const phase = t * Math.PI * 2;
    const y = h / 2 - Math.sin(phase) * (h * 0.38) * (0.35 + 0.65 * depth);
    const x = (i / 160) * w;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = '#f0b36a';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.font = '8.5px ui-monospace, monospace';
  ctx.fillText(`${label || 'LFO'} · ${rateHz.toFixed(2)} Hz · depth ${Math.round(depth * 100)}%`, 8, 14);
}

function drawDecay(ctx, w, h, rt60Sec, label) {
  gridLines(ctx, w, h, 8, 4);
  const span = Math.max(0.5, rt60Sec * 1.2);
  ctx.beginPath();
  ctx.moveTo(0, h - 4);
  for (let i = 0; i <= 160; i++) {
    const t = (i / 160) * span;
    const env = Math.exp((-6.91 * t) / Math.max(0.1, rt60Sec));
    const x = (i / 160) * w;
    const y = h - 4 - env * (h - 14);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h - 4);
  ctx.closePath();
  const fill = ctx.createLinearGradient(0, 0, 0, h);
  fill.addColorStop(0, 'rgba(240,179,106,0.34)');
  fill.addColorStop(1, 'rgba(240,179,106,0.02)');
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = '#f0b36a';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.font = '8.5px ui-monospace, monospace';
  ctx.fillText(`${label} · RT60 ≈ ${rt60Sec.toFixed(1)} s`, 8, 14);
}

function drawDistortion(ctx, w, h, driveDb, tone) {
  gridLines(ctx, w, h, 6, 6);
  const gain = Math.pow(10, driveDb / 20);
  ctx.beginPath();
  for (let i = 0; i <= 160; i++) {
    const x = (i / 160) * w;
    const input = ((i / 160) * 2 - 1) * 2;
    const y = h / 2 - Math.tanh(input * gain) * (h * 0.44);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = '#f0b36a';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.font = '8.5px ui-monospace, monospace';
  ctx.fillText(`tanh · +${driveDb.toFixed(1)} dB · tone ${Math.round(tone * 100)}%`, 8, 14);
}

function drawStairs(ctx, w, h, bits, downsample) {
  gridLines(ctx, w, h, 8, 4);
  const steps = Math.pow(2, bits - 1);
  ctx.beginPath();
  for (let i = 0; i <= 160; i++) {
    const x = (i / 160) * w;
    const input = ((i / 160) * 2 - 1) * 0.95;
    const q = Math.round(input * steps) / steps;
    const y = h / 2 - q * (h * 0.45);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = '#f0b36a';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.font = '8.5px ui-monospace, monospace';
  ctx.fillText(`${bits} bit · ÷${downsample} sample hold`, 8, 14);
}

function drawPitchWheel(ctx, w, h, semitones) {
  gridLines(ctx, w, h, 6, 4);
  const cx = w / 2, cy = h - 10;
  const r = Math.min(w * 0.42, h - 22);
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI, 2 * Math.PI); ctx.stroke();
  const angle = Math.PI + ((semitones + 12) / 24) * Math.PI;
  ctx.strokeStyle = '#f0b36a';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fillStyle = '#f0b36a'; ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '10px ui-monospace, monospace';
  ctx.fillText(`${semitones > 0 ? '+' : ''}${semitones.toFixed(1)} st · ×${Math.pow(2, semitones / 12).toFixed(3)}`, 8, 14);
}

function drawPluginGraph(canvas, type, params) {
  const { ctx, w, h } = prepCanvas(canvas);
  const p = params || {};
  switch (type) {
    case 'eq':
      drawResponse(ctx, w, h, filterResponse('eq', p), { markers: [{ freq: 1000, label: 'mid' }] });
      break;
    case 'lineareq':
      drawResponse(ctx, w, h, filterResponse('lineareq', p), { markers: [{ freq: 1000, label: 'mid' }] });
      break;
    case 'tilt':
      drawResponse(ctx, w, h, filterResponse('tilt', p), { markers: [{ freq: 1000, label: '1 kHz pivot' }] });
      break;
    case 'dyneq':
      drawResponse(ctx, w, h, filterResponse('dyneq', p), { maxDb: 18, minDb: -18, markers: [{ freq: p.freqHz ?? 2500, label: `${Math.round((p.freqHz ?? 2500))} Hz` }] });
      break;
    case 'deesser':
      drawResponse(ctx, w, h, filterResponse('deesser', p), { maxDb: 12, minDb: -24, markers: [{ freq: p.freqHz ?? 6000, label: `${((p.freqHz ?? 6000) / 1000).toFixed(1)} kHz` }] });
      break;
    case 'comp':
    case 'multiband': {
      const thr = p.thresholdDb ?? -18;
      const ratio = Math.max(1, p.ratio ?? 4);
      const makeup = p.makeupDb ?? 0;
      const slope = 1 / ratio - 1;
      const knee = 6;
      drawTransfer(ctx, w, h, (inDb) => {
        const over = inDb - thr;
        let reduction;
        if (over <= -knee / 2) reduction = 0;
        else if (over >= knee / 2) reduction = over * slope;
        else reduction = (slope * (over + knee / 2) * (over + knee / 2)) / (2 * knee);
        return inDb + reduction + makeup;
      }, { threshold: thr });
      break;
    }
    case 'expander': {
      const thr = p.thresholdDb ?? -40;
      const ratio = Math.max(1, p.ratio ?? 2);
      drawTransfer(ctx, w, h, (inDb) => (inDb < thr ? thr + (inDb - thr) * ratio : inDb), { threshold: thr });
      break;
    }
    case 'gate': {
      const thr = p.thresholdDb ?? -40;
      drawTransfer(ctx, w, h, (inDb) => (inDb >= thr ? inDb : -60), { threshold: thr });
      break;
    }
    case 'transient': {
      drawTransfer(ctx, w, h, (inDb) => inDb, { threshold: -30 });
      const a = p.attackDb ?? 6;
      const s = p.sustainDb ?? 0;
      ctx.fillStyle = '#f0b36a';
      ctx.font = '10px ui-monospace, monospace';
      ctx.fillText(`attack ${a >= 0 ? '+' : ''}${a.toFixed(1)} dB`, 10, 32);
      ctx.fillStyle = '#8ec5e8';
      ctx.fillText(`sustain ${s >= 0 ? '+' : ''}${s.toFixed(1)} dB`, 10, 48);
      break;
    }
    case 'delay':
      drawEchogram(ctx, w, h, [Math.max(1, p.timeMs ?? 250)], Math.max(0, Math.min(0.95, p.feedback ?? 0.35)), false);
      break;
    case 'stereodelay':
      drawEchogram(ctx, w, h, [Math.max(1, p.timeLeftMs ?? 375), Math.max(1, p.timeRightMs ?? 500)], Math.max(0, Math.min(0.9, p.feedback ?? 0.4)), true);
      break;
    case 'chorus':
      drawLfo(ctx, w, h, p.rateHz ?? 0.8, (p.depthMs ?? 3) / 10, 'Chorus');
      break;
    case 'flanger':
      drawLfo(ctx, w, h, p.rateHz ?? 0.25, (p.depthMs ?? 3) / 8, 'Flanger');
      break;
    case 'phaser':
      drawLfo(ctx, w, h, p.rateHz ?? 0.5, p.depth ?? 0.7, 'Phaser sweep');
      break;
    case 'plate':
      drawDecay(ctx, w, h, 1.2 + (p.size ?? 0.5) * 3.4, 'Plate');
      break;
    case 'spring':
      drawDecay(ctx, w, h, 0.5 + (p.decay ?? 0.5) * 3.2, 'Spring');
      break;
    case 'distortion':
      drawDistortion(ctx, w, h, p.driveDb ?? 12, p.tone ?? 0.7);
      break;
    case 'bitcrusher':
      drawStairs(ctx, w, h, Math.round(p.bits ?? 8), Math.round(p.downsample ?? 1));
      break;
    case 'pitchshifter':
      drawPitchWheel(ctx, w, h, p.semitones ?? 0);
      break;
    case 'compo':
    case 'compf': {
      const isFet = type === 'compf';
      const thr = p.thresholdDb ?? -18;
      const ratio = Math.max(1, p.ratio ?? 4);
      const makeup = p.makeupDb ?? 0;
      const slope = 1 / ratio - 1;
      const knee = isFet ? 3 : 6;
      drawTransfer(ctx, w, h, (inDb) => {
        const over = inDb - thr;
        let reduction;
        if (over <= -knee / 2) reduction = 0;
        else if (over >= knee / 2) reduction = over * slope;
        else reduction = (slope * (over + knee / 2) * (over + knee / 2)) / (2 * knee);
        return inDb + reduction + makeup;
      }, { threshold: thr });
      ctx.fillStyle = isFet ? '#e08a7c' : '#f0b36a';
      ctx.font = '9px ui-monospace, monospace';
      ctx.fillText(isFet ? `FET · attack ${Number(p.attackMs ?? 1).toFixed(2)} ms` : `Opto · program-dependent release`, 10, 26);
      break;
    }
    case 'eqa':
      drawResponse(ctx, w, h, filterResponse('eq', p), { markers: [{ freq: 1000, label: 'mid' }] });
      ctx.fillStyle = 'rgba(255,255,255,0.42)';
      ctx.font = '9px ui-monospace, monospace';
      ctx.fillText(`tube drive ${Math.round((p.drive ?? 0) * 100)}%`, 8, h - 6);
      break;
    case 'tapedelay':
      drawEchogram(ctx, w, h, [Math.max(1, p.timeMs ?? 300)], Math.max(0, Math.min(0.95, p.feedback ?? 0.4)), false);
      ctx.fillStyle = 'rgba(255,255,255,0.42)';
      ctx.font = '9px ui-monospace, monospace';
      ctx.fillText(`tape · wow ${Math.round((p.wow ?? 0.3) * 100)}%`, 8, h - 6);
      break;
    case 'bbdchorus':
      drawLfo(ctx, w, h, p.rateHz ?? 0.8, (p.depthMs ?? 3) / 8, 'BBD ensemble');
      break;
    case 'overdrive':
      drawDistortion(ctx, w, h, p.driveDb ?? 18, p.tone ?? 0.6);
      ctx.fillStyle = 'rgba(255,255,255,0.42)';
      ctx.fillText(`asymmetric tube clip · level ${Math.round((p.level ?? 0.7) * 100)}%`, 8, 28);
      break;
    case 'chroma':
      drawDecay(ctx, w, h, 1.0 + (p.size ?? 0.6) * 3.8, `Digital reverb · pre ${Math.round(p.predelayMs ?? 20)} ms`);
      break;
    default:
      gridLines(ctx, w, h, 6, 4);
      break;
  }
}

/** Opens the plugin window for an internal insert (real DSP parameters + live graph). */
export function openInsertDialog({ store, engine, trackId, insertId }) {
  const body = el('div');
  const lookup = () => {
    const track = store.project.tracks.find((t) => t.id === trackId);
    const insert = track?.inserts.find((i) => i.id === insertId);
    return { track, insert };
  };
  let graphCanvas = null;
  let readouts = new Map();

  const redraw = () => {
    const { insert } = lookup();
    if (!insert || !graphCanvas || !graphCanvas.isConnected) return;
    drawPluginGraph(graphCanvas, insert.type, insert.params || {});
  };

  const render = () => {
    body.replaceChildren();
    readouts = new Map();
    const { track, insert } = lookup();
    if (!track || !insert) {
      body.append(el('div', { class: 'hint-text' }, 'This insert was removed.'));
      return;
    }
    const defs = INSERT_PARAM_DEFS[insert.type] || [];
    if (!defs.length) {
      body.append(el('div', { class: 'hint-text' }, 'Open this plugin in its own window (VST3 / AU plugin editor).'));
      return;
    }

    // ── preset bar ────────────────────────────────────────────────────────
    const presets = getPresets(insert.type);
    const presetSelect = el('select', { class: 'input pw-preset', style: { flex: '1', minWidth: '0' } });
    presetSelect.append(el('option', { value: '' }, 'Presets…'));
    for (const preset of presets) {
      presetSelect.append(el('option', { value: preset.name }, preset.user ? `${preset.name} · user` : preset.name));
    }
    presetSelect.onchange = () => {
      const preset = presets.find((p) => p.name === presetSelect.value);
      if (!preset) return;
      actions.setInsertParams(store, track.id, insert.id, preset.params, `Preset ${preset.name}`);
      render();
    };
    const presetRow = el('div', { class: 'pw-bar' },
      el('span', { class: 'pw-tag' }, CATEGORIES[insert.type] || 'Tune effect'),
      presetSelect,
      el('button', {
        class: 'btn sm',
        onclick: () => promptDialog('Save preset', 'Preset name', `${insert.name} custom`, (name) => {
          savePreset(insert.type, name, insert.params || {});
          toast(`Preset "${name}" saved`);
          render();
        }),
      }, 'Save'),
      el('button', {
        class: 'btn sm',
        onclick: () => {
          const preset = presets.find((p) => p.name === presetSelect.value);
          if (!preset || !preset.user) { toast('Pick one of your own presets first'); return; }
          deletePreset(insert.type, preset.name);
          toast(`Preset "${preset.name}" removed`);
          render();
        },
      }, 'Delete'),
    );

    // ── live graph ────────────────────────────────────────────────────────
    graphCanvas = el('canvas', { class: 'pw-graph', title: 'Live response display — follows the knobs' });

    // ── knobs ─────────────────────────────────────────────────────────────
    const knobGrid = el('div', { class: 'pw-knobs' });
    for (const [param, label, min, max, def, fmt] of defs) {
      const laneKey = `ins:${insert.id}:${param}`;
      const automated = !!track.automation?.[laneKey] && track.automation[laneKey].mode !== 'off';
      const valueText = el('span', { class: 'pw-value' }, fmt(insert.params?.[param] ?? def));
      readouts.set(param, { node: valueText, fmt });
      const knob = makeKnob({
        value: insert.params?.[param] ?? def, min, max, defaultValue: def, bipolar: min < 0, format: fmt,
        onInput: (v) => {
          valueText.textContent = fmt(v);
          const p = { ...(insert.params || {}), [param]: v };
          drawPluginGraph(graphCanvas, insert.type, p);
          engine.liveTrack(track.id, { inserts: track.inserts });
        },
        onCommit: (v) => {
          actions.setInsertParam(store, track.id, insert.id, param, v, `Insert ${insert.name}`);
          redraw();
        },
      });
      const autoBtn = el('button', {
        class: `pw-auto${automated ? ' on' : ''}`,
        title: automated ? 'Automation armed — edit in the Automation tab' : 'Arm automation for this parameter',
        onclick: () => {
          actions.armInsertAutomation(store, track.id, insert.id, param);
          toast(`${insert.name} · ${label} added to Automation`);
          render();
        },
      }, 'A');
      knobGrid.append(el('div', { class: 'pw-knob' },
        knob.root,
        el('div', { class: 'pw-label' }, label),
        valueText,
        autoBtn,
      ));
    }

    // ── sidechain (every plugin has one) ──────────────────────────────────
    const hasOverride = Object.prototype.hasOwnProperty.call(insert, 'sidechainId');
    const scSourceId = hasOverride ? (insert.sidechainId || '') : (track.sidechainId || '');
    const scSelect = el('select', {
      class: 'input pw-sc-select',
      title: 'Sidechain source track — dynamics use it as the detector key, other effects duck to it',
      onchange: (event) => {
        const value = event.target.value || null;
        actions.setInsertSidechain(store, track.id, insert.id, value);
        if (value) {
          const src = store.findTrack(value);
          toast(`Sidechain: ${src ? src.name : 'source'}`);
        } else {
          toast('Sidechain off');
        }
        render();
      },
    });
    scSelect.append(el('option', { value: '' }, 'None'));
    for (const other of store.project.tracks) {
      if (other.id === track.id || other.kind === 'vca') continue;
      const option = el('option', { value: other.id }, `${other.name}${other.kind === 'instrument' ? ' · inst' : ''}`);
      if (other.id === scSourceId) option.selected = true;
      scSelect.append(option);
    }
    const scSource = scSourceId ? store.findTrack(scSourceId) : null;
    const scRow = el('div', { class: 'pw-sc-row' },
      el('span', { class: 'pw-sc-badge' }, 'SC'),
      el('span', { class: 'pw-sc-label' }, 'Sidechain'),
      scSelect,
      el('span', { class: 'pw-sc-hint' }, scSource ? `Key: ${scSource.name}` : 'Off — pick a source track'),
    );

    const openSettings = () => openPluginSizeSettings({
      type: insert.type,
      name: insert.name,
      getSize: () => currentSize,
      applySize: (size, save) => {
        applySize(size);
        if (save) savePluginSize(insert.type, currentSize);
      },
    });

    body.append(
      el('div', { class: 'pw-head' },
        el('div', { class: 'pw-name' }, insert.name, insert.bypassed ? el('span', { class: 'pw-bypass' }, 'BYPASSED') : null),
        el('div', { class: 'pw-head-right' },
          el('div', { class: 'pw-track' }, track.name),
          el('button', { class: 'btn sm ghost pw-settings', title: 'Plugin settings — window size', onclick: openSettings }, '⚙'),
        ),
      ),
      scRow,
      presetRow,
      el('div', { class: 'pw-screen' }, graphCanvas),
      knobGrid,
    );
    requestAnimationFrame(() => {
      if (graphCanvas && graphCanvas.isConnected) drawPluginGraph(graphCanvas, insert.type, insert.params || {});
    });
  };

  const dlg = openDialog({
    title: 'Insert',
    body,
    footer: [
      el('button', {
        class: 'btn sm',
        onclick: () => { actions.toggleInsertBypass(store, trackId, insertId); render(); },
      }, 'Bypass'),
      el('button', {
        class: 'btn sm warn',
        onclick: () => { actions.removeInsert(store, trackId, insertId); dlg.close(); },
      }, 'Remove'),
      el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Close'),
    ],
    width: 'min(560px, 100%)',
  });
  dlg.dialog.classList.add('pw-dialog');
  const { insert } = lookup();
  let currentSize = { width: 560, height: 520 };
  const clampSize = (size) => {
    const maxW = Math.max(320, window.innerWidth - 16);
    const maxH = Math.max(280, window.innerHeight - 16);
    return {
      width: Math.max(380, Math.min(maxW, Math.round(size.width) || 560)),
      height: Math.max(300, Math.min(maxH, Math.round(size.height) || 520)),
    };
  };
  const keepInView = () => {
    if (dlg.dialog.style.position !== 'fixed') return;
    const maxLeft = Math.max(6, window.innerWidth - currentSize.width - 6);
    const maxTop = Math.max(6, window.innerHeight - currentSize.height - 6);
    const left = Math.min(maxLeft, Math.max(6, parseFloat(dlg.dialog.style.left) || 6));
    const top = Math.min(maxTop, Math.max(6, parseFloat(dlg.dialog.style.top) || 6));
    dlg.dialog.style.left = `${left}px`;
    dlg.dialog.style.top = `${top}px`;
  };
  const applySize = (size) => {
    currentSize = clampSize(size);
    dlg.dialog.style.width = `${currentSize.width}px`;
    dlg.dialog.style.height = `${currentSize.height}px`;
    dlg.dialog.style.maxWidth = 'none';
    dlg.dialog.style.maxHeight = 'none';
    keepInView();
    requestAnimationFrame(() => redraw());
  };
  const savedSize = insert ? getPluginSize(insert.type) : null;
  applySize(savedSize || { width: 560, height: 520 });

  // bottom-right resize handle (desktop-style plugin window)
  const resizer = el('div', { class: 'pw-resize', title: 'Drag to resize the plugin window' });
  dlg.dialog.append(resizer);
  resizer.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = dlg.dialog.getBoundingClientRect();
    if (dlg.dialog.style.position !== 'fixed') {
      dlg.dialog.style.position = 'fixed';
      dlg.dialog.style.left = `${rect.left}px`;
      dlg.dialog.style.top = `${rect.top}px`;
      dlg.dialog.style.margin = '0';
      dlg.dialog.style.transform = 'none';
    }
    const startX = event.clientX;
    const startY = event.clientY;
    const startW = rect.width;
    const startH = rect.height;
    try { resizer.setPointerCapture(event.pointerId); } catch (error) { /* ignore */ }
    const onMove = (move) => {
      applySize({ width: startW + (move.clientX - startX), height: startH + (move.clientY - startY) });
    };
    const onUp = () => {
      resizer.removeEventListener('pointermove', onMove);
      resizer.removeEventListener('pointerup', onUp);
      resizer.removeEventListener('pointercancel', onUp);
      const { insert: current } = lookup();
      if (current) savePluginSize(current.type, currentSize);
      requestAnimationFrame(() => redraw());
    };
    resizer.addEventListener('pointermove', onMove);
    resizer.addEventListener('pointerup', onUp);
    resizer.addEventListener('pointercancel', onUp);
  });

  const titleEl = dlg.dialog.querySelector('.dialog-title');
  if (titleEl && insert) titleEl.textContent = `${insert.name} · Tune`;
  render();
  const onResize = () => { applySize(currentSize); redraw(); };
  window.addEventListener('resize', onResize);
  let resizeObserver = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => requestAnimationFrame(() => redraw()));
    resizeObserver.observe(dlg.dialog);
  }
  const offProject = store.on('project', () => {
    if (!dlg.root.isConnected) return;
    const { insert: current } = lookup();
    if (!current) return;
    for (const [param, info] of readouts) {
      const def = (INSERT_PARAM_DEFS[current.type] || []).find(([name]) => name === param);
      info.node.textContent = info.fmt(current.params?.[param] ?? def?.[4] ?? 0);
    }
    redraw();
  });
  const originalClose = dlg.close;
  dlg.close = () => {
    window.removeEventListener('resize', onResize);
    if (resizeObserver) resizeObserver.disconnect();
    if (typeof offProject === 'function') offProject();
    originalClose();
  };
  return dlg;
}
