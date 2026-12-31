// AAF / OMF session exchange: a compound-file (CFB) container holding the
// edit decision list (clips with Samp/Timecode positions, fades, gains), one
// consolidated 24-bit WAV per track and a metadata/README stream — plus the
// importer with a difference report.

import { writeCfb, readCfb } from './audio/cfb.js';
import { downloadBytes } from './audio/wav.js';
import { buildStems } from './audio/export.js';
import { registerEntry } from './media.js';
import { createTrack, createClip, TICKS_PER_QUARTER } from './store.js';
import { decodeWavBytes } from './exchange.js';

function safeName(text) {
  return String(text || 'session').replace(/[^\w-]+/g, '_');
}

function ticksToSamplesAt(ticks, bpm, sampleRate) {
  return Math.round((ticks * sampleRate * 60) / (bpm * TICKS_PER_QUARTER));
}

function samplesToTicksAt(samples, bpm, sampleRate) {
  return Math.round((samples * bpm * TICKS_PER_QUARTER) / (sampleRate * 60));
}

/** Builds the interchange EDL: clips with tick and sample positions, fades and gains. */
export function buildAafEdl(project, container = 'aaf') {
  const bpm = project.tempo.bpm;
  const sr = project.sampleRate;
  const tracks = [];
  let index = 0;
  for (const track of project.tracks) {
    if (track.mute) continue;
    index += 1;
    tracks.push({
      index,
      name: track.name,
      kind: track.kind,
      colour: track.color,
      volumeDb: track.volumeDb,
      pan: track.pan,
      media: `Audio_${String(index).padStart(2, '0')}.wav`,
      clips: track.clips.map((clip) => ({
        name: clip.name,
        startTicks: clip.startTicks,
        lengthTicks: clip.lengthTicks,
        offsetTicks: clip.offsetTicks,
        gain: clip.gain ?? 1,
        fadeInTicks: clip.fadeInTicks ?? 0,
        fadeOutTicks: clip.fadeOutTicks ?? 0,
        pitchSemitones: clip.pitchSemitones ?? 0,
        startSamples: ticksToSamplesAt(clip.startTicks, bpm, sr),
        lengthSamples: ticksToSamplesAt(clip.lengthTicks, bpm, sr),
        offsetSamples: ticksToSamplesAt(clip.offsetTicks, bpm, sr),
      })),
      noteCount: (track.notes || []).length,
      inserts: (track.inserts || []).map((slot) => slot.name || slot.type),
    });
  }
  return {
    format: container === 'omf' ? 'OMF' : 'AAF',
    version: 1,
    application: 'Tune Studio Pro',
    createdAt: new Date().toISOString(),
    sessionName: project.name,
    sampleRate: sr,
    tempo: project.tempo,
    tempoMap: project.tempoMap || [],
    tuning: project.tuning || null,
    timecode: { fps: project.video?.fps || 25, start: '01:00:00:00', startSamples: 0 },
    markers: project.markers || [],
    arranger: project.arranger || [],
    tracks,
  };
}

/**
 * Writes a .aaf / .omf compound file: EDL + metadata + one WAV per track.
 * (A Tune AAF/OMF container: the EDL keeps tick and sample positions and the
 * WAVs are standard PCM, so Pro Tools can also import them directly.)
 */
export async function exportAaf(store, { container = 'aaf', download = true, bitDepth = 24 } = {}) {
  const project = store.project;
  const stems = await buildStems(project, { bitDepth });
  const edl = buildAafEdl(project, container);
  const encoder = new TextEncoder();
  const streams = [
    {
      name: 'MetaData',
      data: encoder.encode(JSON.stringify({
        format: 'TuneAAF',
        container,
        version: 1,
        application: 'Tune Studio Pro',
        createdAt: edl.createdAt,
        sampleRate: project.sampleRate,
        timecode: edl.timecode,
      }, null, 2)),
    },
    { name: 'TuneEDL', data: encoder.encode(JSON.stringify(edl, null, 2)) },
    {
      name: 'README',
      data: encoder.encode([
        'Tune Studio Pro — AAF / OMF session interchange',
        '',
        'TuneEDL   : edit decision list — tracks, clips (ticks + Samp), fades, gains, timecode, tempo map.',
        'Audio_NN  : one consolidated 24-bit PCM WAV per track, starting at session timecode 01:00:00:00.',
        'MetaData  : format/version/sample rate/timecode.',
        '',
        'Pro Tools: File > Import > Audio (or drag the WAVs); clip positions come from TuneEDL.',
        'Tune Studio Pro: Session > Exchange > Import AAF/OMF restores the tracks and clip edits.',
      ].join('\n')),
    },
  ];
  stems.forEach((stem, index) => {
    streams.push({ name: `Audio_${String(index + 1).padStart(2, '0')}.wav`, data: stem.bytes });
  });
  const bytes = writeCfb(streams);
  const filename = `${safeName(project.name)}.${container === 'omf' ? 'omf' : 'aaf'}`;
  if (download) downloadBytes(bytes, filename, 'application/octet-stream');
  return {
    filename,
    bytes,
    tracks: edl.tracks.length,
    clips: edl.tracks.reduce((sum, t) => sum + t.clips.length, 0),
    edl,
  };
}

