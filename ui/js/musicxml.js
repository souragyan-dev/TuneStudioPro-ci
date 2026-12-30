// MusicXML export / import for the score view.
// Exports one part per instrument track (triads become <chord/> notes), honours
// the project time signature and tempo, and imports files written here as well as
// simple scores exported by Dorico / Sibelius / MuseScore.

import { TICKS_PER_QUARTER, barTicks } from './store.js';

const STEPS = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'];
const ALTERS = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];

export function midiToPitch(midi) {
  const value = Math.max(0, Math.min(127, Math.round(midi)));
  const pitchClass = ((value % 12) + 12) % 12;
  return { step: STEPS[pitchClass], alter: ALTERS[pitchClass], octave: Math.floor(value / 12) - 1 };
}

export function pitchToMidi(step, alter = 0, octave = 4) {
  const index = ['C', 'D', 'E', 'F', 'G', 'A', 'B'].indexOf(String(step).toUpperCase());
  if (index < 0) return 60;
  const semis = [0, 2, 4, 5, 7, 9, 11][index];
  return (octave + 1) * 12 + semis + (alter || 0);
}

function durationType(ticks) {
  const table = [[0, 'whole'], [1, 'half'], [2, 'quarter'], [3, 'eighth'], [4, '16th']];
  for (const [power, name] of table) {
    if (ticks >= TICKS_PER_QUARTER * 4 / (2 ** power) * 0.75) return { type: name, dots: 0 };
  }
  return { type: '16th', dots: 0 };
}

const XML_ESCAPE = (text) => String(text || '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

/** Serialises all instrument tracks of the project as a MusicXML 4.0 score. */
export function toMusicXml(project) {
  const divisions = 480; // ticks per quarter for MusicXML (<duration> units)
  const scale = divisions / TICKS_PER_QUARTER;
  const bar = barTicks(project);
  const parts = project.tracks.filter((track) => track.kind === 'instrument' && (track.notes || []).length);
  const endTicks = project.tracks.reduce((max, track) => {
    for (const clip of track.clips) max = Math.max(max, clip.startTicks + clip.lengthTicks);
    for (const note of track.notes || []) max = Math.max(max, note.tick + note.lengthTicks);
    return max;
  }, bar);
  const bars = Math.max(1, Math.ceil(endTicks / bar));

  const lines = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">');
  lines.push('<score-partwise version="4.0">');
  lines.push(`  <work><work-title>${XML_ESCAPE(project.name)}</work-title></work>`);
  lines.push('  <part-list>');
  parts.forEach((track, i) => {
    lines.push(`    <score-part id="P${i + 1}"><part-name>${XML_ESCAPE(track.name)}</part-name></score-part>`);
  });
  if (!parts.length) lines.push('    <score-part id="P1"><part-name>Empty</part-name></score-part>');
  lines.push('  </part-list>');

  const writePart = (track, index) => {
    lines.push(`  <part id="P${index + 1}">`);
    const notes = [...(track.notes || [])].sort((a, b) => a.tick - b.tick || b.pitch - a.pitch);
    let gauge = 0;
    for (let barIndex = 0; barIndex < bars; barIndex++) {
      const barStart = barIndex * bar;
      const barEnd = barStart + bar;
      lines.push(`    <measure number="${barIndex + 1}">`);
      if (barIndex === 0) {
        lines.push('      <attributes>');
        lines.push(`        <divisions>${divisions}</divisions>`);
        lines.push('        <key><fifths>0</fifths></key>');
        lines.push(`        <time><beats>${project.tempo.timeNumerator}</beats><beat-type>${project.tempo.timeDenominator}</beat-type></time>`);
        lines.push('        <clef><sign>G</sign><line>2</line></clef>');
        lines.push('      </attributes>');
        lines.push(`      <direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${Math.round(project.tempo.bpm)}</per-minute></metronome></direction-type></direction>`);
      }
      let cursor = barStart;
      while (cursor < barEnd) {
        const atCursor = notes.filter((note) => note.tick >= cursor && note.tick < Math.min(barEnd, cursor + 1) && note.tick === cursor);
        if (atCursor.length) {
          const longest = Math.max(...atCursor.map((note) => Math.min(note.lengthTicks, barEnd - cursor)));
          atCursor.forEach((note, i) => {
            const length = Math.max(1, Math.min(note.lengthTicks, barEnd - cursor));
            const { step, alter, octave } = midiToPitch(note.pitch);
            const type = durationType(length);
            lines.push('      <note>');
            if (i > 0) lines.push('        <chord/>');
            lines.push(`        <pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>`);
            lines.push(`        <duration>${Math.max(1, Math.round(length * scale))}</duration>`);
            lines.push(`        <type>${type.type}</type>`);
            lines.push('      </note>');
          });
          cursor += Math.max(1, longest);
        } else {
          const next = notes.find((note) => note.tick > cursor && note.tick < barEnd);
          const stop = next ? next.tick : barEnd;
          const restLength = Math.max(1, stop - cursor);
          lines.push('      <note>');
          lines.push('        <rest/>');
          lines.push(`        <duration>${Math.max(1, Math.round(restLength * scale))}</duration>`);
          lines.push(`        <type>${durationType(restLength).type}</type>`);
          lines.push('      </note>');
          cursor = stop;
        }
      }
      lines.push('    </measure>');
    }
    lines.push('  </part>');
  };

  parts.forEach((track, i) => writePart(track, i));
  if (!parts.length) {
    lines.push('  <part id="P1">');
    for (let barIndex = 0; barIndex < 1; barIndex++) {
      lines.push(`    <measure number="${barIndex + 1}">`);
      lines.push(`      <attributes><divisions>${divisions}</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`);
      lines.push('      <note><rest/><duration>1920</duration><type>whole</type></note>');
      lines.push('    </measure>');
    }
    lines.push('  </part>');
  }
  lines.push('</score-partwise>');
  return lines.join('\n');
}

/** Reads the first part (or every part) of a MusicXML score back into note lists. */
export function fromMusicXml(xmlText, bpm = 120) {
  let doc;
  try {
    doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  } catch (error) {
    return [];
  }
  if (!doc || doc.getElementsByTagName('parsererror').length) return [];
  const tracksOut = [];
  const parts = doc.getElementsByTagName('part');
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    let divisions = 480;
    let ticksPerQuarter = TICKS_PER_QUARTER;
    const notes = [];
    let cursor = 0;      // in MusicXML divisions
    let lastStart = 0;
    let barTicksMusicXml = 0;
    const measures = part.getElementsByTagName('measure');
    for (let m = 0; m < measures.length; m++) {
      const measure = measures[m];
      const children = measure.children;
      for (let c = 0; c < children.length; c++) {
        const node = children[c];
        if (node.tagName === 'attributes') {
          const div = node.getElementsByTagName('divisions')[0];
          if (div) divisions = Number(div.textContent) || 480;
          const beats = node.getElementsByTagName('beats')[0];
          const beatType = node.getElementsByTagName('beat-type')[0];
          if (beats && beatType) barTicksMusicXml = (Number(beats.textContent) || 4) * (4 / (Number(beatType.textContent) || 4)) * divisions;
        } else if (node.tagName === 'note') {
          const duration = Number((node.getElementsByTagName('duration')[0] || {}).textContent) || 0;
          const isChord = node.getElementsByTagName('chord').length > 0;
          const rest = node.getElementsByTagName('rest').length > 0;
          if (isChord) {
            // same start as the previous note; cursor already advanced
          } else {
            lastStart = cursor;
            cursor += duration;
          }
          if (rest) continue;
          const pitchNode = node.getElementsByTagName('pitch')[0];
          if (!pitchNode) continue;
          const step = (pitchNode.getElementsByTagName('step')[0] || {}).textContent || 'C';
          const alter = Number((pitchNode.getElementsByTagName('alter')[0] || {}).textContent) || 0;
          const octave = Number((pitchNode.getElementsByTagName('octave')[0] || {}).textContent) || 4;
          notes.push({
            pitch: pitchToMidi(step, alter, octave),
            tick: Math.round((lastStart / divisions) * TICKS_PER_QUARTER),
            lengthTicks: Math.max(60, Math.round((duration / divisions) * TICKS_PER_QUARTER)),
            velocity: 0.8,
          });
        } else if (node.tagName === 'backup') {
          cursor -= Number((node.getElementsByTagName('duration')[0] || {}).textContent) || 0;
        } else if (node.tagName === 'forward') {
          cursor += Number((node.getElementsByTagName('duration')[0] || {}).textContent) || 0;
        }
      }
    }
    tracksOut.push({
      name: (part.getAttribute('id') || `Part ${p + 1}`),
      notes,
      barTicks: barTicksMusicXml || divisions * 4,
    });
  }
  return tracksOut.filter((entry) => entry.notes.length);
}

