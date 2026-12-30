// AAF / OMF-style session exchange: a self-contained bundle (EDL + one WAV per
// track) that any DAW (Pro Tools, Nuendo, Reaper, Logic) can open by dragging the
// WAVs onto its timeline, plus a Tune → Tune round trip that keeps tracks, clip
// lengths, pan and volume.

import { createZip, readZip, downloadBytes } from './audio/wav.js';
import { buildStems } from './audio/export.js';
import { registerEntry } from './media.js';
import { createTrack, createClip, TICKS_PER_QUARTER } from './store.js';

const MIME = 'application/zip';

function safeName(text) {
  return String(text || 'session').replace(/[^\w\u0600-\u06FF-]+/g, '_');
}

function basename(name) {
  return String(name || '').replace(/^.*[\\/]/, '');
}

/** Minimal WAV reader for the bundle's own 24-bit / 16-bit / float files. */
export function decodeWavBytes(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 12;
  let fmt = null;
  let dataOffset = -1;
  let dataLength = 0;
  while (pos + 8 <= bytes.length) {
    const id = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
    const size = view.getUint32(pos + 4, true);
    if (id === 'fmt ') {
      fmt = {
        format: view.getUint16(pos + 8, true),
        channels: view.getUint16(pos + 10, true),
        sampleRate: view.getUint32(pos + 12, true),
        bits: view.getUint16(pos + 22, true),
      };
    } else if (id === 'data') {
      dataOffset = pos + 8;
      dataLength = Math.min(size, bytes.length - dataOffset);
      break;
    }
    pos += 8 + size + (size % 2);
  }
  if (!fmt || dataOffset < 0) throw new Error('Not a readable WAV file');
  const bytesPerSample = fmt.bits / 8;
  const frames = Math.floor(dataLength / (bytesPerSample * fmt.channels));
  const channels = Array.from({ length: fmt.channels }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < fmt.channels; c++) {
      const at = dataOffset + (i * fmt.channels + c) * bytesPerSample;
      let value = 0;
      if (fmt.format === 3 && fmt.bits === 32) value = view.getFloat32(at, true);
      else if (fmt.bits === 16) value = view.getInt16(at, true) / 32768;
      else if (fmt.bits === 24) {
        let v = bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);
        if (v & 0x800000) v |= ~0xffffff;
        value = v / 8388608;
      } else if (fmt.bits === 32) value = view.getInt32(at, true) / 2147483648;
      channels[c][i] = value;
    }
  }
  return { channels, sampleRate: fmt.sampleRate };
}

/** Builds the exchange bundle: exchange.json + Audio Files/<track>.wav + README.txt. */
export async function exportExchange(store) {
  const project = store.project;
  const stems = await buildStems(project, { bitDepth: 24 });
  const tracksInfo = [];
  let stemIndex = 0;
  for (const track of project.tracks) {
    if (track.mute) continue;
    const stem = stems[stemIndex++];
    if (!stem) continue;
    tracksInfo.push({
      name: track.name,
      kind: track.kind,
      volumeDb: track.volumeDb,
      pan: track.pan,
      audio: `${stem.name}.wav`,
      clips: track.clips.map((clip) => ({
        name: clip.name,
        startTicks: clip.startTicks,
        lengthTicks: clip.lengthTicks,
        offsetTicks: clip.offsetTicks,
        gain: clip.gain,
        fadeInTicks: clip.fadeInTicks,
        fadeOutTicks: clip.fadeOutTicks,
        pitchSemitones: clip.pitchSemitones || 0,
      })),
      noteCount: (track.notes || []).length,
    });
  }

  const edl = {
    format: 'Tune Studio Exchange',
    version: 1,
    application: 'Tune Studio Pro',
    createdAt: new Date().toISOString(),
    sampleRate: project.sampleRate,
    tempo: project.tempo,
    master: project.master,
    timecode: { fps: project.video?.fps || 25, start: '01:00:00:00' },
    tracks: tracksInfo,
    markers: project.markers || [],
    chords: project.chords || [],
  };

  const readme = [
    'Tune Studio Pro — session exchange bundle',
    '',
    'exchange.json  — edit decision list: track names, volume, pan, clip positions (ticks, 960 PPQ) and tempo.',
    'Audio Files/   — one consolidated 24-bit WAV per track starting at bar 1, ready to drag into Pro Tools.',
    '',
    'Pro Tools: New Session → File > Import > Audio (or drag the WAVs), set the session tempo from exchange.json.',
    'Nuendo / Cubase / Logic / Reaper: import the WAVs at 0:00, tempo from exchange.json.',
    'Tune Studio Pro: Session → Exchange → Import exchange bundle restores tracks, pan, volume and clip lengths.',
  ].join('\n');

  const files = [
    { name: 'exchange.json', data: new TextEncoder().encode(JSON.stringify(edl, null, 2)) },
    { name: 'README.txt', data: new TextEncoder().encode(readme) },
    ...stems.map((stem) => ({ name: `Audio Files/${stem.name}.wav`, data: stem.bytes })),
  ];
  const zip = createZip(files);
  const filename = `${safeName(project.name)}_exchange.zip`;
  downloadBytes(zip, filename, MIME);
  return { filename, tracks: tracksInfo.length, files: files.length, edl, bytes: zip };
}

