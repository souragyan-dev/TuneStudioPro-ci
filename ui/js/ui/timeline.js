// Arrange view: ruler, grid, track headers, clips and clip editing.
// Layout follows Studio One (track list on the left, one timeline to the right,
// everything reachable with the mouse); the look follows LUNA (warm charcoal).

import { el, clamp, toast, promptDialog, fmtDb, fmtPan } from '../controls.js';
import {
  barTicks, projectEndTicks, TICKS_PER_QUARTER, ticksToSamples, formatBars,
} from '../store.js';
import { mediaRegistry } from '../media.js';
import { createTrackIcon, inferTrackIcon, shade, hexToRgba } from '../icons.js';
import { openTrackStyleMenu } from './trackstyle.js';
import { openTrackContextMenu } from '../contextmenus.js';
import { INSERT_PARAM_DEFS } from '../audio/insertparams.js';
import {
  addClipFromMedia, updateTrack, deleteTrack, splitAtPlayhead, deleteSelectedClips,
  addAutomationPoint, clearAutomation, setAutomationMode,
} from '../actions.js';
import { openAddTrackMenu } from './addtrack.js';

let rowHeightCache = 0;
function rowHeight() {
  if (!rowHeightCache) {
    rowHeightCache = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--row-h')) || 84;
  }
  return rowHeightCache;
}

function drawClipWave(canvas, entry, clip, project, widthPx, heightPx, color = null) {
  if (!canvas || !entry) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = Math.max(8, Math.round(widthPx));
  const cssH = Math.max(8, Math.round(heightPx ?? (rowHeight() - 10)));
  canvas.width = Math.max(1, Math.round(cssW * dpr));
  canvas.height = Math.max(1, Math.round(cssH * dpr));
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const bpm = project.tempo.bpm;
  const sr = project.sampleRate;
  const offsetSamples = ticksToSamples(clip.offsetTicks, bpm, sr);
  const lengthSamples = Math.max(1, ticksToSamples(clip.lengthTicks, bpm, sr));
  const framesPerBucket = Math.max(1, Math.ceil(entry.channels[0].length / (entry.peaks[0].length / 2)));
  const data = entry.peaks[0];
  const buckets = data.length / 2;
  const mid = canvas.height / 2;

  // waveform ink: dark on light clip colours, bright on dark ones (Studio One look)
  let ink = 'rgba(255, 255, 255, 0.82)';
  if (color) {
    const hex = String(color).replace('#', '');
    const r = parseInt(hex.slice(0, 2), 16) || 0;
    const g = parseInt(hex.slice(2, 4), 16) || 0;
    const b = parseInt(hex.slice(4, 6), 16) || 0;
    const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    ink = luminance > 0.52 ? 'rgba(14, 16, 20, 0.78)' : 'rgba(255, 255, 255, 0.86)';
  }
  ctx.fillStyle = ink;
  for (let x = 0; x < canvas.width; x++) {
    const srcSample = offsetSamples + (x / canvas.width) * lengthSamples;
    const bucket = Math.floor(srcSample / framesPerBucket);
    if (bucket < 0 || bucket >= buckets) continue;
    const min = data[bucket * 2];
    const max = data[bucket * 2 + 1];
    const y1 = mid - max * mid * 0.92;
    const y2 = mid - min * mid * 0.92;
    ctx.fillRect(x, y1, 1, Math.max(1, y2 - y1));
  }
}

