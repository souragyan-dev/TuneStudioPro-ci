// Detached mixer window (?mixer=1): a second window meant for the other
// display. It mirrors the main window's project and meters through the
// session bridge and sends every fader / pan / mute / insert command back to
// the main window, which owns the project and the audio engine.

import { el } from './controls.js';
import { createMixerUI } from './ui/mixer.js';
import { openTrackStyleMenu } from './ui/trackstyle.js';
import { SESSION_CHANNEL } from './sessionbridge.js';

class RemoteStore {
  constructor() {
    this.project = { name: 'Tune Studio Pro', tracks: [], master: { volumeDb: 0, reverbReturnDb: -8 } };
    this.selection = { trackId: null, trackIds: [], clipIds: [] };
    this.transport = { playing: false, recording: false, positionSample: 0 };
    this.listeners = new Map();
    this.view = 'mix';
    this._positionTicks = 0;
  }

  on(topic, fn) {
    if (!this.listeners.has(topic)) this.listeners.set(topic, new Set());
    this.listeners.get(topic).add(fn);
    return () => this.listeners.get(topic)?.delete(fn);
  }

  emit(topic, payload) {
    const set = this.listeners.get(topic);
    if (set) for (const fn of [...set]) fn(payload);
  }

  findTrack(trackId) {
    return this.project.tracks.find((t) => t.id === trackId) || null;
  }

  positionTicks() {
    return this._positionTicks;
  }

  selectTrack(trackId, additive = false) {
    if (additive) {
      const ids = this.selection.trackIds || [];
      const next = ids.includes(trackId) ? ids.filter((id) => id !== trackId) : [...ids, trackId];
      this.selection = { ...this.selection, trackId, trackIds: next, clipIds: [] };
    } else {
      this.selection = { ...this.selection, trackId, trackIds: trackId ? [trackId] : [], clipIds: [] };
    }
    this.emit('selection');
  }

  // Fallback for actions that mutate locally (track colour menu); the next
  // state broadcast from the main window replaces the mirrored project.
  do(label, mutator) {
    const draft = structuredClone(this.project);
    try { mutator(draft); } catch (error) { return; }
    this.project = draft;
    this.emit('project', { label });
  }

  applyState(state) {
    this.project = state.project;
    this.selection = {
      trackId: state.selection?.trackId ?? null,
      trackIds: state.selection?.trackIds || [],
      clipIds: state.selection?.clipIds || [],
      insertIndex: state.selection?.insertIndex ?? null,
    };
    this.transport = { ...this.transport, ...(state.transport || {}) };
    this._positionTicks = state.positionTicks || 0;
    this.view = state.view || 'mix';
    this.emit('project');
    this.emit('selection');
    this.emit('transport');
  }
}