/** Reads an exchange bundle and adds its tracks to the current session. */
export async function importExchange(store, bytes) {
  const files = readZip(bytes);
  const raw = files['exchange.json'] || Object.entries(files).find(([name]) => basename(name) === 'exchange.json')?.[1];
  if (!raw) throw new Error('Not a Tune Studio exchange bundle (exchange.json missing)');
  const edl = JSON.parse(new TextDecoder().decode(raw));
  const report = { tracks: 0, clips: 0, skipped: [] };
  const project = store.project;
  const newTracks = [];
  const mediaEntries = [];
  for (const info of edl.tracks || []) {
    const wavName = basename(info.audio || '');
    const wavEntry = Object.entries(files).find(([name]) => basename(name) === wavName && !name.endsWith('/'));
    if (!wavEntry) {
      report.skipped.push(`${info.name || wavName}: audio file missing`);
      continue;
    }
    let decoded;
    try {
      decoded = decodeWavBytes(wavEntry[1]);
    } catch (error) {
      report.skipped.push(`${info.name || wavName}: ${error.message}`);
      continue;
    }
    const trackName = info.name || wavName.replace(/\.wav$/i, '');
    const id = `xchg:${Date.now().toString(36)}:${newTracks.length}`;
    registerEntry(id, trackName, decoded.channels, decoded.sampleRate, 'file', 'Exchange');
    const track = createTrack(project.tracks.length + newTracks.length, trackName);
    track.kind = info.kind === 'instrument' ? 'instrument' : 'audio';
    track.volumeDb = Number.isFinite(info.volumeDb) ? Math.max(-60, Math.min(12, info.volumeDb)) : 0;
    track.pan = Number.isFinite(info.pan) ? Math.max(-1, Math.min(1, info.pan)) : 0;
    if (decoded.channels[0].length) {
      const bpm = project.tempo.bpm;
      const lengthTicks = Math.max(TICKS_PER_QUARTER, Math.round((decoded.channels[0].length * bpm * TICKS_PER_QUARTER) / (decoded.sampleRate * 60)));
      track.clips.push(createClip({ name: basename(wavName), source: id, startTicks: 0, lengthTicks }));
      report.clips += 1;
    }
    newTracks.push(track);
    mediaEntries.push({ id, name: trackName, kind: 'file', category: 'Exchange' });
    report.tracks += 1;
  }

  if (newTracks.length) {
    store.do('Import exchange bundle', (draft) => {
      draft.tracks.push(...newTracks);
      draft.media.push(...mediaEntries);
    });
  }
  report.edl = { format: edl.format, tempo: edl.tempo?.bpm, tracks: (edl.tracks || []).length, createdAt: edl.createdAt };
  return report;
}
