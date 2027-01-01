// Bridge to the native desktop host (JUCE WebView: native integration API).
//
// In the browser preview window.__JUCE__ does not exist, so createHostBridge()
// returns null and the page runs with its WebAudio engine, exactly as before.
// Inside Tune Studio Pro (macOS / Windows) the bridge carries the project to the
// C++ engine and brings position, meters and file dialogs back.

export function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + chunk)));
  }
  return btoa(binary);
}

export function float32ToBase64(array) {
  return bytesToBase64(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
}

export function base64ToBytes(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function createHostBridge() {
  const backend = (typeof window !== 'undefined' && window.__JUCE__) ? window.__JUCE__.backend : null;
  if (!backend) return null;

  const listeners = [];
  const emit = (payload) => {
    if (!payload || typeof payload !== 'object') return;
    for (const fn of [...listeners]) {
      try { fn(payload); } catch (error) { console.warn('host listener failed', error); }
    }
  };

  if (typeof backend.addEventListener === 'function') {
    backend.addEventListener('host', emit);
  } else if (typeof window.addEventListener === 'function') {
    window.addEventListener('host', (event) => emit(event.detail !== undefined ? event.detail : event));
  }

  return {
    native: true,
    onMessage(fn) { listeners.push(fn); },
    send(type, payload = {}) {
      if (typeof backend.emitEvent === 'function') backend.emitEvent('ui', { type, ...payload });
    },
    saveFile(name, bytes, mime = 'application/octet-stream') {
      this.send('saveFile', { name, data: bytesToBase64(bytes), mime });
    },
    openFile() {
      this.send('openFile', {});
    },
    audioInfo() {
      this.send('audioInfo', {});
    },
    setAudioDevice(patch) {
      this.send('setAudioDevice', patch);
    },
    scanPlugins() {
      this.send('scanPlugins', {});
    },
    openPluginEditor(insertId) {
      this.send('pluginEditor', { insertId });
    },
    requestPluginState(insertId) {
      this.send('pluginState', { insertId });
    },
    recordStart(options) {
      this.send('recordStart', options || {});
    },
    recordStop() {
      this.send('recordStop', {});
    },
    openMixerWindow() {
      this.send('openMixerWindow', {});
    },
    closeMixerWindow() {
      this.send('closeMixerWindow', {});
    },
  };
}
