// Shared high-resolution canvas graphs (spectrum, spectrogram, vectorscope,
// correlation, loudness history). Every graph is drawn from real engine data.

const COLORS = {
  bg: '#0d0f12', grid: 'rgba(255,255,255,0.07)', axis: 'rgba(236,229,216,0.35)',
  text: 'rgba(236,229,216,0.65)', amber: '#e3a455', amberLo: 'rgba(227,164,85,0.35)',
  cyan: '#6fb3c9', red: '#e0644f', green: '#7fbf7f',
};

export function prepareCanvas(canvas) {
  const parent = canvas.parentElement;
  const width = Math.max(10, (parent ? parent.clientWidth : canvas.clientWidth) || 320);
  const height = Number(canvas.dataset.height) || canvas.clientHeight || 140;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.width = '100%';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, width, height);
  return { ctx, w: width, h: height };
}

const BAND_LABELS = [[20, '20'], [100, '100'], [1000, '1k'], [10000, '10k'], [20000, '20k']];

function drawFrequencyGrid(ctx, w, h, top, bottom) {
  ctx.font = '9px ui-monospace, monospace';
  ctx.fillStyle = COLORS.text;
  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 1;
  for (const [hz, label] of BAND_LABELS) {
    const x = top + (bottom - top) * (Math.log(hz / 20) / Math.log(1000));
    ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); ctx.stroke();
    ctx.fillText(label, x + 3, h - 4);
  }
  for (let d = 0; d <= 5; d++) {
    const y = 6 + (h - 24) * (d / 5);
    ctx.beginPath(); ctx.moveTo(top, y + 0.5); ctx.lineTo(w - 2, y + 0.5); ctx.stroke();
  }
}

/** spectrum: Float32Array (linear magnitudes per log band). */
export function drawSpectrum(canvas, spectrum, options = {}) {
  const { ctx, w, h } = prepareCanvas(canvas);
  const left = 26, right = 8, topPad = 6, bottomPad = 18;
  drawFrequencyGrid(ctx, w, h, left, w - right);
  const toY = (value) => {
    const db = value > 1e-9 ? 20 * Math.log10(value) : -100;
    const n = Math.max(0, Math.min(1, (db + 90) / 90));
    return topPad + (h - topPad - bottomPad) * (1 - n);
  };
  if (!spectrum || !spectrum.length) {
    ctx.fillStyle = COLORS.text;
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText('Press Analyze to read the mix', left + 8, h / 2);
    return;
  }
  const bands = spectrum.length;
  const plot = (data, stroke, fill) => {
    ctx.beginPath();
    for (let i = 0; i < bands; i++) {
      const x = left + ((w - left - right) * i) / (bands - 1);
      const y = toY(data[i]);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    if (fill) {
      ctx.lineTo(w - right, h - bottomPad);
      ctx.lineTo(left, h - bottomPad);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  };
  if (options.reference) plot(options.reference, COLORS.cyan, null);
  plot(spectrum, COLORS.amber, COLORS.amberLo);
}

/** spectrogram: array of columns (column = Float32Array of band dB values). */
export function drawSpectrogram(canvas, spectrogram, columns, bands) {
  const { ctx, w, h } = prepareCanvas(canvas);
  const left = 26, right = 8, top = 4, bottom = 18;
  ctx.font = '9px ui-monospace, monospace';
  ctx.fillStyle = COLORS.text;
  for (const [hz, label] of BAND_LABELS) {
    const x = left + (w - left - right) * (Math.log(hz / 20) / Math.log(1000));
    ctx.fillText(label, x + 2, h - 4);
  }
  if (!spectrogram || !spectrogram.length) {
    ctx.fillStyle = COLORS.text;
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText('Press Analyze to build the spectrogram', left + 8, h / 2);
    return;
  }
  const cellW = (w - left - right) / (columns || spectrogram.length);
  const cellH = (h - top - bottom) / bands;
  for (let c = 0; c < spectrogram.length; c++) {
    const column = spectrogram[c];
    if (!column) continue;
    for (let b = 0; b < bands; b++) {
      const value = Math.max(-90, Math.min(0, column[b] || -90));
      const n = (value + 90) / 90;
      const r = Math.round(18 + 220 * Math.pow(n, 1.4));
      const g = Math.round(16 + 130 * Math.pow(n, 1.7));
      const bl = Math.round(24 + 90 * Math.pow(n, 2.4));
      ctx.fillStyle = `rgb(${r},${g},${bl})`;
      ctx.fillRect(left + c * cellW, h - bottom - (b + 1) * cellH, Math.ceil(cellW), Math.ceil(cellH));
    }
  }
}

/** points: [[L, R], …] */
export function drawVectorscope(canvas, points) {
  const { ctx, w, h } = prepareCanvas(canvas);
  const cx = w / 2, cy = h / 2;
  const r = Math.min(w, h) * 0.42;
  ctx.strokeStyle = COLORS.grid;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r); ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy); ctx.stroke();
  ctx.strokeStyle = COLORS.axis;
  ctx.beginPath();
  for (const [l, rr] of points || []) {
    const x = cx + ((l - rr) * 0.707) * r * 1.2;
    const y = cy - ((l + rr) * 0.707) * r * 1.2;
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.6, y + 0.6);
  }
  ctx.strokeStyle = COLORS.amber;
  ctx.globalAlpha = 0.55;
  ctx.stroke();
  ctx.globalAlpha = 1;
  if (!points || !points.length) {
    ctx.fillStyle = COLORS.text;
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText('Analyze the mix', cx - 42, cy + 4);
  }
}