/**
 * Reads a .aaf / .omf container and adds its tracks to the session, keeping
 * clip positions (Samp) and returning a difference report.
 */
export async function importAaf(store, bytes) {
  const streams = readCfb(bytes);
  const edlRaw = streams.TuneEDL || streams.EDL;
  if (!edlRaw) {
    throw new Error(`No Tune EDL in this container (streams: ${Object.keys(streams).join(', ') || 'none'})`);
  }
  const decoder = new TextDecoder();
  const edl = JSON.parse(decoder.decode(edlRaw));
  const project = store.project;
  const bpm = project.tempo.bpm;
  const report = {
    format: edl.format || 'AAF',
    version: edl.version || 1,
    tracks: 0,
    clips: 0,
    addedTracks: 0,
    addedClips: 0,
    skipped: [],
    warnings: [],
    timecode: edl.timecode?.start || null,
    sourceSampleRate: edl.sampleRate || null,
    sampleRateMatch: edl.sampleRate === project.sampleRate,
    tempo: edl.tempo?.bpm ?? null,
  };
  if (edl.sampleRate && edl.sampleRate !== project.sampleRate) {
    report.warnings.push(`Session is ${project.sampleRate} Hz, file is ${edl.sampleRate} Hz — clips were positioned by time.`);
  }

  const newTracks = [];
  const mediaEntries = [];
  for (const info of edl.tracks || []) {
    const wav = streams[info.media];
    if (!wav || !wav.length) {
      report.skipped.push(`${info.name}: media missing (${info.media})`);
      continue;
    }
    let decoded;
    try {
      decoded = decodeWavBytes(wav);
    } catch (error) {
      report.skipped.push(`${info.name}: ${error.message}`);
      continue;
    }
    const id = `aaf:${Date.now().toString(36)}:${newTracks.length}`;
    registerEntry(id, info.name || info.media, decoded.channels, decoded.sampleRate, 'file', 'AAF/OMF');
    const track = createTrack(project.tracks.length + newTracks.length, info.name || `Track ${info.index}`);
    track.kind = ['instrument', 'bus', 'fx', 'vca', 'audio'].includes(info.kind) ? info.kind : 'audio';
    track.volumeDb = Number.isFinite(info.volumeDb) ? Math.max(-60, Math.min(12, info.volumeDb)) : 0;
    track.pan = Number.isFinite(info.pan) ? Math.max(-1, Math.min(1, info.pan)) : 0;
    if (info.colour) track.color = info.colour;

    if (Array.isArray(info.clips) && info.clips.length) {
      for (const clip of info.clips) {
        const startTicks = Number.isFinite(clip.startTicks)
          ? clip.startTicks
          : samplesToTicksAt(clip.startSamples || 0, bpm, decoded.sampleRate);
        const lengthTicks = Number.isFinite(clip.lengthTicks)
          ? clip.lengthTicks
          : Math.max(TICKS_PER_QUARTER, samplesToTicksAt(clip.lengthSamples || 1, bpm, decoded.sampleRate));
        track.clips.push(createClip({
          name: clip.name || info.name,
          source: id,
          startTicks: Math.max(0, Math.round(startTicks)),
          lengthTicks,
          offsetTicks: Math.max(0, Math.round(startTicks)),
          gain: clip.gain ?? 1,
          fadeInTicks: clip.fadeInTicks ?? 0,
          fadeOutTicks: clip.fadeOutTicks ?? 0,
        }));
        report.clips += 1;
        report.addedClips += 1;
      }
    } else if (decoded.channels[0].length) {
      const lengthTicks = Math.max(
        TICKS_PER_QUARTER,
        samplesToTicksAt(decoded.channels[0].length, bpm, decoded.sampleRate),
      );
      track.clips.push(createClip({ name: info.name || 'Audio', source: id, startTicks: 0, lengthTicks }));
      report.clips += 1;
      report.addedClips += 1;
    }
    newTracks.push(track);
    mediaEntries.push({ id, name: track.name, kind: 'file', category: 'AAF/OMF' });
    report.tracks += 1;
    report.addedTracks += 1;
  }

  if (newTracks.length) {
    store.do(`Import ${report.format}`, (draft) => {
      draft.tracks.push(...newTracks);
      draft.media.push(...mediaEntries);
    });
  }
  report.diff = {
    addedTracks: report.addedTracks,
    addedClips: report.addedClips,
    skipped: report.skipped.length,
    warnings: report.warnings,
    timecodeStart: report.timecode,
  };
  return report;
}
