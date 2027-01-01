// Session bridge between the main window (timeline + engine) and the detached
// mixer window on a second display. The main window owns the project and the
// audio engine; the mixer window mirrors state and sends commands back over a
// BroadcastChannel, so both windows stay in sync without any server.

import * as actions from './actions.js';

export const SESSION_CHANNEL = 'tune-studio-session-v1';

/**
 * Creates the main-window side of the bridge. Returns null when the browser
 * has no BroadcastChannel (the second window is unavailable there).
 */
export function createSessionBridge({ store, engine, app }) {
  if (typeof BroadcastChannel === 'undefined') return null;
  const channel = new BroadcastChannel(SESSION_CHANNEL);
  let meterTimer = null;
  let closed = false;

  const post = (message) => {
    if (closed) return;
    try { channel.postMessage(message); } catch (error) { /* ignore */ }
  };

  const transportSnapshot = () => ({
    playing: !!store.transport.playing,
    recording: !!store.transport.recording,
    // no functions or engine handles cross the channel
    positionSample: store.transport.positionSample || 0,
  });

  const postState = () => {
    post({
      type: 'state',
      project: store.project,
      selection: {
        trackId: store.selection.trackId,
        trackIds: [...(store.selection.trackIds || [])],
        clipIds: [...(store.selection.clipIds || [])],
        insertIndex: store.selection.insertIndex ?? null,
      },
      transport: transportSnapshot(),
      positionTicks: typeof store.positionTicks === 'function' ? store.positionTicks() : 0,
      view: store.view,
    });
  };

  const postMeters = () => {
    const meters = engine && engine.meters;
    if (!meters) return;
    post({
      type: 'meters',
      meters: {
        trackPeaks: Array.from(meters.trackPeaks || []),
        masterPeakL: meters.masterPeakL || 0,
        masterPeakR: meters.masterPeakR || 0,
        lufsM: meters.lufsM,
        lufsS: meters.lufsS,
        lufsI: meters.lufsI,
        truePeak: meters.truePeak || 0,
        cpu: meters.cpu || 0,
      },
    });
  };

  const findInsert = (trackId, insertId) => {
    const track = store.findTrack(trackId);
    return { track, insert: track?.inserts.find((i) => i.id === insertId) || null };
  };

  const handleCommand = (message) => {
    switch (message.action) {
      case 'selectTrack':
        store.selectTrack(message.trackId);
        break;
      case 'commitParameter':
        actions.commitParameter(store, message.trackId, message.param, message.value, message.points || []);
        break;
      case 'setSend':
        actions.setSend(store, message.trackId, message.sendId, message.value);
        break;
      case 'updateTrack':
        actions.updateTrack(store, message.trackId, message.patch || {}, message.label || 'Edit track');
        break;
      case 'addInsert':
        actions.addInsert(store, message.trackId, message.type);
        break;
      case 'toggleInsertBypass':
        actions.toggleInsertBypass(store, message.trackId, message.insertId);
        break;
      case 'updateProject':
        actions.updateProject(store, message.patch || {}, message.label || 'Edit project');
        break;
      case 'liveTrack':
        engine.liveTrack?.(message.trackId, message.patch || {});
        break;
      case 'liveMaster':
        engine.liveMaster?.(message.volumeDb);
        break;
      case 'openInsert': {
        const { track, insert } = findInsert(message.trackId, message.insertId);
        if (!track || !insert) break;
        store.selectTrack(track.id);
        if (insert.format === 'VST3' || insert.format === 'AU') app.openPluginEditor?.(insert.id);
        else app.openInsertEditor?.(track.id, insert.id);
        break;
      }
      default:
        break;
    }
  };

  channel.onmessage = (event) => {
    const message = event.data;
    if (!message || typeof message !== 'object') return;
    if (message.type === 'hello') {
      postState();
      postMeters();
    } else if (message.type === 'command') {
      handleCommand(message);
      // the store emits project/selection after actions; selection-only
      // commands also need a fresh snapshot
      postState();
    }
  };

  const stateEvents = ['project', 'selection', 'transport', 'view'];
  for (const topic of stateEvents) store.on(topic, postState);

  meterTimer = setInterval(() => {
    if (store.transport.playing) postMeters();
  }, 50);

  return {
    postState,
    broadcastMeters: postMeters,
    close() {
      closed = true;
      if (meterTimer) clearInterval(meterTimer);
      try { channel.close(); } catch (error) { /* ignore */ }
    },
  };
}
