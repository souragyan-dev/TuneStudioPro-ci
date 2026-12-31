// Keyboard shortcuts (Studio One / Pro Tools conventions). The key map can be
// customised in Project Manager → Shortcuts and is stored on this device.

import { toast } from '../controls.js';
import * as actions from '../actions.js';
import { loadShortcuts } from '../projecttools.js';

export function comboOf(event) {
  const mod = event.metaKey || event.ctrlKey;
  const parts = [];
  if (mod) parts.push('mod');
  if (event.shiftKey) parts.push('shift');
  let key = event.key;
  if (key === ' ') key = 'Space';
  else if (key.length === 1) key = key.toLowerCase();
  parts.push(key);
  return parts.join('+');
}

export function createKeys({ store, app }) {
  function isTyping(event) {
    const tag = event.target?.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable;
  }

  const handlers = {
    play: () => app.togglePlay(),
    record: () => app.toggleRecord(),
    loop: () => actions.setLoop(store, { enabled: !store.project.loop.enabled }),
    split: () => { if (!actions.splitAtPlayhead(store)) toast('Nothing to split at the playhead'); },
    duplicate: () => actions.duplicateSelectedClips(store),
    delete: () => actions.deleteSelectedClips(store),
    mute: () => {
      const track = store.findTrack(store.selection.trackId);
      if (track) actions.updateTrack(store, track.id, { mute: !track.mute }, 'Mute');
    },
    save: () => app.saveProject(),
    undo: () => app.undo(),
    redo: () => app.redo(),
    voice: () => app.openVoice(),
    mix: () => app.setView(store.view === 'mix' ? 'arrange' : 'mix'),
    zoomIn: () => app.zoom(1),
    zoomOut: () => app.zoom(-1),
    start: () => app.locateStart(),
  };

  window.addEventListener('keydown', (event) => {
    if (isTyping(event)) return;
    const mod = event.metaKey || event.ctrlKey;
    const combo = comboOf(event);
    const shortcuts = loadShortcuts();

    // user-remapped shortcuts first
    for (const [id, key] of Object.entries(shortcuts)) {
      if (!handlers[id] || !key) continue;
      if (combo.toLowerCase() === String(key).toLowerCase()) {
        event.preventDefault();
        handlers[id]();
        return;
      }
    }

    if (mod && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      app.redo();
      return;
    }
    if (mod && event.key.toLowerCase() === 'c') {
      const count = actions.copySelectedClips(store);
      if (count) toast(`${count} clip${count > 1 ? 's' : ''} copied`);
      return;
    }
    if (mod && event.key.toLowerCase() === 'v') {
      const count = actions.pasteClips(store);
      if (count) toast(`${count} clip${count > 1 ? 's' : ''} pasted`);
      return;
    }
    if (mod) return;
    if (event.key === 'Backspace') handlers.delete();
  });
}
