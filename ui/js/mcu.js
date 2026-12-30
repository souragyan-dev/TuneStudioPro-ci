// Mackie Control Universal (MCU) surface support over Web MIDI: 8 faders,
// mute / solo / record-arm / select buttons, bank switching, transport keys and
// the two-line LCD. Works with MCU, X-Touch, Platform M+, QCon and similar.

import { updateTrack, setLoop } from './actions.js';

const BUTTON = {
  rec: 0x00, solo: 0x08, mute: 0x10, select: 0x18,
  bankLeft: 0x2e, bankRight: 0x2f,
  loop: 0x56, stop: 0x5d, play: 0x5e, record: 0x5f, forward: 0x60, rewind: 0x61,
};

export function isMcuDevice(name) {
  return /mackie|mcu|x-?touch|behringer|icon|qcon|platform|control universal|faderport/i.test(name || '');
}

/** 14-bit fader position (0..16383) → dB (−∞ .. +6). */
export function faderToDb(value) {
  const norm = Math.max(0, Math.min(1, value / 16383));
  if (norm <= 0.001) return -60;
  const db = -60 + 66 * norm ** 1.6;
  return Math.round(db * 10) / 10;
}

export function dbToFader(db) {
  const clamped = Math.max(-60, Math.min(6, db));
  const norm = clamped <= -60 ? 0 : ((clamped + 60) / 66) ** (1 / 1.6);
  return Math.round(norm * 16383);
}

function lcdText(text) {
  const bytes = [];
  for (let i = 0; i < 7 && i < text.length; i++) bytes.push(text.charCodeAt(i) & 0x7f);
  return bytes;
}

export function createMcuBridge({ store, engine, app, midiOut = null }) {
  let bank = 0;
  let output = midiOut;
  let lcdTimer = null;

  const bankTracks = () => store.project.tracks.slice(bank * 8, bank * 8 + 8);

  function send(data) {
    if (!output) return;
    try { output.send(data); } catch (error) { /* device unplugged */ }
  }

  function sendSysex(payload) {
    send([0xf0, 0x00, 0x00, 0x66, 0x14, 0x12, ...payload, 0xf7]);
  }

  function drawLcd() {
    if (!output) return;
    const project = store.project;
    const first = bankTracks().slice(0, 8).map((t) => t.name.slice(0, 6).padEnd(7)).join('');
    const line1 = `${(project.name || 'Session').slice(0, 14).padEnd(14)} ${bank * 8 + 1}-${bank * 8 + 8}`.slice(0, 55).padEnd(55);
    sendSysex([0x00, ...lcdText(line1)]);
    const line2 = `${store.transport.playing ? 'PLAY' : store.transport.recording ? 'REC ' : 'STOP'} ${project.tempo.bpm.toFixed(1).padStart(6)} BPM  ${first}`.slice(0, 55).padEnd(55);
    sendSysex([0x38, ...lcdText(line2)]);
  }

  function refresh() {
    if (lcdTimer) return;
    lcdTimer = setTimeout(() => {
      lcdTimer = null;
      const tracks = bankTracks();
      for (let i = 0; i < 8; i++) {
        const track = tracks[i];
        send([0xe0, i, track ? dbToFader(track.volumeDb) & 0x7f : 0, track ? (dbToFader(track.volumeDb) >> 7) & 0x7f : 0]);
        send([track && track.armed ? 0x90 : 0x80, BUTTON.rec + i, 0x7f]);
        send([track && track.mute ? 0x90 : 0x80, BUTTON.mute + i, 0x7f]);
        send([track && track.solo ? 0x90 : 0x80, BUTTON.solo + i, 0x7f]);
        send([track && track.id === store.selection.trackId ? 0x90 : 0x80, BUTTON.select + i, 0x7f]);
      }
      send([store.project.loop.enabled ? 0x90 : 0x80, BUTTON.loop, 0x7f]);
      drawLcd();
    }, 40);
  }

  function setOutput(out) {
    output = out;
    refresh();
  }

  /** Handles one MIDI message; returns true when it belonged to the control surface. */
  function handle(data) {
    if (!data || !data.length) return false;
    const status = data[0];
    const kind = status & 0xf0;
    const channel = status & 0x0f;
    if (kind === 0xe0) {
      const index = bank * 8 + channel;
      const track = store.project.tracks[index];
      if (!track) return true;
      updateTrack(store, track.id, { volumeDb: faderToDb(data[1] | (data[2] << 7)) }, 'MCU fader');
      return true;
    }
    if (kind === 0x90 || kind === 0x80) {
      const note = data[1];
      const pressed = kind === 0x90 && data[2] > 0;
      if (!pressed) return true;
      return press(note);
    }
    return false;
  }

  function press(note) {
    if (note >= BUTTON.select && note < BUTTON.select + 8) {
      const track = bankTracks()[note - BUTTON.select];
      if (track) store.selectTrack(track.id);
      return true;
    }
    if (note >= BUTTON.mute && note < BUTTON.mute + 8) {
      const track = bankTracks()[note - BUTTON.mute];
      if (track) updateTrack(store, track.id, { mute: !track.mute }, 'MCU mute');
      return true;
    }
    if (note >= BUTTON.solo && note < BUTTON.solo + 8) {
      const track = bankTracks()[note - BUTTON.solo];
      if (track) updateTrack(store, track.id, { solo: !track.solo }, 'MCU solo');
      return true;
    }
    if (note >= BUTTON.rec && note < BUTTON.rec + 8) {
      const track = bankTracks()[note - BUTTON.rec];
      if (track) updateTrack(store, track.id, { armed: !track.armed }, 'MCU record arm');
      return true;
    }
    if (note === BUTTON.bankLeft || note === BUTTON.bankRight) {
      const maxBank = Math.max(0, Math.ceil(store.project.tracks.length / 8) - 1);
      bank = Math.max(0, Math.min(maxBank, bank + (note === BUTTON.bankRight ? 1 : -1)));
      refresh();
      return true;
    }
    if (note === BUTTON.play) { if (app) app.togglePlay(); return true; }
    if (note === BUTTON.stop) { if (app) app.stop(); return true; }
    if (note === BUTTON.record) { if (app) app.toggleRecord(); return true; }
    if (note === BUTTON.loop) { setLoop(store, { enabled: !store.project.loop.enabled }); return true; }
    if (note === BUTTON.rewind) { engine.seek(0); return true; }
    if (note === BUTTON.forward) {
      const project = store.project;
      const sample = engine.positionEstimate(performance.now());
      engine.seek(sample + project.sampleRate * 2);
      return true;
    }
    return true;
  }

  const unsubscribers = [
    store.on('project', refresh),
    store.on('transport', refresh),
    store.on('selection', refresh),
  ];

  return {
    handle,
    setOutput,
    refresh,
    get bank() { return bank; },
    dispose() { for (const off of unsubscribers) if (typeof off === 'function') off(); },
  };
}
