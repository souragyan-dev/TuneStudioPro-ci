// Offline mixing and rendering: the same block mixer the worklet runs, used for
// mixdowns, stems, cue mixes and the delivery bundle so that what you hear is
// exactly what gets written to disk.

import { Mixer } from './mixer.js';
import { LufsMeter, TruePeak } from './lufs.js';
import { encodeWav, downloadBytes } from './wav.js';
import { ticksToSamples, projectEndTicks } from '../store.js';
import { mediaRegistry } from '../media.js';
import { limitChannels } from './processing.js';

function safeName(text) {
  return (text || 'mix').replace(/[^\w\u0600-\u06FF-]+/g, '_');
}

/** Renders a project to stereo float channels with loudness measurements. */
export async function renderMix(project, options = {}) {
  const { range = null, report = true } = options;
  const sr = project.sampleRate;
  const bpm = project.tempo.bpm;
  const startTick = range ? range.startTicks : 0;
  const endTick = range ? range.endTicks : projectEndTicks(project);
  const startSample = ticksToSamples(startTick, bpm, sr);
  const endSample = ticksToSamples(endTick, bpm, sr);
  const total = Math.max(0, endSample - startSample);

  if (total <= 0) {
    return {
      channels: [new Float32Array(0), new Float32Array(0)],
      sampleRate: sr, seconds: 0, lufsI: -Infinity, truePeakDb: -Infinity,
    };
  }

  const mixer = new Mixer(sr);
  for (const entry of mediaRegistry.values()) mixer.setSource(entry.id, entry.channels);
  mixer.setProject(project, sr);

  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const block = 2048;
  const blockL = new Float32Array(block);
  const blockR = new Float32Array(block);
  const lufs = new LufsMeter(sr);
  const truePeak = new TruePeak(sr);

  for (let pos = 0; pos < total; pos += block) {
    const n = Math.min(block, total - pos);
    const l = n === block ? blockL : blockL.subarray(0, n);
    const r = n === block ? blockR : blockR.subarray(0, n);
    mixer.processBlock(startSample + pos, n, l, r);
    left.set(l, pos);
    right.set(r, pos);
    if (report) {
      lufs.processBlock(l, r, n);
      truePeak.process(l, r, n);
    }
    if (pos % (block * 128) === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }

  let channels = [left, right];
  const truePeakDb = report ? 20 * Math.log10(Math.max(truePeak.consumeMax(), 1e-9)) : null;
  const ceilingDb = Number.isFinite(project.master?.ceilingDb) ? project.master.ceilingDb : -0.3;
  if (project.master?.limiter) {
    channels = limitChannels(channels, ceilingDb);
  }

  return {
    channels,
    sampleRate: sr,
    seconds: total / sr,
    lufsI: report ? lufs.integrated() : null,
    truePeakDb: report && project.master?.limiter ? Math.min(truePeakDb, ceilingDb) : truePeakDb,
  };
}

function resampleChannels(channels, fromRate, toRate) {
  if (!toRate || toRate === fromRate) return channels;
  const ratio = toRate / fromRate;
  return channels.map((src) => {
    const outLen = Math.max(1, Math.round(src.length * ratio));
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const pos = i / ratio;
      const i0 = Math.floor(pos);
      const frac = pos - i0;
      const a = src[Math.min(src.length - 1, i0)];
      const b = src[Math.min(src.length - 1, i0 + 1)];
      out[i] = a + (b - a) * frac;
    }
    return out;
  });
}

function peakOf(channels) {
  let peak = 0;
  for (const data of channels) for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  return peak;
}

/**
 * Applies mixdown/stem output settings: mono fold, normalisation, tail
 * padding, sample-rate conversion. Returns channels at the target rate.
 */
function finalizeChannels(mix, options = {}) {
  const { channelsMode = 'stereo', normalize = 'none', normalizeTarget = null, tailSeconds = 0, sampleRate = null } = options;
  let channels = mix.channels.map((c) => c);
  if (channelsMode === 'mono') {
    const len = channels[0].length;
    const mono = new Float32Array(len);
    for (let i = 0; i < len; i++) mono[i] = (channels[0][i] + (channels[1]?.[i] ?? channels[0][i])) * 0.5;
    channels = [mono];
  }
  if (normalize === 'peak') {
    const targetDb = Number.isFinite(Number(normalizeTarget)) ? Number(normalizeTarget) : -1;
    const peak = peakOf(channels);
    if (peak > 1e-7) {
      const gain = Math.pow(10, targetDb / 20) / peak;
      for (const data of channels) for (let i = 0; i < data.length; i++) data[i] *= gain;
    }
  } else if (normalize === 'loudness') {
    const target = Number.isFinite(Number(normalizeTarget)) ? Number(normalizeTarget) : -14;
    const current = Number.isFinite(mix.lufsI) ? mix.lufsI : null;
    if (current !== null && current > -70) {
      let gain = Math.pow(10, (target - current) / 20);
      const peak = peakOf(channels);
      if (peak * gain > 0.891) gain = 0.891 / Math.max(peak, 1e-7);
      for (const data of channels) for (let i = 0; i < data.length; i++) data[i] *= gain;
    }
  }
  let outRate = mix.sampleRate;
  if (tailSeconds > 0) {
    const extra = Math.round(tailSeconds * mix.sampleRate);
    channels = channels.map((data) => {
      const extended = new Float32Array(data.length + extra);
      extended.set(data);
      return extended;
    });
  }
  if (sampleRate && Number(sampleRate) !== mix.sampleRate) {
    channels = resampleChannels(channels, mix.sampleRate, Number(sampleRate));
    outRate = Number(sampleRate);
  }
  return { channels, sampleRate: outRate };
}

