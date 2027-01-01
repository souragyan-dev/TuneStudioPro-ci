// Keyboard shortcuts (Studio One / Pro Tools conventions). The key map can be
// customised in Shortcuts & Macros and is stored on this device; every key runs
// a command from the shared macro registry, so macros can be bound like any
// other command.

import { toast } from '../controls.js';
import * as actions from '../actions.js';
import { loadShortcuts } from '../projecttools.js';
import { hasCommand, runShortcut } from '../macros.js';

export function comboOf(event) {
  const mod = event.metaKey || event.ctrlKey;
  const code = event.code || '';
  let key = event.key;
  // Option/Alt changes event.key on macOS ("ƒ" instead of "f"), so physical
  // key codes are used for letters, digits and function keys.
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3).toLowerCase();
  else if (/^Digit[0-9]$/.test(code)) key = code.slice(5);
  else if (/^F\d{1,2}$/.test(code)) key = code;
  else if (key === ' ') key = 'Space';
  else if (key.length === 1) key = key.toLowerCase();
  const parts = [];
  if (mod) parts.push('mod');
  // Shift is part of the combo for letters/F-keys/arrows; on symbol keys like
  // "+" it is just how the character is typed.
  if (event.shiftKey && !(key.length === 1 && !/[a-z0-9]/i.test(key))) parts.push('shift');
  if (event.altKey) parts.push('alt');
  parts.push(key);
  return parts.join('+');
}

export function createKeys({ store, engine, app }) {
  const ctx = { store, engine, app };

  function isTyping(event) {
    const target = event.target;
    if (!target) return false;
    if (target.isContentEditable) return true;
    const tag = target.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag === 'INPUT') {
      const type = (target.getAttribute('type') || 'text').toLowerCase();
      return !['button', 'submit', 'checkbox', 'radio', 'range', 'file'].includes(type);
    }
    return false;
  }

  window.addEventListener('keydown', (event) => {
    if (isTyping(event)) return;
    const mod = event.metaKey || event.ctrlKey;
    const combo = comboOf(event);
    const shortcuts = loadShortcuts();

    // customised and default shortcuts (commands and macros share one map)
    for (const [id, key] of Object.entries(shortcuts)) {
      if (!key || !hasCommand(id)) continue;
      if (combo.toLowerCase() === String(key).toLowerCase()) {
        event.preventDefault();
        runShortcut(id, ctx);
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
    if (event.key === 'Backspace') runShortcut('delete', ctx);
  });
}