export function drawCorrelation(canvas, value) {
  const { ctx, w, h } = prepareCanvas(canvas);
  const margin = 14;
  const y = h / 2;
  ctx.strokeStyle = COLORS.grid;
  ctx.beginPath(); ctx.moveTo(margin, y); ctx.lineTo(w - margin, y); ctx.stroke();
  for (const mark of [-1, 0, 1]) {
    const x = margin + ((w - margin * 2) * (mark + 1)) / 2;
    ctx.beginPath(); ctx.moveTo(x, y - 8); ctx.lineTo(x, y + 8); ctx.stroke();
    ctx.fillStyle = COLORS.text;
    ctx.font = '9px ui-monospace, monospace';
    ctx.fillText(String(mark), x - 5, h - 3);
  }
  if (!Number.isFinite(value)) return;
  const x = margin + (w - margin * 2) * ((Math.max(-1, Math.min(1, value)) + 1) / 2);
  ctx.fillStyle = value < 0 ? COLORS.red : value > 0.6 ? COLORS.green : COLORS.amber;
  ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = COLORS.text;
  ctx.font = '10px ui-monospace, monospace';
  ctx.fillText(value.toFixed(2), Math.min(w - 34, Math.max(2, x - 12)), y - 14);
}

/** history: [{t, lufs}], draws short-term loudness over time. */
export function drawLoudnessHistory(canvas, history, range = 0) {
  const { ctx, w, h } = prepareCanvas(canvas);
  const left = 32, right = 8, top = 8, bottom = 18;
  ctx.strokeStyle = COLORS.grid;
  for (let dbv = -40; dbv <= 0; dbv += 10) {
    const y = top + (h - top - bottom) * ((0 - dbv) / 45);
    ctx.beginPath(); ctx.moveTo(left, y + 0.5); ctx.lineTo(w - right, y + 0.5); ctx.stroke();
    ctx.fillStyle = COLORS.text;
    ctx.font = '9px ui-monospace, monospace';
    ctx.fillText(String(dbv), 4, y + 3);
  }
  if (!history || !history.length) {
    ctx.fillStyle = COLORS.text;
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText('Analyze the mix to see loudness over time', left + 8, h / 2);
    return;
  }
  const maxT = history[history.length - 1].t || 1;
  const yFor = (lufs) => top + (h - top - bottom) * ((0 - Math.max(-45, Math.min(0, lufs))) / 45);
  ctx.beginPath();
  history.forEach((point, i) => {
    const x = left + ((w - left - right) * point.t) / maxT;
    const y = yFor(point.lufs);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = COLORS.amber;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  const fill = ctx.createLinearGradient(0, top, 0, h - bottom);
  fill.addColorStop(0, 'rgba(227,164,85,0.28)');
  fill.addColorStop(1, 'rgba(227,164,85,0.02)');
  ctx.lineTo(left + (w - left - right), h - bottom);
  ctx.lineTo(left, h - bottom);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (range > 0) {
    ctx.fillStyle = COLORS.text;
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillText(`LRA ${range.toFixed(1)} LU`, w - right - 76, top + 10);
  }
}

/** Converts an analyser's linear FFT bins into the 64 log bands. */
export function bandsFromAnalyser(analyser, sampleRate, bands = 64) {
  const binCount = analyser.frequencyBinCount;
  const data = new Float32Array(binCount);
  analyser.getFloatFrequencyData(data);
  const out = new Float32Array(bands);
  const binHz = sampleRate / (binCount * 2);
  for (let b = 0; b < bands; b++) {
    const fromHz = 20 * Math.pow(1000, b / bands);
    const toHz = 20 * Math.pow(1000, (b + 1) / bands);
    const from = Math.max(0, Math.floor(fromHz / binHz));
    const to = Math.max(from + 1, Math.min(binCount, Math.ceil(toHz / binHz)));
    let max = -140;
    for (let k = from; k < to; k++) if (data[k] > max) max = data[k];
    out[b] = Math.pow(10, max / 20);
  }
  return out;
}

/** Draws a stereo scope from the two analysers (live). */
export function liveScopePoints(analyserL, analyserR, count = 700) {
  const size = Math.min(2048, analyserL.fftSize);
  const l = new Float32Array(size), r = new Float32Array(size);
  analyserL.getFloatTimeDomainData(l);
  analyserR.getFloatTimeDomainData(r);
  const points = [];
  const step = Math.max(1, Math.floor(size / count));
  for (let i = 0; i < size; i += step) points.push([l[i], r[i]]);
  return points;
}


/** Stereo balance meter (PAZ-style): value in dB, negative = left, positive = right. */
export function drawBalance(canvas, balanceDb) {
  const { ctx, w, h } = prepareCanvas(canvas);
  const cx = w / 2;
  const mid = h / 2;
  ctx.strokeStyle = COLORS.grid;
  ctx.beginPath(); ctx.moveTo(cx, 4); ctx.lineTo(cx, h - 4); ctx.stroke();
  for (let i = -3; i <= 3; i++) {
    const x = cx + (i / 3) * (w / 2 - 10);
    ctx.beginPath(); ctx.moveTo(x, mid - 4); ctx.lineTo(x, mid + 4); ctx.stroke();
  }
  ctx.fillStyle = COLORS.text;
  ctx.font = '9px ui-monospace, monospace';
  ctx.fillText('L', 6, h - 4);
  ctx.fillText('R', w - 14, h - 4);
  if (!Number.isFinite(balanceDb)) return;
  const clamped = Math.max(-12, Math.min(12, balanceDb));
  const x = cx + (clamped / 12) * (w / 2 - 14);
  const grad = ctx.createLinearGradient(0, mid, w, mid);
  grad.addColorStop(0, 'rgba(111,197,201,0.7)');
  grad.addColorStop(0.5, 'rgba(227,164,85,0.7)');
  grad.addColorStop(1, 'rgba(111,197,201,0.7)');
  ctx.fillStyle = grad;
  ctx.fillRect(Math.min(cx, x), mid - 5, Math.abs(x - cx) + 1, 10);
  ctx.fillStyle = COLORS.amber;
  ctx.beginPath(); ctx.moveTo(x, mid - 9); ctx.lineTo(x + 5, mid); ctx.lineTo(x, mid + 9); ctx.lineTo(x - 5, mid); ctx.closePath(); ctx.fill();
}

/** Loudness ladder (LM-2 / WLM style): horizontal bars on a LUFS scale. */
export function drawLoudnessLadder(canvas, rows, options = {}) {
  const { ctx, w, h } = prepareCanvas(canvas);
  const left = 44, right = 46, top = 6;
  const min = options.min ?? -42;
  const max = options.max ?? 0;
  const rowH = Math.max(8, (h - top * 2) / Math.max(1, rows.length));
  const xFor = (v) => left + (w - left - right) * ((Math.max(min, Math.min(max, v)) - min) / (max - min));
  // scale
  ctx.strokeStyle = COLORS.grid;
  ctx.font = '9px ui-monospace, monospace';
  ctx.fillStyle = COLORS.text;
  for (const mark of [-36, -24, -18, -14, -9, -6, -3, 0]) {
    if (mark < min || mark > max) continue;
    const x = xFor(mark);
    ctx.beginPath(); ctx.moveTo(x + 0.5, top); ctx.lineTo(x + 0.5, h - top); ctx.stroke();
    ctx.fillText(String(mark), x - 7, h - 1);
  }
  rows.forEach((row, index) => {
    const y = top + index * rowH + 2;
    const barH = Math.max(4, rowH - 5);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(left, y, w - left - right, barH);
    if (Number.isFinite(row.value)) {
      const zero = xFor(options.zero ?? min);
      const x = xFor(row.value);
      ctx.fillStyle = row.color || COLORS.amber;
      ctx.fillRect(Math.min(zero, x), y, Math.abs(x - zero), barH);
      ctx.fillStyle = COLORS.text;
      ctx.font = '10px ui-monospace, monospace';
      ctx.fillText(row.value.toFixed(1), w - right + 4, y + barH - 1);
    }
    ctx.fillStyle = COLORS.text;
    ctx.font = '9px ui-monospace, monospace';
    ctx.fillText(row.label, 3, y + barH - 1);
  });
}

/** Small LED-style status lamp drawn on a canvas next to a readout. */
export function drawLamp(canvas, ok) {
  const size = 22;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = ok ? '#72d79a' : '#e05a4c';
  ctx.beginPath(); ctx.arc(size / 2, size / 2, 7, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath(); ctx.arc(size / 2 - 2, size / 2 - 2, 2, 0, Math.PI * 2); ctx.fill();
}