export async function renderMixdownBytes(store, options = {}) {
  const { bitDepth = 24, dither = false, filename = null } = options;
  const project = store.project;
  const needsReport = options.normalize === 'loudness' || options.report !== false;
  const mix = await renderMix(project, { ...options, report: needsReport });
  if (!mix.channels[0].length) throw new Error('Nothing to export — the project is empty.');
  const finalized = finalizeChannels(mix, options);
  const bytes = encodeWav(finalized.channels, finalized.sampleRate, bitDepth, { dither });
  const base = (filename && filename.trim() ? safeName(filename.trim()) : `${safeName(project.name)}_mix_${bitDepth}bit`).replace(/\.wav$/i, '');
  const name = `${base}.wav`;
  let lufsI = mix.lufsI;
  if (options.normalize === 'loudness' && lufsI !== null) {
    const target = Number.isFinite(Number(options.normalizeTarget)) ? Number(options.normalizeTarget) : -14;
    lufsI = target;
  }
  return {
    filename: name, frames: finalized.channels[0].length, seconds: finalized.channels[0].length / finalized.sampleRate,
    sampleRate: finalized.sampleRate, bitDepth, channels: finalized.channels.length,
    lufsI, truePeakDb: mix.truePeakDb, bytes: bytes.length,
    data: bytes,
  };
}

export async function exportMixdown(store, options = {}) {
  const result = await renderMixdownBytes(store, options);
  downloadBytes(result.data, result.filename, 'audio/wav');
  return result;
}

function stemProjectFor(project, track, index) {
  const soloProject = structuredClone(project);
  const trackId = track.id;
  const isBus = track.kind === 'bus' || track.kind === 'fx' || track.kind === 'group';
  if (isBus) {
    // bus/folder stem: keep the bus and every track routed into it (recursively)
    const include = new Set([trackId]);
    const feedsInto = (candidate) => {
      let current = candidate;
      const seen = new Set();
      while (current && current.outputBus && !seen.has(current.id)) {
        if (current.outputBus === trackId) return true;
        seen.add(current.id);
        current = project.tracks.find((t) => t.id === current.outputBus);
      }
      return false;
    };
    for (const other of project.tracks) {
      if (other.id !== trackId && feedsInto(other)) include.add(other.id);
    }
    soloProject.tracks = soloProject.tracks.filter((t) => include.has(t.id));
    for (const t of soloProject.tracks) { t.mute = false; t.solo = false; }
  } else {
    soloProject.tracks = [structuredClone(track)];
    soloProject.tracks[0].mute = false;
    soloProject.tracks[0].solo = false;
    if (soloProject.tracks[0].automation) soloProject.tracks[0].automation = track.automation;
    // keep the routing path if this track feeds a bus/folder
    if (track.outputBus) {
      const chain = [];
      let current = project.tracks.find((t) => t.id === track.outputBus);
      const seen = new Set();
      while (current && !seen.has(current.id)) {
        seen.add(current.id);
        chain.unshift(structuredClone(current));
        current = project.tracks.find((t) => t.id === current.outputBus);
      }
      for (const bus of chain) { bus.mute = false; bus.solo = false; }
      soloProject.tracks.push(...chain);
    }
  }
  return { soloProject, index };
}

/** Renders every audible track (or the chosen track ids) through its own channel (stems). */
export async function buildStems(project, options = {}) {
  const bitDepth = options.bitDepth ?? 24;
  const selectedIds = options.trackIds && options.trackIds.length ? new Set(options.trackIds) : null;
  const stems = [];
  for (let index = 0; index < project.tracks.length; index++) {
    const track = project.tracks[index];
    if (track.kind === 'vca') continue;
    if (selectedIds) { if (!selectedIds.has(track.id)) continue; } else if (track.mute) continue;
    const { soloProject } = stemProjectFor(project, track, index);
    const mix = await renderMix(soloProject, {
      range: options.range,
      report: options.normalize === 'loudness',
    });
    if (!mix.channels[0].length) continue;
    const finalized = finalizeChannels(mix, options);
    stems.push({
      name: `${String(index + 1).padStart(2, '0')}_${safeName(track.name)}`,
      bytes: encodeWav(finalized.channels, finalized.sampleRate, bitDepth, { dither: options.dither }),
      seconds: finalized.channels[0].length / finalized.sampleRate,
      sampleRate: finalized.sampleRate,
      trackName: track.name,
    });
  }
  return stems;
}

/** Renders a cue mix: each track at the cue level (tracks without a level are left out). */
export async function buildCueMix(project, cue, options = {}) {
  const bitDepth = options.bitDepth ?? 24;
  const cueProject = structuredClone(project);
  for (const track of cueProject.tracks) {
    const level = cue.levels?.[track.id];
    if (level === undefined) track.mute = true;
    else {
      track.mute = false;
      track.solo = false;
      track.volumeDb = level;
    }
  }
  const mix = await renderMix(cueProject, { range: options.range, report: true });
  return {
    name: `${safeName(cue.name)}_cue.wav`,
    bytes: encodeWav(mix.channels, mix.sampleRate, bitDepth),
    mix,
  };
}