/** A self-contained printable page (browser Print → PDF) of the score text view. */
export function buildPrintableScoreHtml(project, scoreText) {
  const title = XML_ESCAPE(project.name);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title} — Score</title>
<style>
 body { font-family: Georgia, "Times New Roman", serif; margin: 28px; color: #111; }
 h1 { font-size: 20px; margin: 0 0 4px; } p.meta { color: #555; font-size: 12px; margin: 0 0 18px; }
 pre { font-family: ui-monospace, Menlo, monospace; font-size: 11px; line-height: 1.45; white-space: pre-wrap; }
</style></head><body>
<h1>${title}</h1>
<p class="meta">${project.tempo.bpm} BPM · ${project.tempo.timeNumerator}/${project.tempo.timeDenominator} · Tune Studio Pro</p>
<pre>${XML_ESCAPE(scoreText)}</pre>
</body></html>`;
}

/** Plain text rendering of the notes (used for the printable page and previews). */
export function scoreText(project) {
  const tracks = project.tracks.filter((track) => track.kind === 'instrument' && (track.notes || []).length);
  if (!tracks.length) return '(no instrument notes yet)';
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const lines = [];
  for (const track of tracks) {
    lines.push(`${track.name}:`);
    const notes = [...track.notes].sort((a, b) => a.tick - b.tick || b.pitch - a.pitch);
    const barLen = barTicks(project);
    let bar = 0;
    let line = '';
    for (const note of notes) {
      const barIndex = Math.floor(note.tick / barLen) + 1;
      if (barIndex !== bar) {
        if (line) lines.push(`  | ${line}`);
        bar = barIndex;
        line = `bar ${bar}: `;
      }
      const name = `${names[((note.pitch % 12) + 12) % 12]}${Math.floor(note.pitch / 12) - 1}`;
      line += `${name}/${Math.round(note.lengthTicks / TICKS_PER_QUARTER * 4)} `;
    }
    if (line) lines.push(`  | ${line}`);
  }
  return lines.join('\n');
}
