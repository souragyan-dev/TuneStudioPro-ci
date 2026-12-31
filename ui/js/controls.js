// Small DOM + control toolkit (buttons, knobs, faders, meters, dialogs).

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'style' && typeof value === 'object') {
      for (const [styleKey, styleValue] of Object.entries(value)) {
        if (styleValue === null || styleValue === undefined) continue;
        if (styleKey.startsWith('--')) node.style.setProperty(styleKey, String(styleValue));
        else node.style[styleKey] = styleValue;
      }
    }
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'text') node.textContent = value;
    else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined) continue;
    node.setAttribute(key, value);
  }
  return node;
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const round = (v, digits = 2) => Math.round(v * 10 ** digits) / 10 ** digits;

export function fmtDb(db) {
  if (db <= -100) return '-inf';
  const v = round(db, 1);
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
}

export function fmtPan(pan) {
  const p = Math.round(pan * 100);
  if (p === 0) return 'C';
  return p < 0 ? `L${Math.abs(p)}` : `R${p}`;
}

// ── knob ─────────────────────────────────────────────────────────────────
function polar(cx, cy, r, angleDeg) {
  const a = ((angleDeg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

function arcPath(cx, cy, r, from, to) {
  if (Math.abs(to - from) < 0.01) return '';
  const [x1, y1] = polar(cx, cy, r, from);
  const [x2, y2] = polar(cx, cy, r, to);
  const large = Math.abs(to - from) > 180 ? 1 : 0;
  const sweep = to > from ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} ${sweep} ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

/**
 * Rotary control. opts: { value, min, max, defaultValue, bipolar, size, small,
 *   format(v), onInput(v), onCommit(v) }
 */
export function makeKnob(opts) {
  const {
    min = 0, max = 1, defaultValue = 0, bipolar = false, small = false,
    format = (v) => round(v, 2), onInput = () => {}, onCommit = () => {},
  } = opts;
  let value = clamp(opts.value ?? defaultValue, min, max);

  const R = 15;
  const C = 20;
  const START = -135;
  const END = 135;
  const range = max - min;

  const root = el('div', { class: `knob${small ? ' small' : ''}${bipolar ? ' bipolar' : ''}` });
  const s = svg('svg', { viewBox: '0 0 40 40' });
  const defs = svg('defs');
  const grad = svg('radialGradient', { id: `knobBody${Math.random().toString(36).slice(2)}`, cx: '38%', cy: '28%', r: '80%' });
  grad.append(svg('stop', { offset: '0%', 'stop-color': '#3a3f48' }));
  grad.append(svg('stop', { offset: '55%', 'stop-color': '#22262c' }));
  grad.append(svg('stop', { offset: '100%', 'stop-color': '#14171b' }));
  defs.append(grad);
  s.append(defs);
  s.append(svg('circle', { cx: C, cy: C, r: R + 1.5, fill: `url(#${grad.id})`, stroke: '#0c0e10', 'stroke-width': 1 }));
  const track = svg('path', { class: 'knob-track', fill: 'none', 'stroke-width': 2.6, 'stroke-linecap': 'round', d: arcPath(C, C, R + 3.2, START, END) });
  const fillArc = svg('path', { class: 'knob-fill', fill: 'none', 'stroke-width': 2.6, 'stroke-linecap': 'round' });
  const pointer = svg('line', { class: 'knob-pointer', 'stroke-width': 2 });
  s.append(track, fillArc, pointer);
  root.append(s);

  function angleFor(v) {
    const t = range === 0 ? 0 : (v - min) / range;
    return START + t * (END - START);
  }

  function paint() {
    const a = angleFor(value);
    if (bipolar) {
      const mid = START + ((0 - min) / (range || 1)) * (END - START);
      fillArc.setAttribute('d', a >= mid ? arcPath(C, C, R + 3.2, mid, a) : arcPath(C, C, R + 3.2, a, mid));
    } else {
      fillArc.setAttribute('d', arcPath(C, C, R + 3.2, START, a));
    }
    pointer.setAttribute('x1', polar(C, C, 5, a)[0]);
    pointer.setAttribute('y1', polar(C, C, 5, a)[1]);
    pointer.setAttribute('x2', polar(C, C, R - 1, a)[0]);
    pointer.setAttribute('y2', polar(C, C, R - 1, a)[1]);
    root.title = `${opts.label ? opts.label + ': ' : ''}${format(value)}`;
    root.dataset.value = String(value);
  }

  let drag = null;
  root.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    root.setPointerCapture(e.pointerId);
    drag = { y: e.clientY, x: e.clientX, value, shift: e.shiftKey };
  });
  root.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dy = drag.y - e.clientY;
    const dx = e.clientX - drag.x;
    const delta = (dy + dx * 0.5) * (e.shiftKey ? 0.25 : 1);
    const next = clamp(drag.value + (delta / 160) * range, min, max);
    if (next !== value) {
      value = next;
      paint();
      onInput(value);
    }
  });
  const endDrag = () => {
    if (!drag) return;
    drag = null;
    onCommit(value);
  };
  root.addEventListener('pointerup', endDrag);
  root.addEventListener('pointercancel', endDrag);
  root.addEventListener('dblclick', () => {
    value = clamp(defaultValue, min, max);
    paint();
    onInput(value);
    onCommit(value);
  });

  paint();
  return {
    root,
    get value() { return value; },
    set(v) {
      value = clamp(v, min, max);
      paint();
    },
  };
}

