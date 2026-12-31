// Open Sound Control (OSC 1.0) encoding/decoding and the Tune OSC address map,
// used to drive faders, pans, mutes, transport and the master from controllers
// and show-control apps over a WebSocket ↔ UDP bridge. Also holds the EuCon
// style mapping table and the network-audio (Dante/AES67) channel map helpers.

import * as actions from './actions.js';
import { dbToGain, panGains } from './audio/mixer.js';

// ── OSC 1.0 binary ────────────────────────────────────────────────────────
function oscString(text) {
  const bytes = [];
  for (let i = 0; i < text.length; i++) bytes.push(text.charCodeAt(i) & 0x7f);
  bytes.push(0);
  while (bytes.length % 4 !== 0) bytes.push(0);
  return bytes;
}

export function encodeOscMessage(address, args = []) {
  const padded = oscString(address);
  let typeTags = ',';
  const payload = [];
  for (const arg of args) {
    if (typeof arg === 'number' && Number.isInteger(arg)) {
      typeTags += 'i';
      const b = new Uint8Array(4);
      new DataView(b.buffer).setInt32(0, arg, false);
      payload.push(...b);
    } else if (typeof arg === 'number') {
      typeTags += 'f';
      const b = new Uint8Array(4);
      new DataView(b.buffer).setFloat32(0, arg, false);
      payload.push(...b);
    } else if (typeof arg === 'boolean') {
      typeTags += arg ? 'T' : 'F';
    } else if (typeof arg === 'string') {
      typeTags += 's';
      payload.push(...oscString(String(arg)));
    }
  }
  const tagBytes = oscString(typeTags);
  return new Uint8Array([...padded, ...tagBytes, ...payload]);
}

export function decodeOscMessage(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const readString = (offset) => {
    let end = offset;
    while (end < bytes.length && bytes[end] !== 0) end += 1;
    let text = '';
    for (let i = offset; i < end; i++) text += String.fromCharCode(bytes[i]);
    const next = offset + Math.ceil((end - offset + 1) / 4) * 4;
    return { text, next };
  };
  if (bytes.length < 4) return null;
  const addr = readString(0);
  const tags = readString(addr.next);
  if (!tags.text.startsWith(',')) return null;
  let offset = tags.next;
  const args = [];
  for (let i = 1; i < tags.text.length; i++) {
    const tag = tags.text[i];
    if (tag === 'i') { args.push(view.getInt32(offset, false)); offset += 4; }
    else if (tag === 'f') { args.push(view.getFloat32(offset, false)); offset += 4; }
    else if (tag === 'T') args.push(true);
    else if (tag === 'F') args.push(false);
    else if (tag === 's') { const s = readString(offset); args.push(s.text); offset = s.next; }
    else break;
  }
  return { address: addr.text, args };
}

/** OSC addresses for a session: track index is 1-based (Pro Tools style). */
export const OSC_ADDRESSES = {
  trackFader: (n) => `/tune/track/${n}/fader`,
  trackPan: (n) => `/tune/track/${n}/pan`,
  trackMute: (n) => `/tune/track/${n}/mute`,
  trackSolo: (n) => `/tune/track/${n}/solo`,
  trackName: (n) => `/tune/track/${n}/name`,
  masterVolume: '/tune/master/volume',
  transportPlay: '/tune/transport/play',
  transportStop: '/tune/transport/stop',
  transportRecord: '/tune/transport/record',
  transportPosition: '/tune/transport/position',
  tempo: '/tune/tempo',
};

/** Current session state as OSC messages (sent when a bridge connects). */
export function buildOscStateMessages(store) {
  const project = store.project;
  const messages = [];
  project.tracks.forEach((track, index) => {
    const n = index + 1;
    messages.push({ address: OSC_ADDRESSES.trackFader(n), args: [Math.max(0, Math.min(1, (track.volumeDb + 60) / 66))] });
    messages.push({ address: OSC_ADDRESSES.trackPan(n), args: [track.pan || 0] });
    messages.push({ address: OSC_ADDRESSES.trackMute(n), args: [track.mute ? 1 : 0] });
    messages.push({ address: OSC_ADDRESSES.trackSolo(n), args: [track.solo ? 1 : 0] });
    messages.push({ address: OSC_ADDRESSES.trackName(n), args: [track.name] });
  });
  messages.push({ address: OSC_ADDRESSES.masterVolume, args: [Math.max(0, Math.min(1, (project.master.volumeDb + 60) / 66))] });
  messages.push({ address: OSC_ADDRESSES.tempo, args: [project.tempo.bpm] });
  return messages;
}

