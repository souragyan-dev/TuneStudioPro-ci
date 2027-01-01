// Studio One style Export Mixdown / Export Stems dialogs: full settings
// (resolution, sample rate, channels, range, tail, normalize, dither, file
// name) with real offline rendering through the same mixer as playback.

import { el, openDialog, toast } from '../controls.js';
import { exportMixdown, buildStems, renderMixdownBytes } from '../audio/export.js';
import { createZip, downloadBytes } from '../audio/wav.js';
import { barTicks, projectEndTicks } from '../store.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function safeName(text) {
  return String(text || 'mix').replace(/[^\w\u0600-\u06FF-]+/g, '_');
}

function computeRange(store, rangeMode) {
  const project = store.project;
  if (rangeMode === 'loop' && project.loop?.enabled) {
    return { startTicks: project.loop.startTicks, endTicks: project.loop.endTicks };
  }
  if (rangeMode === 'markers') {
    const markers = (project.markers || []).slice().sort((a, b) => a.tick - b.tick);
    if (markers.length >= 2) return { startTicks: markers[0].tick, endTicks: markers[markers.length - 1].tick };
  }
  if (rangeMode === 'selected') {
    const ids = new Set(store.selection.clipIds || []);
    let start = null;
    let end = null;
    for (const track of project.tracks) {
      for (const clip of track.clips) {
        if (!ids.has(clip.id)) continue;
        start = start === null ? clip.startTicks : Math.min(start, clip.startTicks);
        end = end === null ? clip.startTicks + clip.lengthTicks : Math.max(end, clip.startTicks + clip.lengthTicks);
      }
    }
    if (start !== null && end !== null) return { startTicks: start, endTicks: end };
  }
  if (rangeMode === 'custom') {
    const bar = barTicks(project);
    const fromEl = document.getElementById('ex-from');
    const toEl = document.getElementById('ex-to');
    const from = Math.max(1, Math.round(Number(fromEl?.value) || 1));
    const to = Math.max(from, Math.round(Number(toEl?.value) || Math.round(projectEndTicks(project) / bar) || 1));
    return { startTicks: (from - 1) * bar, endTicks: to * bar };
  }
  return null;
}

function selectRow(label, options, value) {
  const select = el('select', { class: 'input ex-select' });
  for (const [optionValue, optionLabel] of options) {
    const option = el('option', { value: optionValue }, optionLabel);
    if (String(optionValue) === String(value)) option.selected = true;
    select.append(option);
  }
  return { row: el('div', { class: 'ex-row' }, el('span', { class: 'ex-label' }, label), select), select };
}