// ── fader ────────────────────────────────────────────────────────────────
/** Vertical fader in dB. opts: { value, min=-60, max=6, onInput, onCommit } */
export function makeFader(opts) {
  const { min = -60, max = 6, onInput = () => {}, onCommit = () => {} } = opts;
  let value = clamp(opts.value ?? 0, min, max);
  const CURVE = 2.2; // console taper: finer resolution around 0 dB, 0 dB sits at ~78% travel

  const root = el('div', { class: 'fader-wrap' });
  const track = el('div', { class: 'fader-track' });
  const cap = el('div', { class: 'fader-cap' });
  root.append(track, cap);

  const frac = (v) => Math.pow(clamp((v - min) / (max - min), 0, 1), CURVE);
  const valueAt = (position) => min + Math.pow(clamp(position, 0, 1), 1 / CURVE) * (max - min);
  function paint() {
    const f = frac(value);
    cap.style.top = `${(1 - f) * 100}%`;
    root.dataset.value = String(value);
  }

  let drag = null;
  root.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    root.setPointerCapture(e.pointerId);
    drag = { y: e.clientY, value };
    moveTo(e);
  });
  function moveTo(e) {
    const rect = root.getBoundingClientRect();
    const usable = rect.height - 18;
    const y = clamp(e.clientY - rect.top - 9, 0, usable);
    const next = valueAt(1 - y / usable);
    if (Math.abs(next - value) > 0.001) {
      value = next;
      paint();
      onInput(value);
    }
  }
  root.addEventListener('pointermove', (e) => { if (drag) moveTo(e); });
  const end = () => { if (!drag) return; drag = null; onCommit(value); };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
  root.addEventListener('dblclick', () => {
    value = 0;
    paint();
    onInput(value);
    onCommit(value);
  });

  paint();
  return {
    root,
    get value() { return value; },
    set(v) { value = clamp(v, min, max); paint(); },
  };
}

// ── meter ────────────────────────────────────────────────────────────────
/** Vertical peak meter drawn on a canvas. */
export class Meter {
  constructor(width = 12, height = 100) {
    this.canvas = el('canvas', { class: 'meter' });
    this.canvas.width = width * 2;
    this.canvas.height = height * 2;
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx = this.canvas.getContext('2d');
    this.peakL = 0;
    this.peakR = 0;
    this.holdL = 0;
    this.holdR = 0;
    this.lastDraw = 0;
    this.clipUntil = 0;
  }

