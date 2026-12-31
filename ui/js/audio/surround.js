// Surround / immersive audio: channel layouts (5.1, 7.1.4, 9.1.6), per-track
// 3D panning, multichannel rendering and Broadcast Wave / ADM-BWF export
// (WAVE_FORMAT_EXTENSIBLE + bext + axml chunks, ITU-R BS.2076 ADM XML).

import { renderMix } from './export.js';

/**
 * Speaker layouts. az/el are degrees: az 0 = front, negative = left, ±180 = rear;
 * el 0 = ear level, 90 = overhead.
 */
export const SURROUND_FORMATS = [
  {
    id: 'stereo', name: 'Stereo (2.0)', channels: 2, lfeIndex: -1,
    speakers: [{ id: 'L', az: -30, el: 0 }, { id: 'R', az: 30, el: 0 }],
    mask: 0x3,
  },
  {
    id: '5.1', name: 'Surround 5.1', channels: 6, lfeIndex: 3,
    speakers: [
      { id: 'L', az: -30, el: 0 }, { id: 'R', az: 30, el: 0 }, { id: 'C', az: 0, el: 0 },
      { id: 'LFE', az: 0, el: -30 }, { id: 'Ls', az: -110, el: 0 }, { id: 'Rs', az: 110, el: 0 },
    ],
    mask: 0x3f,
  },
  {
    id: '7.1.4', name: 'Immersive 7.1.4', channels: 12, lfeIndex: 3,
    speakers: [
      { id: 'L', az: -30, el: 0 }, { id: 'R', az: 30, el: 0 }, { id: 'C', az: 0, el: 0 },
      { id: 'LFE', az: 0, el: -30 }, { id: 'Ls', az: -90, el: 0 }, { id: 'Rs', az: 90, el: 0 },
      { id: 'Lb', az: -135, el: 0 }, { id: 'Rb', az: 135, el: 0 },
      { id: 'Tfl', az: -45, el: 45 }, { id: 'Tfr', az: 45, el: 45 },
      { id: 'Trl', az: -135, el: 45 }, { id: 'Trr', az: 135, el: 45 },
    ],
    mask: 0x0fff,
  },
  {
    id: '9.1.6', name: 'Immersive 9.1.6', channels: 16, lfeIndex: 3,
    speakers: [
      { id: 'L', az: -30, el: 0 }, { id: 'R', az: 30, el: 0 }, { id: 'C', az: 0, el: 0 },
      { id: 'LFE', az: 0, el: -30 }, { id: 'Lw', az: -60, el: 0 }, { id: 'Rw', az: 60, el: 0 },
      { id: 'Ls', az: -110, el: 0 }, { id: 'Rs', az: 110, el: 0 },
      { id: 'Lb', az: -150, el: 0 }, { id: 'Rb', az: 150, el: 0 },
      { id: 'Tfl', az: -45, el: 45 }, { id: 'Tfr', az: 45, el: 45 },
      { id: 'Tsl', az: -110, el: 45 }, { id: 'Tsr', az: 110, el: 45 },
      { id: 'Trl', az: -150, el: 45 }, { id: 'Trr', az: 150, el: 45 },
    ],
    mask: 0xffff,
  },
];

export function surroundFormat(id) {
  return SURROUND_FORMATS.find((f) => f.id === id) || SURROUND_FORMATS[0];
}

function toVector(azDeg, elDeg) {
  const az = (azDeg * Math.PI) / 180;
  const el = (elDeg * Math.PI) / 180;
  return { x: Math.cos(el) * Math.sin(az), y: Math.sin(el), z: Math.cos(el) * Math.cos(az) };
}

/**
 * Speaker gains for a 3D position: cosine-squared panning over the unit sphere
 * with energy normalisation, so a moved source keeps a constant loudness.
 */
export function surroundGains(formatId, azimuthDeg = 0, elevationDeg = 0) {
  const format = surroundFormat(formatId);
  const src = toVector(azimuthDeg, elevationDeg);
  const gains = new Float32Array(format.channels);
  let energy = 0;
  format.speakers.forEach((speaker, index) => {
    if (index === format.lfeIndex) return;
    const sp = toVector(speaker.az, speaker.el);
    const dot = Math.max(0, src.x * sp.x + src.y * sp.y + src.z * sp.z);
    const g = dot * dot;
    gains[index] = g;
    energy += g * g;
  });
  const norm = Math.sqrt(energy) || 1;
  for (let i = 0; i < format.channels; i++) gains[i] /= norm;
  if (format.lfeIndex >= 0) gains[format.lfeIndex] = 0.5;
  return gains;
}

/**
 * Renders the whole session to the chosen surround layout: every track is
 * rendered in stereo and placed by its surround position (default: its pan as
 * azimuth at ear level), with the LFE fed by a mono sum of the track.
 */
