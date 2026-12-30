// Keyboard shortcuts (Studio One / Pro Tools conventions).

import { toast } from '../controls.js';
import * as actions from '../actions.js';

export function createKeys({ store, app }) {
  function isTyping(event) {
    const tag = event.target?.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable;
  }

  window.addEventListener('keydown', (event) => {
    if (isTyping(event)) return;
    const mod = event.metaKey || event.ctrlKey;

    if (event.code === 'Space') {
      event.preventDefault();
      app.togglePlay();
      return;
    }
    if (mod && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) app.redo(); else app.undo();
      return;
    }
    if (mod && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      app.redo();
      return;
    }
    if (mod && event.key.toLowerCase() === 's') {
      event.preventDefault();
      app.saveProject();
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
    if (mod && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      app.openVoice();
      return;
    }
    if (mod) return;

    switch (event.key) {
      case 'r':
      case 'R':
        app.toggleRecord();
        break;
      case 'l':
      case 'L':
        actions.setLoop(store, { enabled: !store.project.loop.enabled });
        break;
      case 's':
      case 'S':
        if (!actions.splitAtPlayhead(store)) toast('Nothing to split at the playhead');
        break;
      case 'd':
      case 'D':
        actions.duplicateSelectedClips(store);
        break;
      case 'Delete':
      case 'Backspace':
        actions.deleteSelectedClips(store);
        break;
      case 'Home':
        app.locateStart();
        break;
      case 'm':
      case 'M': {
        const track = store.findTrack(store.selection.trackId);
        if (track) actions.updateTrack(store, track.id, { mute: !track.mute }, 'Mute');
        break;
      }
      case '+':
      case '=':
        app.zoom(1);
        break;
      case '-':
      case '_':
        app.zoom(-1);
        break;
      case 'F3':
        event.preventDefault();
        app.setView(store.view === 'mix' ? 'arrange' : 'mix');
        break;
      default:
        break;
    }
  });
}