export function startDetachedMixer() {
  const remote = new RemoteStore();
  const remoteEngine = {
    ready: true,
    meters: { trackPeaks: [], masterPeakL: 0, masterPeakR: 0, lufsM: -Infinity, lufsS: -Infinity, lufsI: -Infinity, truePeak: 0, cpu: 0 },
    liveTrack() {},
    liveMaster() {},
  };
  const remoteApp = {};

  document.title = 'Tune Mixer · Tune Studio Pro';
  document.body.classList.add('dm-body');
  document.body.replaceChildren();

  const statusText = el('span', { class: 'dm-status-text' }, 'Waiting for the main Tune Studio Pro window…');
  const statusDot = el('span', { class: 'dm-dot waiting' });
  const projectName = el('span', { class: 'dm-project' }, 'Tune Studio Pro');
  const displayTag = el('span', { class: 'dm-display' }, 'Second display · Mixer');
  const btnFocus = el('button', {
    class: 'btn sm ghost', title: 'Bring the main timeline window to the front',
    onclick: () => { try { window.opener?.focus(); } catch (error) { /* ignore */ } },
  }, 'Main window');
  const btnClose = el('button', {
    class: 'btn sm ghost', title: 'Close the mixer window',
    onclick: () => window.close(),
  }, '✕');

  const header = el('header', { class: 'dm-header' },
    el('div', { class: 'dm-title-group' }, statusDot, el('span', { class: 'dm-title' }, 'TUNE MIXER'), projectName, displayTag),
    el('div', { class: 'dm-spacer' }),
    statusText, btnFocus, btnClose,
  );
  const host = el('div', { id: 'mixer', class: 'mixer-view dm-mixer' });
  document.body.append(header, host);

  const channel = new BroadcastChannel(SESSION_CHANNEL);
  const send = (action, payload = {}) => channel.postMessage({ type: 'command', action, ...payload });

  const ops = {
    selectTrack: (trackId) => { remote.selectTrack(trackId); send('selectTrack', { trackId }); },
    commitParameter: (trackId, param, value, points) => {
      remote.do('Commit parameter', (draft) => {
        const tr = draft.tracks.find((t) => t.id === trackId);
        if (!tr) return;
        if (param === 'volume') tr.volumeDb = value;
        else if (param === 'pan') tr.pan = value;
      });
      send('commitParameter', { trackId, param, value, points: points || [] });
    },
    setSend: (trackId, sendId, value) => {
      remote.do('Set send', (draft) => {
        const tr = draft.tracks.find((t) => t.id === trackId);
        if (tr && tr.sends) tr.sends[sendId] = value;
      });
      send('setSend', { trackId, sendId, value });
    },
    updateTrack: (trackId, patch, label) => {
      remote.do(label || 'Edit track', (draft) => {
        const tr = draft.tracks.find((t) => t.id === trackId);
        if (tr) Object.assign(tr, patch);
      });
      send('updateTrack', { trackId, patch, label });
    },
    addInsert: (trackId, type) => send('addInsert', { trackId, type }),
    toggleInsertBypass: (trackId, insertId) => send('toggleInsertBypass', { trackId, insertId }),
    updateProject: (patch, label) => {
      remote.do(label || 'Edit project', (draft) => { Object.assign(draft, patch); });
      send('updateProject', { patch, label });
    },
    openInsert: (trackId, insert) => send('openInsert', { trackId, insertId: insert.id }),
    openStyleMenu: (args) => openTrackStyleMenu({ store: remote, ...args }),
    liveTrack: (trackId, patch) => send('liveTrack', { trackId, patch }),
    liveMaster: (volumeDb) => send('liveMaster', { volumeDb }),
    positionTicks: () => remote.positionTicks(),
    isPlaying: () => !!remote.transport.playing,
  };

  const mixerUI = createMixerUI({ store: remote, engine: remoteEngine, app: remoteApp, ops });

  let firstState = false;
  channel.onmessage = (event) => {
    const message = event.data;
    if (!message || typeof message !== 'object') return;
    if (message.type === 'state') {
      if (!firstState) {
        firstState = true;
        statusDot.classList.remove('waiting');
        statusDot.classList.add('connected');
        statusText.textContent = 'Connected · changes sync with the main window';
      }
      remote.applyState(message);
      projectName.textContent = message.project?.name || 'Project';
      if (message.view === 'mix') displayTag.textContent = 'Second display · Mixer';
    } else if (message.type === 'meters') {
      remoteEngine.meters = { ...remoteEngine.meters, ...(message.meters || {}) };
    }
  };

  const frame = (now) => {
    mixerUI.tick(now);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  const hello = setInterval(() => {
    channel.postMessage({ type: 'hello' });
    if (firstState) clearInterval(hello);
  }, 600);
  channel.postMessage({ type: 'hello' });

  window.addEventListener('beforeunload', () => {
    try { channel.postMessage({ type: 'bye' }); channel.close(); } catch (error) { /* ignore */ }
  });

  window.tune = { store: remote, engine: remoteEngine, app: remoteApp, detachedMixer: true };
}