export async function renderSurround(project, formatId, range = null) {
  const format = surroundFormat(formatId);
  let sampleRate = project.sampleRate;
  const mixes = [];
  for (const track of project.tracks) {
    if (track.mute || track.kind === 'vca') continue;
    const soloProject = structuredClone(project);
    soloProject.tracks = [structuredClone(track)];
    soloProject.tracks[0].mute = false;
    soloProject.tracks[0].solo = false;
    soloProject.master = { ...soloProject.master, volumeDb: 0, limiter: false };
    const mix = await renderMix(soloProject, { range, report: false });
    sampleRate = mix.sampleRate;
    mixes.push({ track, mix });
  }
  const frames = mixes.reduce((max, m) => Math.max(max, m.mix.channels[0].length), 0);
  const channels = Array.from({ length: format.channels }, () => new Float32Array(frames));
  for (const { track, mix } of mixes) {
    const len = mix.channels[0].length;
    const az = track.surroundPan?.az ?? (track.pan || 0) * 90;
    const el = track.surroundPan?.el ?? 0;
    const gains = surroundGains(formatId, az, el);
    const inL = mix.channels[0];
    const inR = mix.channels[1] || mix.channels[0];
    for (let c = 0; c < format.channels; c++) {
      const g = gains[c];
      if (g <= 0.0001) continue;
      const buf = channels[c];
      if (c === format.lfeIndex) {
        for (let i = 0; i < len; i++) buf[i] += (inL[i] + inR[i]) * 0.5 * g;
      } else {
        for (let i = 0; i < len; i++) buf[i] += (inL[i] + inR[i]) * 0.7071 * g;
      }
    }
  }
  return { channels, sampleRate, format };
}

