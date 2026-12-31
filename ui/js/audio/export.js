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

export async function exportMixdown(store, options = {}) {
  const { bitDepth = 24 } = options;
  const project = store.project;
  const mix = await renderMix(project, options);
  if (!mix.channels[0].length) throw new Error('Nothing to export — the project is empty.');
  const bytes = encodeWav(mix.channels, mix.sampleRate, bitDepth);
  const filename = `${safeName(project.name)}_mix_${bitDepth}bit.wav`;
  downloadBytes(bytes, filename, 'audio/wav');
  return {
    filename, frames: mix.channels[0].length, seconds: mix.seconds, sampleRate: mix.sampleRate,
    lufsI: mix.lufsI, truePeakDb: mix.truePeakDb,
  };
}

/** Renders every audible track through its own channel (stems), unwrapped. */
export async function buildStems(project, options = {}) {
  const bitDepth = options.bitDepth ?? 24;
  const stems = [];
  for (let index = 0; index < project.tracks.length; index++) {
    const track = project.tracks[index];
    if (track.mute) continue;
    const soloProject = structuredClone(project);
    soloProject.tracks = [structuredClone(track)];
    soloProject.tracks[0].mute = false;
    soloProject.tracks[0].solo = false;
    if (soloProject.tracks[0].automation) soloProject.tracks[0].automation = track.automation;
    const mix = await renderMix(soloProject, { range: options.range, report: false });
    stems.push({
      name: `${String(index + 1).padStart(2, '0')}_${safeName(track.name)}`,
      bytes: encodeWav(mix.channels, mix.sampleRate, bitDepth),
      seconds: mix.seconds,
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
