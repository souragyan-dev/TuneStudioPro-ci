// Shortcuts & Macros — modelled on Logic Pro's Key Commands window (category
// sidebar, searchable command list, "press new key combination" area) and
// Studio One's Macro Organizer (macro list, ordered command steps, command
// browser, one key per macro). Stored on this device.

import { el, openDialog, toast } from '../controls.js';
import * as tools from '../projecttools.js';
import { comboOf } from './keys.js';
import {
  COMMANDS, COMMAND_GROUPS, allMacros, commandEntries, commandLabel,
  loadUserMacros, runMacro, saveUserMacros,
} from '../macros.js';

const isMacPlatform = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');

function formatCombo(combo) {
  if (!combo) return '';
  return String(combo).split('+').map((part) => {
    const lower = part.toLowerCase();
    if (lower === 'mod') return isMacPlatform ? '⌘' : 'Ctrl';
    if (lower === 'shift') return isMacPlatform ? '⇧' : 'Shift';
    if (lower === 'alt') return isMacPlatform ? '⌥' : 'Alt';
    if (lower === 'space') return 'Space';
    if (part.length === 1) return part.toUpperCase();
    return part;
  }).join(isMacPlatform ? ' ' : '+');
}

export function openShortcutsDialog({ store, engine, app }) {
  const ctx = { store, engine, app };
  let shortcuts = tools.loadShortcuts();
  let tab = 'keys';
  let category = 'All';
  let search = '';
  let selectedId = null;
  let recordingId = null;
  let selectedMacroKey = null;
  let draft = null;
  let macroBrowserCategory = 'Tracks';
  let macroBrowserSearch = '';
  let statusMessage = '';

  const body = el('div', { class: 'sc-body sc-layout' });

  function saveShortcuts(next) {
    shortcuts = next;
    tools.saveShortcuts(shortcuts);
  }

  function assignShortcut(shortcutId, combo) {
    const next = { ...shortcuts };
    if (combo) {
      const lower = combo.toLowerCase();
      for (const [otherId, otherCombo] of Object.entries(next)) {
        if (otherId !== shortcutId && otherCombo && String(otherCombo).toLowerCase() === lower) {
          next[otherId] = '';
          toast(`Shortcut moved from "${commandLabel(otherId)}"`);
        }
      }
    }
    next[shortcutId] = combo;
    saveShortcuts(next);
  }

  const captureHandler = (event) => {
    if (!recordingId) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.key === 'Escape') { recordingId = null; render(); return; }
    if (['Control', 'Meta', 'Shift', 'Alt'].includes(event.key)) return;
    const id = recordingId;
    if ((event.key === 'Backspace' || event.key === 'Delete') && !event.metaKey && !event.ctrlKey && !event.altKey) {
      recordingId = null;
      assignShortcut(id, '');
      render();
      return;
    }
    recordingId = null;
    assignShortcut(id, comboOf(event));
    render();
  };
  window.addEventListener('keydown', captureHandler, true);

  function comboKeyFor(entry) {
    return shortcuts[entry.shortcutId] || '';
  }

  function findConflicts() {
    const counts = new Map();
    for (const entry of commandEntries()) {
      const combo = comboKeyFor(entry).toLowerCase();
      if (!combo) continue;
      counts.set(combo, (counts.get(combo) || 0) + 1);
    }
    return counts;
  }

  // ── Key Commands tab (Logic style) ───────────────────────────────────────
  function renderKeyCommands() {
    const conflicts = findConflicts();
    const entries = commandEntries();
    const categories = ['All', ...COMMAND_GROUPS, 'Macros'];
    const counts = new Map();
    for (const entry of entries) counts.set(entry.group, (counts.get(entry.group) || 0) + 1);

    const sidebar = el('div', { class: 'kc-sidebar' });
    for (const name of categories) {
      const count = name === 'All' ? entries.length : (counts.get(name) || 0);
      sidebar.append(el('button', {
        class: `kc-category${category === name ? ' active' : ''}`,
        onclick: () => { category = name; render(); },
      }, el('span', {}, name), el('span', { class: 'kc-count' }, String(count))));
    }

    const filtered = entries.filter((entry) => {
      if (category !== 'All' && entry.group !== category) return false;
      if (!search) return true;
      const needle = search.toLowerCase();
      return entry.label.toLowerCase().includes(needle)
        || entry.group.toLowerCase().includes(needle)
        || entry.id.toLowerCase().includes(needle)
        || formatCombo(comboKeyFor(entry)).toLowerCase().includes(needle);
    });

    const listHead = el('div', { class: 'kc-row kc-head' },
      el('span', { class: 'kc-col-command' }, 'Command'),
      el('span', { class: 'kc-col-group' }, 'Category'),
      el('span', { class: 'kc-col-key' }, 'Shortcut'),
      el('span', { class: 'kc-col-warn' }, ''),
    );
    const rows = el('div', { class: 'kc-list', role: 'listbox' });
    rows.append(listHead);
    for (const entry of filtered) {
      const combo = comboKeyFor(entry);
      const conflict = combo && (conflicts.get(combo.toLowerCase()) || 0) > 1;
      const selected = selectedId === entry.shortcutId;
      rows.append(el('div', {
        class: `kc-row${selected ? ' selected' : ''}${conflict ? ' conflict' : ''}`,
        role: 'option', title: entry.hint || entry.label,
        onclick: () => { selectedId = entry.shortcutId; render(); },
        ondblclick: () => { recordingId = entry.id; render(); },
      },
      el('span', { class: 'kc-col-command' }, entry.label),
      el('span', { class: 'kc-col-group' }, entry.group),
      el('span', { class: 'kc-col-key' }, combo ? formatCombo(combo) : '—'),
      el('span', { class: 'kc-col-warn' }, conflict ? '!' : '')));
    }
    if (!filtered.length) rows.append(el('div', { class: 'hint-text', style: { padding: '12px' } }, 'No commands match that search.'));

    const selectedEntry = entries.find((entry) => entry.shortcutId === selectedId) || null;
    const detail = el('div', { class: 'kc-detail' });
    if (selectedEntry) {
      const combo = comboKeyFor(selectedEntry);
      const recording = recordingId === selectedEntry.id;
      detail.append(
        el('div', { class: 'kc-detail-info' },
          el('div', { class: 'kc-detail-title' }, selectedEntry.label),
          el('div', { class: 'kc-detail-hint' }, selectedEntry.hint || `${selectedEntry.group} command`)),
        el('div', { class: 'kc-detail-capture' },
          recording
            ? el('div', { class: 'kc-press active' }, 'Press new key combination… (Esc cancels, Delete clears)')
            : el('button', {
              class: 'kc-press',
              onclick: () => { recordingId = selectedEntry.id; render(); },
            }, combo ? `Shortcut: ${formatCombo(combo)} — press to change` : 'Press new key combination…'),
          combo && !recording
            ? el('button', { class: 'btn sm ghost', onclick: () => { assignShortcut(selectedEntry.id, ''); render(); } }, 'Clear')
            : null,
        ),
      );
    } else {
      detail.append(el('div', { class: 'hint-text' }, 'Select a command to view it and assign a new key combination (double-click a row to capture keys right away).'));
    }

    return el('div', { class: 'kc-window' },
      sidebar,
      el('div', { class: 'kc-main' },
        el('div', { class: 'kc-toolbar' },
          el('input', {
            class: 'input sc-search', type: 'search', placeholder: 'Search commands, keys…', value: search,
            oninput: (e) => {
              search = e.target.value;
              const pos = e.target.selectionStart;
              render();
              const next = body.querySelector('.kc-toolbar .sc-search');
              if (next) { next.focus(); next.setSelectionRange(pos, pos); }
            },
          }),
          el('span', { class: 'hint-text' }, `${filtered.length} of ${entries.length} commands`),
        ),
        rows,
        detail,
      ),
    );
  }

  // ── Macro Organizer tab (Studio One style) ───────────────────────────────
  function selectMacro(macro) {
    selectedMacroKey = macro ? macro.shortcutId : '__new__';
    draft = macro
      ? { id: macro.builtin ? null : macro.id, builtin: !!macro.builtin, name: macro.builtin ? `${macro.name} copy` : macro.name, description: macro.description || '', steps: [...(macro.steps || [])] }
      : { id: null, builtin: false, name: '', description: '', steps: [] };
    statusMessage = '';
    render();
  }

  function renderMacroOrganizer() {
    const macros = allMacros();
    const list = el('div', { class: 'mo-list' },
      el('div', { class: 'mo-list-head' },
        el('span', { class: 'mo-panel-title' }, 'Macro Organizer'),
        el('button', { class: 'btn sm active', onclick: () => selectMacro(null) }, '＋ New'),
      ));
    for (const macro of macros) {
      const key = shortcuts[macro.shortcutId] || '';
      const selected = selectedMacroKey === macro.shortcutId || (selectedMacroKey === '__new__' && draft?.id === macro.id);
      list.append(el('div', {
        class: `mo-item${selected ? ' selected' : ''}`,
        onclick: () => selectMacro(macro),
      },
      el('div', { class: 'mo-item-name' }, macro.name, macro.builtin ? el('span', { class: 'mo-tag' }, 'factory') : el('span', { class: 'mo-tag user' }, 'user')),
      el('div', { class: 'mo-item-meta' }, `${macro.steps.length} command${macro.steps.length === 1 ? '' : 's'}${key ? ` · ${formatCombo(key)}` : ''}`)));
    }
    if (selectedMacroKey === '__new__') {
      list.append(el('div', { class: 'mo-item selected' },
        el('div', { class: 'mo-item-name' }, 'New macro'), el('div', { class: 'mo-item-meta' }, 'not saved yet')));
    }

    const pane = el('div', { class: 'mo-editor' });
    if (!draft) {
      pane.append(el('div', { class: 'hint-text' }, 'Pick a macro on the left, or press “New” to build one from commands. A macro runs a sequence of commands from a single key.'));
      return el('div', { class: 'mo-window' }, list, pane);
    }

    const macroShortcut = draft.id ? (shortcuts[`macro:${draft.id}`] || '') : '';
    const nameInput = el('input', { class: 'input', placeholder: 'Macro name', value: draft.name, oninput: (e) => { draft.name = e.target.value; } });
    const descInput = el('input', { class: 'input', placeholder: 'Description (optional)', value: draft.description, oninput: (e) => { draft.description = e.target.value; } });
    const shortcutButton = el('button', {
      class: 'btn sm',
      title: 'Click then press the key combination for this macro',
      onclick: () => {
        if (!draft.id) { toast('Save the macro first, then assign its shortcut'); return; }
        recordingId = `macro:${draft.id}`;
        render();
      },
    }, macroShortcut ? `Shortcut: ${formatCombo(macroShortcut)}` : 'Assign shortcut…');

    const stepsList = el('div', { class: 'macro-steps' });
    if (!draft.steps.length) stepsList.append(el('div', { class: 'hint-text' }, 'No commands yet — add commands from the browser below.'));
    draft.steps.forEach((stepId, index) => {
      stepsList.append(el('div', { class: 'macro-step' },
        el('span', { class: 'macro-step-index' }, String(index + 1)),
        el('span', { class: 'macro-step-label' }, commandLabel(stepId)),
        el('button', {
          class: 'btn sm ghost', title: 'Move up',
          onclick: () => {
            if (index === 0) return;
            const steps = draft.steps.slice();
            [steps[index - 1], steps[index]] = [steps[index], steps[index - 1]];
            draft.steps = steps; render();
          },
        }, '↑'),
        el('button', {
          class: 'btn sm ghost', title: 'Move down',
          onclick: () => {
            if (index === draft.steps.length - 1) return;
            const steps = draft.steps.slice();
            [steps[index + 1], steps[index]] = [steps[index], steps[index + 1]];
            draft.steps = steps; render();
          },
        }, '↓'),
        el('button', {
          class: 'btn sm ghost', title: 'Remove step',
          onclick: () => { draft.steps = draft.steps.filter((_, i) => i !== index); render(); },
        }, '✕')));
    });

    // command browser
    const categories = ['All', ...COMMAND_GROUPS];
    const catSelect = el('select', { class: 'input', onchange: (e) => { macroBrowserCategory = e.target.value; render(); } });
    for (const name of categories) {
      const option = el('option', { value: name }, name);
      if (name === macroBrowserCategory) option.selected = true;
      catSelect.append(option);
    }
    const searchInput = el('input', {
      class: 'input', type: 'search', placeholder: 'Find a command…', value: macroBrowserSearch,
      oninput: (e) => { macroBrowserSearch = e.target.value; render(); const next = body.querySelector('.mo-browser .sc-search'); if (next) next.focus(); },
    });
    const browserList = el('div', { class: 'mo-browser-list' });
    const commands = COMMANDS.filter((cmd) => cmd.id !== 'shortcuts')
      .filter((cmd) => macroBrowserCategory === 'All' || cmd.group === macroBrowserCategory)
      .filter((cmd) => !macroBrowserSearch || cmd.label.toLowerCase().includes(macroBrowserSearch.toLowerCase()) || cmd.id.toLowerCase().includes(macroBrowserSearch.toLowerCase()));
    for (const cmd of commands) {
      browserList.append(el('div', { class: 'mo-browser-row' },
        el('span', { class: 'mo-browser-label' }, cmd.label),
        el('span', { class: 'mo-browser-group' }, cmd.group),
        el('button', {
          class: 'btn sm', title: 'Add as next step',
          onclick: () => { draft.steps = [...draft.steps, cmd.id]; render(); },
        }, '＋')));
    }

    const saveButton = el('button', {
      class: 'btn sm active',
      onclick: () => {
        const name = String(draft.name || '').trim();
        if (!name) { toast('Give the macro a name'); return; }
        if (!draft.steps.length) { toast('Add at least one command'); return; }
        const list = loadUserMacros();
        const entry = {
          id: draft.id || `mac-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`,
          name: name.slice(0, 60),
          description: String(draft.description || '').trim().slice(0, 160),
          steps: [...draft.steps],
        };
        const index = list.findIndex((item) => item.id === entry.id);
        if (index >= 0) list[index] = entry; else list.push(entry);
        saveUserMacros(list);
        draft = { ...entry, builtin: false };
        selectedMacroKey = `macro:${entry.id}`;
        statusMessage = `Macro “${entry.name}” saved`;
        toast(statusMessage);
        render();
      },
    }, draft.builtin ? 'Save as new macro' : 'Save macro');

    pane.append(
      el('div', { class: 'mo-editor-head' },
        el('div', { class: 'mo-panel-title' }, draft.builtin ? 'Factory macro (copy)' : (draft.id ? 'Edit macro' : 'New macro')),
        el('span', { style: { flex: '1' } }),
        draft.id ? el('button', {
          class: 'btn sm', title: 'Run this macro now',
          onclick: () => {
            const macro = allMacros().find((m) => m.id === draft.id);
            if (!macro) return;
            const ran = runMacro(macro, ctx);
            statusMessage = ran ? `Ran “${macro.name}”` : `Could not run “${macro.name}”`;
            toast(statusMessage);
            render();
          },
        }, 'Run') : null,
      ),
      el('div', { class: 'mo-fields' },
        el('label', { class: 'mini-label' }, 'Name'), nameInput,
        el('label', { class: 'mini-label' }, 'Description'), descInput,
        el('label', { class: 'mini-label' }, 'Shortcut'), el('div', { class: 'mo-shortcut-row' }, shortcutButton),
      ),
      statusMessage ? el('div', { class: 'hint-text sc-message' }, statusMessage) : null,
      el('div', { class: 'mo-columns' },
        el('div', { class: 'mo-steps-pane' },
          el('div', { class: 'mini-label' }, 'Macro steps (run top to bottom)'),
          stepsList),
        el('div', { class: 'mo-browser' },
          el('div', { class: 'mini-label' }, 'Command browser'),
          el('div', { class: 'mo-browser-controls' }, catSelect, searchInput),
          browserList)),
      el('div', { class: 'mo-actions' },
        saveButton,
        draft.id ? el('button', {
          class: 'btn sm ghost', title: 'Delete this macro',
          onclick: () => {
            const list = loadUserMacros().filter((item) => item.id !== draft.id);
            saveUserMacros(list);
            const next = { ...shortcuts };
            delete next[`macro:${draft.id}`];
            saveShortcuts(next);
            draft = null; selectedMacroKey = null;
            toast('Macro deleted');
            render();
          },
        }, 'Delete') : null,
        draft.builtin ? el('button', {
          class: 'btn sm ghost', title: 'Open a clean new macro instead',
          onclick: () => selectMacro(null),
        }, 'New blank') : null,
      ),
    );
    return el('div', { class: 'mo-window' }, list, pane);
  }

  function render() {
    body.replaceChildren();
    const tabs = el('div', { class: 'sc-tabs' },
      el('button', { class: `sc-tab${tab === 'keys' ? ' active' : ''}`, onclick: () => { tab = 'keys'; render(); } }, 'Key Commands'),
      el('button', { class: `sc-tab${tab === 'macros' ? ' active' : ''}`, onclick: () => { tab = 'macros'; render(); } }, 'Macro Organizer'),
      el('span', { style: { flex: '1' } }),
      el('span', { class: 'hint-text' }, recordingId ? 'Listening for keys… (Esc cancels)' : 'Changes are saved on this device'),
    );
    body.append(tabs, tab === 'keys' ? renderKeyCommands() : renderMacroOrganizer());
  }

  const dlg = openDialog({
    title: 'Shortcuts & Macros',
    body,
    width: 'min(980px, 100%)',
    footer: [
      el('button', {
        class: 'btn sm',
        onclick: () => {
          const defaults = { ...tools.DEFAULT_SHORTCUTS };
          for (const [id, combo] of Object.entries(shortcuts)) {
            if (id.startsWith('macro:') && combo) defaults[id] = combo;
          }
          saveShortcuts(defaults);
          render();
          toast('Shortcuts reset to defaults');
        },
      }, 'Reset shortcuts'),
      el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Done'),
    ],
  });

  const originalClose = dlg.close;
  dlg.close = () => {
    window.removeEventListener('keydown', captureHandler, true);
    originalClose();
  };
  const offProject = store.on('project', () => {
    if (!dlg.root.isConnected || recordingId) return;
    if (tab === 'macros' && draft) return; // don't clobber an unsaved draft
    render();
  });
  const closeWithCleanup = dlg.close;
  dlg.close = () => {
    if (typeof offProject === 'function') offProject();
    closeWithCleanup();
  };
  render();
  return dlg;
}

export { formatCombo };
