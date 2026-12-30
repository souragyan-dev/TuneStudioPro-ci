// Post-production tools: SMPTE timecode, picture (video) follow and ADR cue sheets.
// Everything runs on the device — no upload, no cloud service.

import { el, toast } from './controls.js';
import { newId, TICKS_PER_QUARTER } from './store.js';

export const SMPTE_RATES = [23.976, 24, 25, 29.97, 30];

export function formatSmpte(seconds, fps = 25) {
  const safeFps = SMPTE_RATES.includes(Number(fps)) ? Number(fps) : 25;
  const total = Math.max(0, Number(seconds) || 0);
  const wholeFrames = Math.floor(total * safeFps + 1e-6);
  const framesPerSecond = Math.round(safeFps);
  const frames = wholeFrames % framesPerSecond;
  const totalSeconds = Math.floor(wholeFrames / framesPerSecond);
  const s = totalSeconds % 60;
  const m = Math.floor(totalSeconds / 60) % 60;
  const h = Math.floor(totalSeconds / 3600);
  const pad = (value) => String(value).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}:${pad(frames)}`;
}

// ── ADR cue sheet (stored in the project) ────────────────────────────────
export function addAdrCue(store, fields = {}) {
  const cue = {
    id: newId('adr'),
    name: fields.name || `Cue ${(store.project.adr || []).length + 1}`,
    text: fields.text || '',
    startTicks: Math.max(0, Math.round(fields.startTicks ?? store.positionTicks())),
    endTicks: Math.max(0, Math.round(fields.endTicks ?? (store.positionTicks() + 4 * TICKS_PER_QUARTER))),
    done: false,
  };
  store.do('Add ADR cue', (draft) => {
    if (!Array.isArray(draft.adr)) draft.adr = [];
    draft.adr.push(cue);
  });
  return cue;
}

export function updateAdrCue(store, id, patch) {
  store.do('Edit ADR cue', (draft) => {
    const cue = (draft.adr || []).find((c) => c.id === id);
    if (cue) Object.assign(cue, patch);
  });
}

export function removeAdrCue(store, id) {
  store.do('Remove ADR cue', (draft) => {
    draft.adr = (draft.adr || []).filter((c) => c.id !== id);
  });
}

export function seekToCue(store, engine, cue) {
  const seek = engine.seekTicks ? engine.seekTicks(cue.startTicks) : null;
  if (typeof engine.stop === 'function') engine.stop();
  return seek;
}

// ── picture panel (video follows the transport) ──────────────────────────
export function createVideoPanel({ store, engine }) {
  let objectUrl = null;
  const video = el('video', {
    playsinline: true, controls: true,
    style: { width: '100%', height: 'auto', display: 'block', background: '#000', borderRadius: '6px' },
  });
  const nameLabel = el('span', { class: 'readout dim', style: { flex: '1', textAlign: 'right' } }, 'No picture loaded');
  const offsetInput = el('input', {
    class: 'input', type: 'number', step: '0.01', value: String(store.project.video?.offsetSeconds || 0),
    title: 'Picture offset in seconds (+ means the picture starts later than bar 1)',
    style: { width: '72px' },
    onchange: (e) => {
      const value = Number(e.target.value) || 0;
      store.do('Picture offset', (draft) => {
        draft.video = { ...(draft.video || {}), offsetSeconds: value };
      });
    },
  });
  const fileInput = el('input', {
    type: 'file', accept: 'video/*', style: { display: 'none' },
    onchange: () => {
      const file = fileInput.files[0];
      fileInput.value = '';
      if (file) loadFile(file);
    },
  });

  function loadFile(file) {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(file);
    video.src = objectUrl;
    nameLabel.textContent = `${file.name} · ${(file.size / 1048576).toFixed(1)} MB`;
    store.do('Load picture', (draft) => {
      draft.video = { ...(draft.video || {}), name: file.name, offsetSeconds: draft.video?.offsetSeconds || 0 };
    });
    toast(`Picture loaded: ${file.name}`);
  }

  const panel = el('div', {
    class: 'video-panel',
    style: {
      position: 'fixed', right: '10px', bottom: '64px', width: 'min(340px, calc(100vw - 20px))',
      zIndex: '60', background: '#15171b', border: '1px solid var(--line)', borderRadius: '10px',
      padding: '8px', boxShadow: '0 12px 30px rgba(0,0,0,0.5)', display: 'none',
    },
  },
  el('div', { class: 'insp-row', style: { marginBottom: '6px' } },
    el('span', { class: 'mini-label' }, 'Picture'),
    nameLabel,
    el('button', { class: 'btn sm', onclick: () => fileInput.click() }, 'Load'),
    el('button', { class: 'btn sm ghost', onclick: () => { panel.style.display = 'none'; video.pause(); } }, '✕'),
  ),
  video,
  el('div', { class: 'insp-row', style: { marginTop: '6px', gap: '6px' } },
    el('span', { class: 'mini-label' }, 'Offset (s)'),
    offsetInput,
    el('span', { class: 'hint-text', style: { flex: '1' } }, 'Space = play, picture follows the transport'),
  ),
  fileInput);
  document.body.append(panel);

  // Follow the transport at ~15 Hz while the panel is open.
  setInterval(() => {
    if (panel.style.display === 'none' || !video.src || video.readyState < 1) return;
    const project = store.project;
    const sample = engine.positionEstimate(performance.now());
    const seconds = sample / project.sampleRate + (project.video?.offsetSeconds || 0);
    const playing = store.transport.playing;
    const target = Math.max(0, seconds);
    if (playing) {
      if (Math.abs(video.currentTime - target) > 0.25) video.currentTime = target;
      if (video.paused) { const p = video.play(); if (p && p.catch) p.catch(() => {}); }
    } else if (!video.paused) {
      video.pause();
    }
  }, 66);

  return {
    toggle() { panel.style.display = panel.style.display === 'none' ? 'block' : 'none'; },
    open() { panel.style.display = 'block'; },
    loadFile,
    element: panel,
  };
}