/** Applies an incoming OSC message to the session. Returns true when handled. */
export function applyOscMessage(store, message, app = null) {
  if (!message || !message.address) return false;
  const trackMatch = /^\/tune\/track\/(\d+)\/(fader|pan|mute|solo)$/.exec(message.address);
  if (trackMatch) {
    const track = store.project.tracks[Number(trackMatch[1]) - 1];
    if (!track) return false;
    const value = message.args[0];
    if (trackMatch[2] === 'fader') {
      const norm = Math.max(0, Math.min(1, Number(value) || 0));
      actions.updateTrack(store, track.id, { volumeDb: Math.round((-60 + 66 * norm) * 10) / 10 }, 'OSC fader');
    } else if (trackMatch[2] === 'pan') {
      actions.updateTrack(store, track.id, { pan: Math.max(-1, Math.min(1, Number(value) || 0)) }, 'OSC pan');
    } else if (trackMatch[2] === 'mute') {
      actions.updateTrack(store, track.id, { mute: !!Number(value) }, 'OSC mute');
    } else if (trackMatch[2] === 'solo') {
      actions.updateTrack(store, track.id, { solo: !!Number(value) }, 'OSC solo');
    }
    return true;
  }
  if (message.address === OSC_ADDRESSES.masterVolume) {
    const norm = Math.max(0, Math.min(1, Number(message.args[0]) || 0));
    actions.updateProject(store, { master: { ...store.project.master, volumeDb: Math.round((-60 + 66 * norm) * 10) / 10 } }, 'OSC master');
    return true;
  }
  if (message.address === OSC_ADDRESSES.tempo) {
    actions.updateTempo(store, message.args[0]);
    return true;
  }
  if (message.address === OSC_ADDRESSES.transportPlay && app) { app.togglePlay?.(); return true; }
  if (message.address === OSC_ADDRESSES.transportStop && app) { app.stop?.(); return true; }
  if (message.address === OSC_ADDRESSES.transportRecord && app) { app.toggleRecord?.(); return true; }
  return false;
}

/** WebSocket ↔ UDP OSC bridge connection (optional; needs a local OSC bridge). */
export function createOscBridge({ store, app, url }) {
  let socket = null;
  return {
    connect() {
      if (typeof WebSocket === 'undefined' || !url) return false;
      try {
        socket = new WebSocket(url);
      } catch (error) {
        return false;
      }
      socket.binaryType = 'arraybuffer';
      socket.onopen = () => {
        for (const msg of buildOscStateMessages(store)) {
          try { socket.send(encodeOscMessage(msg.address, msg.args)); } catch (error) { /* closed */ }
        }
      };
      socket.onmessage = (event) => {
        if (!(event.data instanceof ArrayBuffer)) return;
        const message = decodeOscMessage(new Uint8Array(event.data));
        applyOscMessage(store, message, app);
      };
      return true;
    },
    disconnect() { try { socket?.close(); } catch (error) { /* ignore */ } socket = null; },
    get connected() { return socket && socket.readyState === 1; },
  };
}

/** EuCon-style control profile: common commands mapped to Tune's transport/mixer. */
export const EUCON_PROFILE = [
  { id: 'fader', eucon: 'Channel Fader', tune: 'track.volumeDb', kind: 'fader' },
  { id: 'pan', eucon: 'Channel Pan', tune: 'track.pan', kind: 'knob' },
  { id: 'mute', eucon: 'Channel Mute', tune: 'track.mute', kind: 'switch' },
  { id: 'solo', eucon: 'Channel Solo', tune: 'track.solo', kind: 'switch' },
  { id: 'bank', eucon: 'Bank Select', tune: 'mixer.bank', kind: 'bank' },
  { id: 'play', eucon: 'Transport Play', tune: 'transport.play', kind: 'switch' },
  { id: 'stop', eucon: 'Transport Stop', tune: 'transport.stop', kind: 'switch' },
  { id: 'record', eucon: 'Transport Record', tune: 'transport.record', kind: 'switch' },
  { id: 'master', eucon: 'Monitor Level', tune: 'master.volumeDb', kind: 'fader' },
];

/** EuCon-style JSON command applied over a WebSocket bridge. */
export function applyEuconCommand(store, command, app = null) {
  if (!command || typeof command !== 'object') return false;
  const strip = Number(command.strip) || 0;
  const track = store.project.tracks[strip];
  const value = Number(command.value);
  return applyOscMessage(store, (() => {
    const n = strip + 1;
    if (command.control === 'fader' && track) return { address: OSC_ADDRESSES.trackFader(n), args: [value] };
    if (command.control === 'pan' && track) return { address: OSC_ADDRESSES.trackPan(n), args: [value] };
    if (command.control === 'mute' && track) return { address: OSC_ADDRESSES.trackMute(n), args: [value ? 1 : 0] };
    if (command.control === 'solo' && track) return { address: OSC_ADDRESSES.trackSolo(n), args: [value ? 1 : 0] };
    if (command.control === 'master') return { address: OSC_ADDRESSES.masterVolume, args: [value] };
    if (command.control === 'play') return { address: OSC_ADDRESSES.transportPlay, args: [] };
    if (command.control === 'stop') return { address: OSC_ADDRESSES.transportStop, args: [] };
    if (command.control === 'record') return { address: OSC_ADDRESSES.transportRecord, args: [] };
    return null;
  })(), app);
}

// ── network audio (Dante / AES67) channel map ─────────────────────────────
export const NETWORK_PROTOCOLS = ['Dante', 'AES67', 'AVB'];

/** Default network-audio configuration stored in the project. */
export function defaultNetworkAudio() {
  return {
    enabled: false,
    protocol: 'Dante',
    device: 'Dante Virtual Soundcard',
    sampleRate: 48000,
    channels: 32,
    latencyMs: 1,
    outputs: {}, // channel number (1-based) → { trackId | 'master' }
  };
}

/** Assigns a track (or 'master') to a network output channel. */
export function setNetworkRoute(project, channel, target) {
  const network = { ...defaultNetworkAudio(), ...(project.networkAudio || {}) };
  const outputs = { ...network.outputs };
  if (!target) delete outputs[channel];
  else outputs[channel] = target;
  return { ...network, outputs };
}