function escapeXml(text) {
  return String(text || '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
}

function formatTimecode(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${sec.toFixed(5).padStart(8, '0')}`;
}

/** ADM (Audio Definition Model) XML describing one bed programme with a direct-speaker pack. */
export function admXml({ formatId = '5.1', title = 'Session', programme = 'Tune Studio Pro', durationSeconds = 0, date = new Date() } = {}) {
  const format = surroundFormat(formatId);
  const iso = new Date(date).toISOString().replace(/\.\d+Z$/, 'Z');
  const dur = formatTimecode(durationSeconds);
  const packId = `AP_${format.id.replace(/\./g, '_')}`;
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ebuCoreMain xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns="urn:ebu:metadata-schema:ebuCore_2016">',
    '  <coreMetadata>',
    '    <format>',
    '      <audioFormatExtended version="ITU-R_BS.2076-2">',
    `        <audioProgramme audioProgrammeID="APR_1001" audioProgrammeName="${escapeXml(title)}" start="00:00:00.00000" end="${dur}">`,
    '          <audioContentIDRef>ACO_1001</audioContentIDRef>',
    '        </audioProgramme>',
    `        <audioContent audioContentID="ACO_1001" audioContentName="${escapeXml(programme)}" audioContentType="0">`,
    '          <audioObjectIDRef>AO_1001</audioObjectIDRef>',
    '        </audioContent>',
    '        <audioObject audioObjectID="AO_1001" audioObjectName="Bed" audioObjectType="0">',
    `          <audioPackFormatIDRef>${packId}</audioPackFormatIDRef>`,
    '        </audioObject>',
    `        <audioPackFormat audioPackFormatID="${packId}" audioPackFormatName="${format.id}" typeLabel="0001" typeDefinition="DirectSpeakers">`,
  ];
  format.speakers.forEach((speaker, index) => {
    lines.push(`          <audioChannelFormatIDRef>AC_${String(index + 1).padStart(4, '0')}</audioChannelFormatIDRef>`);
  });
  lines.push('        </audioPackFormat>');
  format.speakers.forEach((speaker, index) => {
    const id = `AC_${String(index + 1).padStart(4, '0')}`;
    lines.push(`        <audioChannelFormat audioChannelFormatID="${id}" audioChannelFormatName="${speaker.id}" typeLabel="0001" typeDefinition="DirectSpeakers">`);
    lines.push(`          <audioBlockFormat audioBlockFormatID="AB_${String(index + 1).padStart(4, '0')}" rtime="00:00:00.00000" duration="${dur}">`);
    lines.push(`            <position coordinate="azimuth">${speaker.az}</position>`);
    lines.push(`            <position coordinate="elevation">${speaker.el}</position>`);
    lines.push('            <position coordinate="distance">1.0</position>');
    lines.push('          </audioBlockFormat>');
    lines.push('        </audioChannelFormat>');
  });
  lines.push(
    '      </audioFormatExtended>',
    '    </format>',
    `    <dateOfCreation>${iso}</dateOfCreation>`,
    '  </coreMetadata>',
    '</ebuCoreMain>',
  );
  return lines.join('\n');
}

function writeFourCC(array, offset, text) {
  for (let i = 0; i < 4; i++) array[offset + i] = text.charCodeAt(i);
}

/**
 * Broadcast Wave with ADM (bext + axml + WAVE_FORMAT_EXTENSIBLE PCM data).
 * Works for any channel count — Pro Tools, Nuendo and DaVinci read it as a
 * multichannel master with its channel layout.
 */
export function encodeAdmBwf(channels, sampleRate, options = {}) {
  const { formatId = '5.1', title = 'Session', programme = 'Tune Studio Pro', bitDepth = 24 } = options;
  const format = surroundFormat(formatId);
  const channelCount = channels.length;
  const frames = channels[0]?.length || 0;
  const bytesPerSample = bitDepth / 8;
  const dataBytes = frames * channelCount * bytesPerSample;
  const dataPad = dataBytes % 2;

  const now = new Date();
  const dateStr = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;
  const timeStr = `${String(now.getUTCHours()).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')}:${String(now.getUTCSeconds()).padStart(2, '0')}`;
  const bext = new Uint8Array(602);
  const bextView = new DataView(bext.buffer);
  const writeAscii = (offset, text, len) => {
    for (let i = 0; i < Math.min(len, text.length); i++) bextView.setUint8(offset + i, text.charCodeAt(i) & 0x7f);
  };
  writeAscii(0, title, 256);
  writeAscii(256, programme, 32);
  writeAscii(288, 'Tune Studio Pro', 32);
  writeAscii(320, dateStr, 10);
  writeAscii(330, timeStr, 8);
  bextView.setUint16(346, 0, true);
  bextView.setUint16(348, 0, true);
  bextView.setUint16(350, 1, true);
  writeAscii(412, `A=PCM,F=${sampleRate},W=${bitDepth},M=multi,T=Tune Studio Pro`, 64);

  const xmlText = admXml({ formatId, title, programme, durationSeconds: frames / sampleRate, date: now });
  const axml = new TextEncoder().encode(xmlText);
  const axmlPad = axml.length % 2;

  const fmtChunk = new Uint8Array(8 + 40);
  const fv = new DataView(fmtChunk.buffer);
  writeFourCC(fmtChunk, 0, 'fmt ');
  fv.setUint32(4, 40, true);
  fv.setUint16(8, 0xfffe, true);
  fv.setUint16(10, channelCount, true);
  fv.setUint32(12, sampleRate, true);
  fv.setUint32(16, sampleRate * channelCount * bytesPerSample, true);
  fv.setUint16(20, channelCount * bytesPerSample, true);
  fv.setUint16(22, bitDepth, true);
  fv.setUint16(24, 22, true);
  fv.setUint16(26, bitDepth, true);
  fv.setUint32(28, format.mask >>> 0, true);
  const subFormat = [0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x00, 0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71];
  for (let i = 0; i < 16; i++) fmtChunk[32 + i] = subFormat[i];

  const bextChunk = new Uint8Array(8 + bext.length);
  writeFourCC(bextChunk, 0, 'bext');
  new DataView(bextChunk.buffer).setUint32(4, bext.length, true);
  bextChunk.set(bext, 8);

  const axmlChunk = new Uint8Array(8 + axml.length + axmlPad);
  writeFourCC(axmlChunk, 0, 'axml');
  new DataView(axmlChunk.buffer).setUint32(4, axml.length, true);
  axmlChunk.set(axml, 8);

  const dataChunkHeader = new Uint8Array(8);
  writeFourCC(dataChunkHeader, 0, 'data');
  new DataView(dataChunkHeader.buffer).setUint32(4, dataBytes, true);

  const totalSize = 12 + fmtChunk.length + bextChunk.length + axmlChunk.length + 8 + dataBytes + dataPad;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);
  writeFourCC(out, 0, 'RIFF');
  view.setUint32(4, totalSize - 8, true);
  writeFourCC(out, 8, 'WAVE');
  let pos = 12;
  out.set(fmtChunk, pos); pos += fmtChunk.length;
  out.set(bextChunk, pos); pos += bextChunk.length;
  out.set(axmlChunk, pos); pos += axmlChunk.length;
  out.set(dataChunkHeader, pos); pos += 8;

  for (let frame = 0; frame < frames; frame++) {
    for (let c = 0; c < channelCount; c++) {
      let s = channels[c][frame];
      if (!Number.isFinite(s)) s = 0;
      const clamped = Math.max(-1, Math.min(1, s));
      if (bitDepth === 16) {
        view.setInt16(pos, Math.round(clamped * 32767), true);
        pos += 2;
      } else {
        let v = Math.round(clamped * 8388607);
        if (v < 0) v += 0x1000000;
        out[pos++] = v & 0xff;
        out[pos++] = (v >> 8) & 0xff;
        out[pos++] = (v >> 16) & 0xff;
      }
    }
  }
  return out;
}