export function createTimeline({ store, engine, app }) {
  const host = document.getElementById('arrange');
  let pxPerBeat = store.pxPerBeat;
  let pxPerTick = pxPerBeat / TICKS_PER_QUARTER;
  let totalTicks = 0;
  let drag = null;
  let playheadEl = null;
  let snapBadge = null;

  // DOM
  const headersScroll = el('div', { class: 'headers-scroll' });
  const headersInner = el('div', { class: 'headers-inner' });
  headersScroll.append(headersInner);

  const headers = el('div', { class: 'headers' },
    el('div', { class: 'ruler-corner' }),
    headersScroll,
  );

  const rulerInner = el('div', { class: 'ruler-inner' });
  const ruler = el('div', { class: 'ruler' }, rulerInner);

  const gridBg = el('div', { class: 'grid-bg' });
  const lanesHolder = el('div', { class: 'lanes-holder' });
  const lanesContent = el('div', { class: 'lanes-content' }, gridBg, lanesHolder);
  const lanesScroll = el('div', { class: 'lanes-scroll' }, lanesContent);

  const tl = el('div', { class: 'tl' }, ruler, lanesScroll);
  const top = el('div', { class: 'arrange-top' }, headers, tl);

  const editorEl = el('div', { class: 'editor' });
  host.append(top, editorEl);

  // ── geometry helpers ───────────────────────────────────────────────────
  function updatePx() {
    pxPerBeat = store.pxPerBeat;
    pxPerTick = pxPerBeat / TICKS_PER_QUARTER;
  }

  function computeTotalTicks() {
    const project = store.project;
    const bar = barTicks(project);
    let end = projectEndTicks(project);
    if (project.loop.enabled) end = Math.max(end, project.loop.endTicks);
    return Math.max(end + bar * 6, bar * 16);
  }

  // ── inline automation lane (on the track itself) ───────────────────────
  function automationLanesFor(track) {
    const lanes = [
      { key: 'volume', label: 'Volume' },
      { key: 'pan', label: 'Pan' },
      { key: 'send:reverb', label: 'Reverb send' },
    ];
    for (const insert of track.inserts || []) {
      for (const [param, label] of INSERT_PARAM_DEFS[insert.type] || []) {
        lanes.push({ key: `ins:${insert.id}:${param}`, label: `${insert.name} · ${label}` });
      }
    }
    return lanes;
  }

  function automationRange(track, param) {
    if (param === 'volume') return { min: -60, max: 6, base: track.volumeDb ?? 0, format: (v) => `${fmtDb(v)} dB` };
    if (param === 'pan') return { min: -1, max: 1, base: track.pan ?? 0, format: (v) => fmtPan(v) };
    if (param === 'send:reverb') return { min: 0, max: 1, base: track.sends?.reverb ?? 0, format: (v) => `${Math.round(v * 100)}%` };
    if (param.startsWith('ins:')) {
      const rest = param.slice(4);
      const split = rest.lastIndexOf(':');
      const insertId = rest.slice(0, split);
      const name = rest.slice(split + 1);
      const insert = track.inserts?.find((i) => i.id === insertId);
      const def = (INSERT_PARAM_DEFS[insert?.type] || []).find(([p]) => p === name);
      if (def) return { min: def[2], max: def[3], base: insert.params?.[name] ?? def[4], format: def[5] };
    }
    return { min: 0, max: 1, base: 0, format: (v) => String(Math.round(v * 100) / 100) };
  }

  function renderAutomationHeader(track) {
    const currentParam = store.automationLane ? store.automationLane.param : 'volume';
    const lanes = automationLanesFor(track);
    if (!lanes.some((l) => l.key === currentParam)) lanes.push({ key: currentParam, label: currentParam });
    const laneSelect = el('select', {
      class: 'input auto-select', title: 'Automation parameter',
      onchange: (e) => {
        const param = e.target.value;
        if (!track.automation?.[param]) setAutomationMode(store, track.id, param, 'read');
        store.automationLane = { trackId: track.id, param };
        store.emit('automation');
      },
    });
    for (const lane of lanes) {
      const option = el('option', { value: lane.key }, lane.label);
      if (lane.key === currentParam) option.selected = true;
      laneSelect.append(option);
    }
    const modes = [['read', 'Read'], ['touch', 'Touch'], ['latch', 'Latch'], ['write', 'Write'], ['off', 'Off']];
    const modeSelect = el('select', {
      class: 'input auto-mode', title: 'Automation mode',
      onchange: (e) => setAutomationMode(store, track.id, currentParam, e.target.value),
    });
    for (const [value, label] of modes) {
      const option = el('option', { value }, label);
      if ((track.automation?.[currentParam]?.mode || 'read') === value) option.selected = true;
      modeSelect.append(option);
    }
    return el('div', { class: 'auto-head' },
      el('span', { class: 'auto-title' }, 'A'),
      laneSelect,
      modeSelect,
      el('button', {
        class: 'btn sm ghost', title: 'Clear points in this lane',
        onclick: () => clearAutomation(store, track.id, currentParam),
      }, 'Clear'),
      el('button', {
        class: 'btn sm ghost', title: 'Close automation lane',
        onclick: () => { store.automationLane = null; store.emit('automation'); },
      }, '✕'),
    );
  }

  function renderAutomationLane(track, laneWidth) {
    const param = store.automationLane?.param || 'volume';
    const range = automationRange(track, param);
    const existing = track.automation?.[param]?.points || [];
    const height = 64;
    const svgNS = 'http://www.w3.org/2000/svg';
    let points = existing.map((p) => ({ tick: p.tick, value: Math.max(range.min, Math.min(range.max, p.value)) }));
    const inner = el('div', { class: 'auto-inline-inner', style: { width: `${laneWidth}px`, height: `${height}px` } });
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'auto-inline-svg');
    svg.setAttribute('width', String(laneWidth));
    svg.setAttribute('height', String(height));
    const line = document.createElementNS(svgNS, 'polyline');
    line.setAttribute('class', 'auto-inline-line');
    svg.append(line);
    inner.append(svg);
    const yFor = (value) => height - 4 - ((value - range.min) / Math.max(1e-6, range.max - range.min)) * (height - 8);
    const valueFor = (y) => range.min + (1 - Math.max(0, Math.min(height, y)) / height) * (range.max - range.min);
    const handles = [];
    const updateLine = () => {
      const sorted = points.slice().sort((a, b) => a.tick - b.tick);
      line.setAttribute('points', sorted.length
        ? sorted.map((p) => `${p.tick * pxPerTick},${yFor(p.value)}`).join(' ')
        : `${0},${yFor(range.base)} ${laneWidth},${yFor(range.base)}`);
    };
    const redrawLocal = () => {
      updateLine();
      for (const handle of handles) handle.remove();
      handles.length = 0;
      const sorted = points.slice().sort((a, b) => a.tick - b.tick);
      sorted.forEach((point) => {
        const circle = document.createElementNS(svgNS, 'circle');
        circle.setAttribute('class', 'auto-inline-point');
        circle.setAttribute('cx', String(point.tick * pxPerTick));
        circle.setAttribute('cy', String(yFor(point.value)));
        circle.setAttribute('r', '5');
        circle.addEventListener('pointerdown', (event) => {
          event.stopPropagation();
          event.preventDefault();
          const startIndex = points.indexOf(point);
          const rect = inner.getBoundingClientRect();
          try { circle.setPointerCapture(event.pointerId); } catch (error) { /* ignore */ }
          const onMove = (move) => {
            const tick = store.snapTick(Math.max(0, (move.clientX - rect.left) / pxPerTick));
            const value = Math.max(range.min, Math.min(range.max, valueFor(move.clientY - rect.top)));
            points[startIndex] = { tick, value };
            circle.setAttribute('cx', String(tick * pxPerTick));
            circle.setAttribute('cy', String(yFor(value)));
            updateLine();
          };
          const onUp = () => {
            circle.removeEventListener('pointermove', onMove);
            circle.removeEventListener('pointerup', onUp);
            const committed = points.slice().sort((a, b) => a.tick - b.tick);
            store.do('Edit automation', (draft) => {
              const t = draft.tracks.find((x) => x.id === track.id);
              if (!t) return;
              t.automation = t.automation || {};
              if (!t.automation[param]) t.automation[param] = { mode: 'read', points: [] };
              t.automation[param].points = committed;
              if (t.automation[param].mode === 'off') t.automation[param].mode = 'read';
            });
          };
          circle.addEventListener('pointermove', onMove);
          circle.addEventListener('pointerup', onUp);
        });
        circle.addEventListener('dblclick', (event) => {
          event.stopPropagation();
          const sortedPoints = points.slice().sort((a, b) => a.tick - b.tick);
          const removeIndex = sortedPoints.indexOf(point);
          points.splice(removeIndex, 1);
          store.do('Remove automation point', (draft) => {
            const t = draft.tracks.find((x) => x.id === track.id);
            const lane = t?.automation?.[param];
            if (!lane) return;
            lane.points = points.slice().sort((a, b) => a.tick - b.tick);
          });
        });
        svg.append(circle);
        handles.push(circle);
      });
    };
    inner.addEventListener('pointerdown', (event) => {
      if (event.target.closest('.auto-inline-point')) return;
      const rect = inner.getBoundingClientRect();
      const tick = store.snapTick(Math.max(0, (event.clientX - rect.left) / pxPerTick));
      const value = Math.max(range.min, Math.min(range.max, valueFor(event.clientY - rect.top)));
      addAutomationPoint(store, track.id, param, tick, value);
      points.push({ tick, value });
      redrawLocal();
      event.stopPropagation();
    });
    redrawLocal();
    const lane = el('div', {
      class: 'lane auto-inline', dataset: { trackId: track.id, automation: param },
      title: 'Automation lane — click to add a point, drag points, double-click to remove',
    }, inner);
    return lane;
  }

  // ── rendering ──────────────────────────────────────────────────────────
  function renderHeaders(project) {
    headersInner.replaceChildren();
    project.tracks.forEach((track, index) => {
      const selected = store.isTrackSelected(track.id);
      const thumbs = [
        ['M', 'mute', track.mute, () => updateTrack(store, track.id, { mute: !track.mute }, track.mute ? 'Unmute' : 'Mute')],
        ['S', 'solo', track.solo, () => updateTrack(store, track.id, { solo: !track.solo }, track.solo ? 'Unsolo' : 'Solo')],
        ['●', 'rec', track.armed, () => updateTrack(store, track.id, { armed: !track.armed }, 'Arm track')],
        ['A', 'auto', store.automationLane?.trackId === track.id, () => app.toggleAutomation?.()],
      ];
      const colorBtn = el('button', {
        class: 'th-color', title: 'Track color — click to choose', style: { background: track.color },
        onclick: (e) => { e.stopPropagation(); openTrackStyleMenu({ store, trackId: track.id, anchor: colorBtn, focus: 'color' }); },
      });
      const iconBtn = el('button', {
        class: 'th-icon', title: 'Track icon — click to choose',
        onclick: (e) => { e.stopPropagation(); openTrackStyleMenu({ store, trackId: track.id, anchor: iconBtn, focus: 'icon' }); },
      }, createTrackIcon(track.icon || inferTrackIcon(track), track.color, 30));
      const kindTag = track.kind === 'instrument' ? ' · INST'
        : track.kind === 'group' ? ' · FOLDER'
          : track.kind === 'bus' ? ' · BUS'
            : track.kind === 'fx' ? ' · FX'
              : track.kind === 'vca' ? ' · VCA' : '';
      const head = el('div', {
        class: `track-head${selected ? ' selected' : ''} kind-${track.kind || 'audio'}`,
        dataset: { trackId: track.id },
        style: { '--track-tint': hexToRgba(track.color, 0.09), '--track-tint-strong': hexToRgba(track.color, 0.2) },
        onclick: (event) => store.selectTrack(track.id, event.metaKey || event.ctrlKey || event.shiftKey),
        oncontextmenu: (event) => {
          event.preventDefault();
          event.stopPropagation();
          openTrackContextMenu({ store, app, trackId: track.id, x: event.clientX, y: event.clientY });
        },
      },
      colorBtn,
      el('div', { class: 'th-top' },
        el('span', { class: 'th-index' }, String(index + 1)),
        iconBtn,
        el('span', {
          class: 'th-name', title: `${track.name} — ${fmtDb(track.volumeDb)} dB, pan ${fmtPan(track.pan)}`,
          ondblclick: (e) => {
            e.stopPropagation();
            promptDialog('Rename track', 'Track name', track.name, (value) => {
              if (value.trim()) updateTrack(store, track.id, { name: value.trim() }, 'Rename track');
            });
          },
        }, track.name),
      ),
      el('div', { class: 'th-meta' },
        `${fmtDb(track.volumeDb)} dB · ${fmtPan(track.pan)}${kindTag}`),
      el('div', { class: 'th-btns' },
        thumbs.map(([label, kind, on, fn]) => el('button', {
          class: `th-btn ${kind}${on ? ' on' : ''}`,
          title: kind === 'mute' ? 'Mute' : kind === 'solo' ? 'Solo' : kind === 'auto' ? 'Automation lane on this track' : 'Arm for recording',
          onclick: (e) => { e.stopPropagation(); fn(); },
        }, label)),
      ));
      headersInner.append(head);
      if (store.automationLane?.trackId === track.id) headersInner.append(renderAutomationHeader(track));
    });

    const addTrackBtn = el('button', { class: 'btn sm add-track-btn', style: { width: '100%' }, title: 'Add a track — audio, instrument, folder bus, bus, FX or VCA' }, '+ Add track');
    addTrackBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      openAddTrackMenu({ store, anchor: addTrackBtn });
    });
    headersInner.append(el('div', { style: { padding: '8px' } }, addTrackBtn));
  }

  function renderRuler(project) {
    rulerInner.replaceChildren();
    const bar = barTicks(project);
    const beat = TICKS_PER_QUARTER;
    const markEvery = pxPerBeat >= 16 ? beat : bar;

    for (let tick = 0; tick <= totalTicks; tick += markEvery) {
      const isBar = tick % bar === 0;
      if (!isBar && pxPerBeat < 16) continue;
      const mark = el('div', { class: `ruler-mark${isBar ? ' bar' : ' beat'}`, style: { left: `${tick * pxPerTick}px` } });
      if (isBar) mark.append(el('span', {}, String(Math.round(tick / bar) + 1)));
      rulerInner.append(mark);
    }

    if (project.loop.enabled) {
      const left = project.loop.startTicks * pxPerTick;
      const width = Math.max(2, (project.loop.endTicks - project.loop.startTicks) * pxPerTick);
      rulerInner.append(el('div', { class: 'loop-band', style: { left: `${left}px`, width: `${width}px` } }));
    }

    for (const chord of project.chords || []) {
      const x = chord.tick * pxPerTick;
      if (x < 0 || x > totalTicks * pxPerTick) continue;
      rulerInner.append(el('div', { class: 'ruler-chord', style: { left: `${x}px` } }, chord.name));
    }
    rulerInner.style.width = `${totalTicks * pxPerTick}px`;
  }

  function renderGrid(project) {
    const bar = barTicks(project) * pxPerTick;
    const beat = TICKS_PER_QUARTER * pxPerTick;
    const sub = (TICKS_PER_QUARTER / 4) * pxPerTick;
    gridBg.className = 'grid-bg';
    if (pxPerBeat >= 48) gridBg.classList.add('sub');
    else if (pxPerBeat >= 14) gridBg.classList.add('beat');

    if (gridBg.classList.contains('sub')) {
      gridBg.style.backgroundSize = `${bar}px 100%, ${beat}px 100%, ${sub}px 100%`;
    } else if (gridBg.classList.contains('beat')) {
      gridBg.style.backgroundSize = `${bar}px 100%, ${beat}px 100%`;
    } else {
      gridBg.style.backgroundSize = `${bar}px 100%`;
    }
  }

  function renderClip(track, clip, project) {
    const width = Math.max(10, clip.lengthTicks * pxPerTick);
    const totalHeight = rowHeight() - 10;
    const laneCount = track.showLanes ? 4 : 1;
    const laneIndex = track.showLanes ? Math.min(3, clip.lane || 0) : 0;
    const height = laneCount > 1 ? totalHeight / laneCount - 2 : totalHeight;
    const selected = store.selection.clipIds.includes(clip.id);
    const node = el('div', {
      class: `clip${selected ? ' selected' : ''}`,
      dataset: { clipId: clip.id, trackId: track.id },
      style: {
        left: `${clip.startTicks * pxPerTick}px`,
        width: `${width}px`,
        top: `${4 + laneIndex * (totalHeight / laneCount)}px`,
        height: `${height}px`,
        '--clip-color': track.color,
      },
    });
    const entry = mediaRegistry.get(clip.source);
    const canvas = el('canvas');
    drawClipWave(canvas, entry, clip, project, width, height, track.color);
    node.append(canvas, el('div', { class: 'clip-name' }, clip.name));

    const gainTop = clamp(height * (1 - Math.min(1, (clip.gain ?? 1) / 2)), 2, height - 2);
    node.append(el('div', { class: 'clip-trim left', dataset: { handle: 'trim-l' }, title: 'Trim start' }));
    node.append(el('div', { class: 'clip-trim right', dataset: { handle: 'trim-r' }, title: 'Trim end' }));
    node.append(el('div', { class: 'gain-line', dataset: { handle: 'gain' }, style: { top: `${gainTop}px` }, title: `Clip gain ${fmtDb(20 * Math.log10(clip.gain || 1))} dB` }));
    node.append(el('div', {
      class: 'fade-handle left', dataset: { handle: 'fade-l' },
      style: { left: `${Math.min(width - 12, clip.fadeInTicks * pxPerTick)}px` }, title: 'Fade in',
    }));
    node.append(el('div', {
      class: 'fade-handle right', dataset: { handle: 'fade-r' },
      style: { right: `${Math.min(width - 12, clip.fadeOutTicks * pxPerTick)}px` }, title: 'Fade out',
    }));
    return node;
  }

  function renderLanes(project) {
    lanesHolder.replaceChildren();
    const width = totalTicks * pxPerTick;
    lanesContent.style.width = `${width}px`;
    lanesContent.style.height = `${Math.max(project.tracks.length * rowHeight() + 120, 200)}px`;
    gridBg.style.height = '100%';
    lanesHolder.style.position = 'relative';
    lanesHolder.style.height = `${project.tracks.length * rowHeight()}px`;

    for (const track of project.tracks) {
      const selected = store.isTrackSelected(track.id);
      const lane = el('div', { class: `lane${selected ? ' selected' : ''} lane-${track.kind || 'audio'}`, dataset: { trackId: track.id } });
      if (track.showLanes) {
        for (let i = 1; i < 4; i++) {
          lane.append(el('div', { class: 'take-lane', style: { top: `${4 + (i * (rowHeight() - 10)) / 4}px` } }));
        }
      }
      for (const clip of track.clips) lane.append(renderClip(track, clip, project));
      lanesHolder.append(lane);
      if (store.automationLane?.trackId === track.id) {
        lanesHolder.append(renderAutomationLane(track, totalTicks * pxPerTick));
      }
    }

    if (playheadEl) playheadEl.remove();
    playheadEl = el('div', { class: 'playhead' });
    lanesContent.append(playheadEl);
    positionPlayhead(performance.now());
  }

  function rerender() {
    updatePx();
    const project = store.project;
    totalTicks = computeTotalTicks();
    renderHeaders(project);
    renderRuler(project);
    renderGrid(project);
    renderLanes(project);
  }

  function positionPlayhead(now) {
    if (!playheadEl) return;
    const project = store.project;
    const sample = engine.positionEstimate(now);
    const ticks = (sample * project.tempo.bpm * TICKS_PER_QUARTER) / (project.sampleRate * 60);
    const x = ticks * pxPerTick;
    playheadEl.style.left = `${x}px`;
    if (store.transport.playing) {
      const viewLeft = lanesScroll.scrollLeft;
      const viewRight = viewLeft + lanesScroll.clientWidth;
      if (x > viewRight - 40) lanesScroll.scrollLeft = x - 40;
      else if (x < viewLeft) lanesScroll.scrollLeft = Math.max(0, x - 20);
    }
  }

  // ── interactions ───────────────────────────────────────────────────────
  lanesHolder.addEventListener('pointerdown', (event) => {
    const clipEl = event.target.closest('.clip');
    if (!clipEl) {
      const lane = event.target.closest('.lane');
      if (lane) {
        store.selectTrack(lane.dataset.trackId);
        store.clearSelection();
      }
      return;
    }
    const clipId = clipEl.dataset.clipId;
    const found = store.findClip(clipId);
    if (!found) return;

    const handle = event.target.dataset.handle || 'body';
    if (handle !== 'body') {
      if (!store.selection.clipIds.includes(clipId)) store.selectClips([clipId]);
    } else if (event.shiftKey) {
      store.selectClips([clipId], true);
    } else if (!store.selection.clipIds.includes(clipId)) {
      store.selectClips([clipId]);
    }

    event.preventDefault();
    try { clipEl.setPointerCapture(event.pointerId); } catch (error) { /* synthetic events have no active pointer */ }
    drag = {
      mode: handle === 'trim-l' ? 'trimL' : handle === 'trim-r' ? 'trimR'
        : handle === 'fade-l' ? 'fadeIn' : handle === 'fade-r' ? 'fadeOut'
          : handle === 'gain' ? 'gain' : 'move',
      clipId,
      origin: { ...found.clip },
      startX: event.clientX,
      startY: event.clientY,
      clipHeight: clipEl.clientHeight,
      preview: null,
    };
  });

  lanesHolder.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    const dTicks = dx / pxPerTick;
    const o = drag.origin;
    const node = lanesHolder.querySelector(`.clip[data-clip-id="${drag.clipId}"]`);
    if (!node) return;
    const minLen = Math.max(60, store.snapTicks() || 60);
    const end = o.startTicks + o.lengthTicks;

    if (drag.mode === 'move') {
      const newStart = store.snapTick(o.startTicks + dTicks);
      node.style.left = `${newStart * pxPerTick}px`;
      drag.preview = { startTicks: newStart };
    } else if (drag.mode === 'trimL') {
      let newStart = store.snapTick(o.startTicks + dTicks);
      newStart = Math.max(0, Math.min(newStart, end - minLen));
      newStart = Math.max(newStart, o.startTicks - o.offsetTicks);
      const delta = newStart - o.startTicks;
      drag.preview = { startTicks: newStart, lengthTicks: o.lengthTicks - delta, offsetTicks: o.offsetTicks + delta };
      node.style.left = `${newStart * pxPerTick}px`;
      node.style.width = `${Math.max(10, drag.preview.lengthTicks * pxPerTick)}px`;
    } else if (drag.mode === 'trimR') {
      let newEnd = store.snapTick(end + dTicks);
      newEnd = Math.max(o.startTicks + minLen, newEnd);
      drag.preview = { lengthTicks: newEnd - o.startTicks };
      node.style.width = `${Math.max(10, drag.preview.lengthTicks * pxPerTick)}px`;
    } else if (drag.mode === 'gain') {
      const factor = Math.pow(2, -dy / 70);
      const gain = clamp(o.gain * factor, 0, 4);
      drag.preview = { gain };
      const top = clamp(drag.clipHeight * (1 - Math.min(1, gain / 2)), 2, drag.clipHeight - 2);
      const line = node.querySelector('.gain-line');
      if (line) line.style.top = `${top}px`;
    } else if (drag.mode === 'fadeIn') {
      const maxFade = Math.max(0, o.lengthTicks - o.fadeOutTicks - 30);
      const fadeIn = clamp(store.snapTick(Math.max(0, o.fadeInTicks + dTicks)), 0, maxFade);
      drag.preview = { fadeInTicks: fadeIn };
      const handle = node.querySelector('.fade-handle.left');
      if (handle) handle.style.left = `${Math.min(node.clientWidth - 12, fadeIn * pxPerTick)}px`;
    } else if (drag.mode === 'fadeOut') {
      const maxFade = Math.max(0, o.lengthTicks - o.fadeInTicks - 30);
      const fadeOut = clamp(store.snapTick(Math.max(0, o.fadeOutTicks - dTicks)), 0, maxFade);
      drag.preview = { fadeOutTicks: fadeOut };
      const handle = node.querySelector('.fade-handle.right');
      if (handle) handle.style.right = `${Math.min(node.clientWidth - 12, fadeOut * pxPerTick)}px`;
    }
  });

  function endDrag() {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (!d.preview) return;
    const labels = {
      move: 'Move clip', trimL: 'Trim clip start', trimR: 'Trim clip end',
      gain: 'Clip gain', fadeIn: 'Fade in', fadeOut: 'Fade out',
    };
    const patch = d.preview;
    store.do(labels[d.mode] || 'Edit clip', (draft) => {
      for (const track of draft.tracks) {
        const clip = track.clips.find((c) => c.id === d.clipId);
        if (clip) {
          Object.assign(clip, patch);
          if (clip.fadeInTicks + clip.fadeOutTicks > clip.lengthTicks) {
            clip.fadeOutTicks = Math.max(0, clip.lengthTicks - clip.fadeInTicks);
          }
          break;
        }
      }
    });
  }
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  // ruler: seek
  let rulerDrag = false;
  function rulerSeek(event) {
    const rect = ruler.getBoundingClientRect();
    const x = event.clientX - rect.left + lanesScroll.scrollLeft;
    const ticks = Math.max(0, x / pxPerTick);
    engine.seekTicks(store.snapTick(ticks));
  }
  ruler.addEventListener('pointerdown', (event) => {
    rulerDrag = true;
    try { ruler.setPointerCapture(event.pointerId); } catch (error) { /* synthetic events */ }
    rulerSeek(event);
  });
  ruler.addEventListener('pointermove', (event) => { if (rulerDrag) rulerSeek(event); });
  ruler.addEventListener('pointerup', () => { rulerDrag = false; });

  lanesScroll.addEventListener('scroll', () => {
    headersInner.style.transform = `translateY(${-lanesScroll.scrollTop}px)`;
    rulerInner.style.transform = `translateX(${-lanesScroll.scrollLeft}px)`;
  });
  headersScroll.addEventListener('wheel', (event) => {
    lanesScroll.scrollTop += event.deltaY;
  }, { passive: true });

  tl.addEventListener('wheel', (event) => {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      store.pxPerBeat = clamp(store.pxPerBeat * (event.deltaY < 0 ? 1.12 : 0.9), 6, 200);
      rerender();
    }
  }, { passive: false });

  // ── events ─────────────────────────────────────────────────────────────
  function updateSelection() {
    for (const node of lanesHolder.querySelectorAll('.clip')) {
      node.classList.toggle('selected', store.selection.clipIds.includes(node.dataset.clipId));
    }
    for (const node of lanesHolder.querySelectorAll('.lane')) {
      node.classList.toggle('selected', store.isTrackSelected(node.dataset.trackId));
    }
    for (const node of headersInner.querySelectorAll('.track-head')) {
      node.classList.toggle('selected', store.isTrackSelected(node.dataset.trackId));
    }
  }

  store.on('project', rerender);
  store.on('selection', updateSelection);
  store.on('view', () => rerender());
  store.on('automation', () => rerender());
  lanesHolder.addEventListener('contextmenu', (event) => {
    const lane = event.target.closest('.lane');
    if (!lane) return;
    event.preventDefault();
    openTrackContextMenu({ store, app, trackId: lane.dataset.trackId, x: event.clientX, y: event.clientY });
  });

  function handleMediaDrop(entry, clientX, clientY) {
    const rect = lanesScroll.getBoundingClientRect();
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom + 120) {
      toast('Drop audio onto a track in the timeline');
      return;
    }
    const lane = document.elementFromPoint(clientX, clientY)?.closest('.lane');
    const contentX = clientX - rect.left + lanesScroll.scrollLeft;
    const tick = store.snapTick(Math.max(0, contentX / pxPerTick));
    addClipFromMedia(store, { mediaId: entry.id, trackId: lane ? lane.dataset.trackId : null, startTicks: tick });
    toast(`${entry.name} → ${lane ? 'track' : 'new track'}`);
  }

  function tick(now) {
    positionPlayhead(now);
  }

  rerender();

  return {
    tick,
    rerender,
    handleMediaDrop,
    editorEl,
    zoom(direction) {
      store.pxPerBeat = clamp(store.pxPerBeat * (direction > 0 ? 1.15 : 1 / 1.15), 6, 200);
      rerender();
    },
    zoomToFit() {
      const project = store.project;
      const end = Math.max(projectEndTicks(project), barTicks(project) * 4);
      const width = Math.max(240, (lanesScroll.clientWidth || window.innerWidth - 340) - 24);
      store.pxPerBeat = clamp(width / Math.max(1, end / TICKS_PER_QUARTER), 4, 200);
      rerender();
    },
  };
}