function buildOptionsPanel({ store, tab, selectedTrackIds }) {
  const project = store.project;
  const hasLoop = !!project.loop?.enabled;
  const markers = project.markers || [];
  const hasSelection = (store.selection.clipIds || []).length > 0;
  const bar = barTicks(project);
  const totalBars = Math.max(1, Math.ceil(projectEndTicks(project) / bar));

  const nameInput = el('input', {
    class: 'input', value: `${safeName(project.name)}_${tab === 'stems' ? 'stems' : 'mix'}`, placeholder: 'File name',
  });
  const resolution = selectRow('Resolution', [
    ['16', '16-bit PCM'], ['24', '24-bit PCM (delivery standard)'], ['32', '32-bit float (mastering)'],
  ], 24);
  const sampleRate = selectRow('Sample rate', [
    [project.sampleRate, `${project.sampleRate} Hz (project)`],
    [44100, '44.1 kHz'], [48000, '48 kHz'], [88200, '88.2 kHz'], [96000, '96 kHz'], [192000, '192 kHz'],
  ], project.sampleRate);
  const channels = selectRow('Channels', [['stereo', 'Stereo'], ['mono', 'Mono (sum)']], 'stereo');
  const range = selectRow('Range', [
    ['all', 'Entire song'],
    ...(hasLoop ? [['loop', 'Loop range']] : []),
    ...(hasSelection ? [['selected', 'Selected clips']] : []),
    ...(markers.length >= 2 ? [['markers', 'Between first and last marker']] : []),
    ['custom', 'Custom bar range'],
  ], 'all');
  const customFrom = el('input', { class: 'input ex-small', id: 'ex-from', type: 'number', min: '1', max: String(totalBars), value: '1' });
  const customTo = el('input', { class: 'input ex-small', id: 'ex-to', type: 'number', min: '1', max: String(totalBars), value: String(totalBars) });
  const customRow = el('div', { class: 'ex-row', style: { display: range.select.value === 'custom' ? '' : 'none' } },
    el('span', { class: 'ex-label' }, 'Bars'), customFrom, el('span', { class: 'ex-hint' }, 'to'), customTo);
  range.select.addEventListener('change', () => { customRow.style.display = range.select.value === 'custom' ? '' : 'none'; });

  const normalize = selectRow('Normalize', [
    ['none', 'None (keep mix level)'],
    ['peak', 'Peak — set true peak to target'],
    ['loudness', 'Loudness — integrated LUFS target'],
  ], 'none');
  const normalizeTarget = el('input', {
    class: 'input ex-small', type: 'number', step: '0.1', value: '-1.0', title: 'Peak dBFS or LUFS target',
  });
  const updateTargetLabel = () => {
    normalizeTarget.step = normalize.select.value === 'loudness' ? '0.5' : '0.1';
    normalizeTarget.value = normalize.select.value === 'loudness' ? '-14.0' : '-1.0';
  };
  normalize.select.addEventListener('change', updateTargetLabel);
  const normalizeRow = el('div', { class: 'ex-row' },
    el('span', { class: 'ex-label' }, 'Target'), normalizeTarget, el('span', { class: 'ex-hint' }, 'dBFS / LUFS'));

  const tail = el('input', { class: 'input ex-small', type: 'number', min: '0', max: '30', step: '0.5', value: '0' });
  const tailRow = el('div', { class: 'ex-row' }, el('span', { class: 'ex-label' }, 'Tail'), tail, el('span', { class: 'ex-hint' }, 'extra seconds (reverb / delay tail)'));
  const ditherCheck = el('input', { type: 'checkbox' });
  const ditherRow = el('label', { class: 'ex-check' }, ditherCheck, 'Apply dither (16 / 24-bit)');
  const includeMaster = el('input', { type: 'checkbox', checked: 'checked' });
  const includeMasterRow = el('label', { class: 'ex-check' }, includeMaster, 'Also include the stereo master mixdown in the ZIP');
  const zipCheck = el('input', { type: 'checkbox', checked: 'checked' });
  const zipRow = el('label', { class: 'ex-check' }, zipCheck, 'Download all stems as one ZIP');

  const panel = el('div', { class: 'ex-panel' },
    el('div', { class: 'ex-section-title' }, 'File'),
    el('div', { class: 'ex-row' }, el('span', { class: 'ex-label' }, 'Name'), nameInput),
    el('div', { class: 'ex-grid' }, resolution.row, sampleRate.row, channels.row),
    el('div', { class: 'ex-section-title' }, 'Range & tail'),
    range.row, customRow,
    tailRow,
    el('div', { class: 'ex-section-title' }, 'Level & mastering'),
    normalize.row, normalizeRow, ditherRow,
    tab === 'stems' ? includeMasterRow : null,
    tab === 'stems' ? zipRow : null,
    el('div', { class: 'ex-summary' },
      `Source: ${project.name} · ${project.sampleRate / 1000} kHz · ${project.tracks.length} tracks · ${totalBars} bars`),
  );

  return {
    panel,
    read() {
      return {
        filename: nameInput.value,
        bitDepth: Number(resolution.select.value),
        sampleRate: Number(sampleRate.select.value),
        channelsMode: channels.select.value,
        range: computeRange(store, range.select.value),
        normalize: normalize.select.value,
        normalizeTarget: Number(normalizeTarget.value),
        tailSeconds: Math.max(0, Number(tail.value) || 0),
        dither: ditherCheck.checked,
        includeMaster: includeMaster.checked,
        zip: zipCheck.checked,
      };
    },
  };
}