  /** levels: linear peak per side (0..1+). Returns nothing; call every animation frame. */
  draw(levelL, levelR, now) {
    const decay = Math.pow(0.02, (now - (this.lastDraw || now)) / 1000); // ~ time-based decay
    this.lastDraw = now;
    this.peakL = Math.max(levelL, this.peakL * decay);
    this.peakR = Math.max(levelR, this.peakR * decay);
    this.holdL = Math.max(this.peakL, this.holdL - 0.004);
    this.holdR = Math.max(this.peakR, this.holdR - 0.004);
    if (this.peakL >= 0.999 || this.peakR >= 0.999) this.clipUntil = now + 2000;

    const { ctx, canvas } = this;
    const fallbackW = parseFloat(canvas.style.width) || 12;
    const fallbackH = parseFloat(canvas.style.height) || 100;
    const cssW = canvas.clientWidth || fallbackW;
    const cssH = canvas.clientHeight || fallbackH;
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    const W = Math.max(4, Math.round(cssW * dpr));
    const H = Math.max(4, Math.round(cssH * dpr));
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#07090b';
    ctx.fillRect(0, 0, W, H);

    // dBFS calibrated scale: −60 dB (bottom) … 0 dB … +6 dB (top)
    const MIN_DB = -60;
    const MAX_DB = 6;
    const dbOf = (linear) => (linear > 1e-7 ? 20 * Math.log10(linear) : MIN_DB);
    const yOfDb = (db) => H * (1 - Math.max(0, Math.min(1, (db - MIN_DB) / (MAX_DB - MIN_DB))));

    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    for (let db = MIN_DB + 3; db < MAX_DB; db += 3) {
      ctx.fillRect(1, Math.round(yOfDb(db)), W - 2, 1);
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    for (const db of [-48, -36, -24, -18, -12, -6, -3, 0, 3]) {
      const y = Math.round(yOfDb(db));
      const len = Math.min(W - 1, db % 6 === 0 ? 4 : 2);
      ctx.fillRect(0, y, len, 1);
      ctx.fillRect(W - len, y, len, 1);
    }

    const barW = Math.max(1, W / 2 - 2);
    const grad = ctx.createLinearGradient(0, H, 0, 0);
    const addStop = (db, color) => grad.addColorStop(
      Math.max(0, Math.min(1, (db - MIN_DB) / (MAX_DB - MIN_DB))), color,
    );
    addStop(MIN_DB, '#1f5c3c');
    addStop(-30, '#2f8d5c');
    addStop(-18, '#63c07f');
    addStop(-12, '#a8cf6a');
    addStop(-6, '#e3c86a');
    addStop(-3, '#e0894a');
    addStop(0, '#e05a4c');
    addStop(3, '#ff8074');
    addStop(MAX_DB, '#ff9a8f');

    const drawBar = (x, peakLinear, holdLinear) => {
      const yTop = yOfDb(dbOf(peakLinear));
      ctx.fillStyle = grad;
      ctx.fillRect(x, yTop, barW, H - yTop);
      if (holdLinear > 1e-5) {
        const hy = Math.round(yOfDb(dbOf(holdLinear)));
        ctx.fillStyle = holdLinear >= 0.999 ? '#ff8a7c' : '#f1e6d2';
        ctx.fillRect(x, Math.max(0, hy - 2), barW, 2);
      }
    };
    drawBar(1, this.peakL, this.holdL);
    drawBar(W / 2 + 2, this.peakR, this.holdR);

    if (this.clipUntil && now < this.clipUntil) {
      ctx.fillStyle = '#ff5a4a';
      ctx.fillRect(0, 0, W, 3);
    }
  }
}

// ── dialogs and toasts ───────────────────────────────────────────────────
let toastHost = null;
export function toast(message, ms = 2200) {
  if (!toastHost) {
    toastHost = el('div', { class: 'toast-host' });
    document.body.append(toastHost);
  }
  const node = el('div', { class: 'toast', text: message });
  toastHost.append(node);
  setTimeout(() => node.remove(), ms);
}

export function openDialog({ title, body, footer, width }) {
  const root = el('div', { class: 'overlay' });
  const close = () => root.remove();
  const dialog = el('div', { class: 'dialog', style: width ? { width } : undefined },
    el('div', { class: 'dialog-head' },
      el('div', { class: 'dialog-title', text: title }),
      el('button', { class: 'btn sm ghost', onclick: close, text: '✕' }),
    ),
    el('div', { class: 'dialog-body' }, body),
    footer ? el('div', { class: 'dialog-foot' }, footer) : null,
  );
  root.append(dialog);
  root.addEventListener('pointerdown', (e) => { if (e.target === root) close(); });
  document.getElementById('overlay-root').append(root);
  return { root, dialog, close };
}

/** A small text prompt dialog. */
export function promptDialog(title, label, value = '', onOk = () => {}) {
  let input;
  const dlg = openDialog({
    title,
    body: el('div', { class: 'field' },
      el('label', { text: label }),
      input = el('input', { class: 'input', value, onkeydown: (e) => { if (e.key === 'Enter') dlg.close(), onOk(input.value); } }),
    ),
    footer: [
      el('button', { class: 'btn', text: 'Cancel', onclick: () => dlg.close() }),
      el('button', { class: 'btn active', text: 'OK', onclick: () => { dlg.close(); onOk(input.value); } }),
    ],
  });
  setTimeout(() => input.focus(), 30);
  return dlg;
}