export function openExportDialog({ store, app, tab = 'mixdown', selectedTrackIds = null }) {
  let activeTab = tab;
  let selected = new Set(selectedTrackIds || store.project.tracks.filter((t) => t.kind !== 'vca' && !t.mute).map((t) => t.id));
  let result = null;
  const body = el('div');

  const render = () => {
    body.replaceChildren();
    const tabs = el('div', { class: 'sc-tabs' },
      el('button', { class: `sc-tab${activeTab === 'mixdown' ? ' active' : ''}`, onclick: () => { activeTab = 'mixdown'; result = null; render(); } }, 'Export Mixdown'),
      el('button', { class: `sc-tab${activeTab === 'stems' ? ' active' : ''}`, onclick: () => { activeTab = 'stems'; result = null; render(); } }, 'Export Stems'),
      el('span', { style: { flex: '1' } }),
      el('span', { class: 'hint-text' }, 'Offline render · same mixer as playback'),
    );
    const options = buildOptionsPanel({ store, tab: activeTab, selectedTrackIds: selected });
    let tracksPanel = null;
    if (activeTab === 'stems') {
      const list = el('div', { class: 'ex-track-list' });
      for (const track of store.project.tracks) {
        if (track.kind === 'vca') continue;
        const box = el('input', {
          type: 'checkbox', checked: selected.has(track.id) ? 'checked' : undefined,
          onchange: (e) => { if (e.target.checked) selected.add(track.id); else selected.delete(track.id); },
        });
        list.append(el('label', { class: 'ex-track-row' }, box,
          el('span', { class: 'ex-track-name' }, track.name),
          el('span', { class: 'ex-track-kind' }, track.kind === 'instrument' ? 'INST' : track.kind === 'group' ? 'FOLDER' : track.kind === 'bus' ? 'BUS' : track.kind === 'fx' ? 'FX' : '')));
      }
      tracksPanel = el('div', { class: 'ex-tracks' },
        el('div', { class: 'ex-row' },
          el('span', { class: 'ex-section-title', style: { margin: '0', flex: '1' } }, 'Tracks / stems'),
          el('button', { class: 'btn sm', onclick: () => { selected = new Set(store.project.tracks.filter((t) => t.kind !== 'vca').map((t) => t.id)); render(); } }, 'All'),
          el('button', { class: 'btn sm', onclick: () => { selected = new Set(); render(); } }, 'None')),
        list);
    }

    const resultPanel = result ? el('div', { class: 'ex-result' },
      el('div', { class: 'ex-section-title' }, 'Rendered'),
      ...result.files.map((f) => el('div', { class: 'ex-result-row' }, el('span', {}, f.name), el('span', { class: 'ex-hint' }, f.meta || ''))),
      result.report ? el('div', { class: 'ex-summary' }, result.report) : null) : null;

    body.append(tabs, activeTab === 'stems' ? tracksPanel : null, options.panel, resultPanel);
    body._readOptions = options.read;
    body._selected = selected;
  };

  const run = async () => {
    const opts = body._readOptions();
    if (!opts.filename.trim()) { toast('Give the export a file name'); return; }
    const onProgress = (message) => { toast(message); };
    try {
      if (activeTab === 'mixdown') {
        onProgress('Rendering mixdown…');
        await sleep(30);
        const out = await exportMixdown(store, { ...opts, range: opts.range });
        result = {
          files: [{ name: out.filename, meta: `${out.sampleRate} Hz · ${out.bitDepth}-bit · ${out.channels === 1 ? 'mono' : 'stereo'} · ${out.seconds.toFixed(1)}s · ${(out.bytes / 1048576).toFixed(1)} MB` }],
          report: `Integrated ${Number.isFinite(out.lufsI) ? `${out.lufsI.toFixed(1)} LUFS` : '—'} · True peak ${Number.isFinite(out.truePeakDb) ? `${out.truePeakDb.toFixed(2)} dBTP` : '—'}`,
        };
        toast(`Exported ${out.filename}`);
        render();
        return;
      }
      const trackIds = [...body._selected];
      if (!trackIds.length) { toast('Select at least one track for stems'); return; }
      onProgress(`Rendering ${trackIds.length} stems…`);
      await sleep(30);
      const stems = await buildStems(store.project, {
        ...opts,
        range: opts.range,
        trackIds,
      });
      if (!stems.length) { toast('Nothing to render (no audible clips)'); return; }
      const files = stems.map((stem) => ({
        name: `${stem.name}.wav`,
        meta: `${stem.sampleRate} Hz · ${opts.bitDepth}-bit · ${stem.seconds.toFixed(1)}s`,
      }));
      if (opts.includeMaster) {
        onProgress('Rendering master mixdown…');
        const masterName = `${safeName(String(opts.filename || 'master').replace(/_stems$/i, ''))}_master`;
        const masterResult = await renderMixdownBytes(store, { ...opts, filename: masterName, range: opts.range });
        files.push({ name: masterResult.filename, meta: `master · ${masterResult.sampleRate} Hz · ${masterResult.bitDepth}-bit · ${masterResult.seconds.toFixed(1)}s` });
        stems.master = masterResult;
      }
      if (opts.zip) {
        const zipEntries = stems.map((stem) => ({ name: `${stem.name}.wav`, data: stem.bytes }));
        if (stems.master) zipEntries.push({ name: stems.master.filename, data: stems.master.data });
        const zip = createZip(zipEntries);
        const zipName = `${safeName(opts.filename)}.zip`;
        downloadBytes(zip, zipName, 'application/zip');
        files.push({ name: `↳ ${zipName}`, meta: `${zipEntries.length} WAV files` });
        toast(`${stems.length} stems${stems.master ? ' + master' : ''} exported as ${zipName}`);
      } else {
        for (const stem of stems) downloadBytes(stem.bytes, `${stem.name}.wav`, 'audio/wav');
        if (stems.master) downloadBytes(stems.master.data, stems.master.filename, 'audio/wav');
        toast(`${stems.length} stems${stems.master ? ' + master' : ''} exported`);
      }
      result = { files, report: `${stems.length} stems · ${opts.sampleRate} Hz · ${opts.bitDepth}-bit · ${opts.channelsMode}` };
      render();
    } catch (error) {
      toast(error?.message || 'Export failed');
    }
  };

  const dlg = openDialog({
    title: 'Export',
    body,
    width: 'min(780px, 100%)',
    footer: [
      el('button', { class: 'btn', onclick: () => dlg.close() }, 'Close'),
      el('button', { class: 'btn active', onclick: () => run() }, 'Export'),
    ],
  });
  render();
  return dlg;
}
