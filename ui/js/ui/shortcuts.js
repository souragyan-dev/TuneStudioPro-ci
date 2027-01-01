// Shortcuts & Macros editor (Studio One style): rebind any command by pressing
// a key combination, build custom macros from an ordered list of commands,
// duplicate the built-in examples and assign a single key to a whole macro.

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
  let filter = '';
  let recordingId = null;
  let editingMacro = null;
  let macroMessage = '';

  const body = el('div', { class: 'sc-body' });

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
    if (event.key === 'Escape') {
      recordingId = null;
      render();
      return;
    }
    if (['Control', 'Meta', 'Shift', 'Alt'].includes(event.key)) return;
    const id = recordingId;
    if ((event.key === 'Backspace' || event.key === 'Delete') && !event.metaKey && !event.ctrlKey && !event.altKey) {
      recordingId = null;
      assignShortcut(id, '');
      render();
      return;
    }
    const combo = comboOf(event);
    recordingId = null;
    assignShortcut(id, combo);
    render();
  };
  window.addEventListener('keydown', captureHandler, true);

  function shortcutRow(entry) {
    const combo = shortcuts[entry.id] || shortcuts[entry.shortcutId] || '';
    const recording = recordingId === entry.id;
    return el('div', { class: 'sc-row' },
      el('div', { class: 'sc-row-text' },
        el('span', { class: 'sc-row-label' }, entry.label),
        entry.hint ? el('span', { class: 'sc-row-hint' }, entry.hint) : null,
      ),
      recording
        ? el('button', { class: 'btn sm active sc-key recording', onclick: () => { recordingId = null; render(); } }, 'Press keys…')
        : el('button', {
          class: 'btn sm sc-key', title: 'Click, then press the shortcut keys (Esc cancels)',
          onclick: () => { recordingId = entry.id; render(); },
        }, combo ? formatCombo(combo) : 'Unassigned'),
      combo && !recording
        ? el('button', { class: 'btn sm ghost sc-clear', title: 'Clear shortcut', onclick: () => { assignShortcut(entry.id, ''); render(); } }, '✕')
        : el('span', { class: 'sc-clear-space' }),
    );
  }

  function renderShortcutList() {
    const entries = commandEntries().filter((entry) => {
      if (!filter) return true;
      const needle = filter.toLowerCase();
      return entry.label.toLowerCase().includes(needle)
        || entry.group.toLowerCase().includes(needle)
        || entry.id.toLowerCase().includes(needle);
    });
    const groups = [...COMMAND_GROUPS, 'Macros'];
    const container = el('div', { class: 'sc-list' });
    for (const group of groups) {
      const rows = entries.filter((entry) => entry.group === group);
      if (!rows.length) continue;
      container.append(el('div', { class: 'sc-group-title' }, group));
      for (const entry of rows) container.append(shortcutRow(entry));
    }
    if (!container.children.length) container.append(el('div', { class: 'hint-text' }, 'No commands match that search.'));
    return container;
  }

  function renderMacroEditor() {
    const macro = editingMacro;
    const nameInput = el('input', {
      class: 'input', placeholder: 'Macro name — e.g. Drum bus + glue', value: macro.name || '',
      oninput: (e) => { macro.name = e.target.value; },
    });
    const descInput = el('input', {
      class: 'input', placeholder: 'Description (optional)', value: macro.description || '',
      oninput: (e) => { macro.description = e.target.value; },
    });
    const stepSelect = el('select', { class: 'input' });
    for (const group of COMMAND_GROUPS) {
      const optgroup = el('optgroup', { label: group });
      for (const command of COMMANDS.filter((item) => item.group === group && item.id !== 'shortcuts')) {
        optgroup.append(el('option', { value: command.id }, command.label));
      }
      stepSelect.append(optgroup);
    }
    const stepsList = el('div', { class: 'macro-steps' });
    if (!macro.steps.length) stepsList.append(el('div', { class: 'hint-text' }, 'No commands yet. Pick a command above and press “Add command”.'));
    macro.steps.forEach((stepId, index) => {
      stepsList.append(el('div', { class: 'macro-step' },
        el('span', { class: 'macro-step-index' }, String(index + 1)),
        el('span', { class: 'macro-step-label' }, commandLabel(stepId)),
        el('button', {
          class: 'btn sm ghost', title: 'Move up',
          onclick: () => {
            if (index === 0) return;
            const steps = macro.steps.slice();
            [steps[index - 1], steps[index]] = [steps[index], steps[index - 1]];
            macro.steps = steps;
            render();
          },
        }, '↑'),
        el('button', {
          class: 'btn sm ghost', title: 'Move down',
          onclick: () => {
            if (index === macro.steps.length - 1) return;
            const steps = macro.steps.slice();
            [steps[index + 1], steps[index]] = [steps[index], steps[index + 1]];
            macro.steps = steps;
            render();
          },
        }, '↓'),
        el('button', {
          class: 'btn sm ghost', title: 'Remove step',
          onclick: () => { macro.steps = macro.steps.filter((_, i) => i !== index); render(); },
        }, '✕'),
      ));
    });

    return el('div', { class: 'macro-editor' },
      el('div', { class: 'mini-label' }, macro.id ? 'Edit macro' : 'New macro'),
      nameInput, descInput,
      el('div', { class: 'insp-row', style: { marginTop: '6px' } },
        stepSelect,
        el('button', {
          class: 'btn sm active',
          onclick: () => { macro.steps = [...macro.steps, stepSelect.value]; render(); },
        }, 'Add command'),
      ),
      stepsList,
      el('div', { class: 'insp-row', style: { marginTop: '6px' } },
        el('button', {
          class: 'btn sm active',
          onclick: () => {
            const name = String(macro.name || '').trim();
            if (!name) { toast('Give the macro a name'); return; }
            if (!macro.steps.length) { toast('Add at least one command'); return; }
            const list = loadUserMacros();
            const entry = {
              id: macro.id || `mac-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`,
              name: name.slice(0, 60),
              description: String(macro.description || '').trim().slice(0, 160),
              steps: [...macro.steps],
            };
            const index = list.findIndex((item) => item.id === entry.id);
            if (index >= 0) list[index] = entry; else list.push(entry);
            saveUserMacros(list);
            toast(`Macro “${entry.name}” saved`);
            editingMacro = null;
            render();
          },
        }, 'Save macro'),
        el('button', { class: 'btn sm', onclick: () => { editingMacro = null; render(); } }, 'Cancel'),
      ),
    );
  }

  function renderMacros() {
    const section = el('div', { class: 'sc-macros' },
      el('div', { class: 'sc-section-head' },
        el('div', { class: 'sc-group-title' }, 'Macros — one key, many commands'),
        el('button', {
          class: 'btn sm active',
          onclick: () => { editingMacro = { id: null, name: '', description: '', steps: [] }; macroMessage = ''; render(); },
        }, '＋ New macro'),
      ),
      el('div', { class: 'hint-text' },
        'A macro is an ordered list of commands from the shortcut list above. Record-ready and Vocal chain are built in; duplicate one as a starting point or build your own (for example: add audio track → insert EQ → insert Comp → arm).'),
    );
    if (macroMessage) section.append(el('div', { class: 'hint-text sc-message' }, macroMessage));
    const macros = allMacros();
    for (const macro of macros) {
      const shortcut = shortcuts[macro.shortcutId] || '';
      const stepsPreview = (macro.steps || []).map(commandLabel).join(' → ');
      section.append(el('div', { class: 'sc-macro-row' },
        el('div', { class: 'sc-macro-info' },
          el('div', { class: 'sc-macro-name' }, `${macro.name}${macro.builtin ? ' · built-in' : ''}`),
          el('div', { class: 'sc-macro-steps' }, stepsPreview || 'No commands'),
          el('div', { class: 'sc-macro-meta' },
            macro.description ? `${macro.description} · ` : '',
            shortcut ? `Key: ${formatCombo(shortcut)}` : 'No shortcut yet — assign one in the list above under Macros'),
        ),
        el('div', { class: 'sc-macro-actions' },
          el('button', {
            class: 'btn sm active', title: 'Run this macro now',
            onclick: () => {
              const ran = runMacro(macro, ctx);
              macroMessage = ran ? `Ran “${macro.name}”` : `Could not run “${macro.name}”`;
              toast(macroMessage);
              render();
            },
          }, 'Run'),
          el('button', {
            class: 'btn sm', title: 'Copy this macro into the editor as a new macro',
            onclick: () => {
              editingMacro = {
                id: null,
                name: macro.builtin ? `${macro.name} copy` : macro.name,
                description: macro.description || '',
                steps: [...macro.steps],
              };
              macroMessage = '';
              render();
            },
          }, macro.builtin ? 'Duplicate' : 'Edit'),
          macro.builtin ? null : el('button', {
            class: 'btn sm ghost', title: 'Delete macro',
            onclick: () => {
              const list = loadUserMacros().filter((item) => item.id !== macro.id);
              saveUserMacros(list);
              const next = { ...shortcuts };
              delete next[macro.shortcutId];
              saveShortcuts(next);
              toast(`Macro “${macro.name}” deleted`);
              render();
            },
          }, 'Delete'),
        ),
      ));
    }
    if (editingMacro) section.append(renderMacroEditor());
    return section;
  }

  function render() {
    body.replaceChildren();
    const searchInput = el('input', {
      class: 'input sc-search', type: 'search', placeholder: 'Search commands and macros…', value: filter,
      oninput: (e) => { filter = e.target.value; const pos = e.target.selectionStart; render(); const next = body.querySelector('.sc-search'); if (next) { next.focus(); next.setSelectionRange(pos, pos); } },
    });
    body.append(
      el('div', { class: 'hint-text', style: { marginBottom: '8px' } },
        'Click a key button and press the new combination (Esc cancels, Delete clears). Shortcuts and macros are stored on this device.'),
      searchInput,
      renderShortcutList(),
      renderMacros(),
    );
  }

  const dlg = openDialog({
    title: 'Shortcuts & Macros',
    body,
    width: 'min(720px, 100%)',
    footer: [
      el('button', {
        class: 'btn sm',
        onclick: () => {
          const defaults = { ...tools.DEFAULT_SHORTCUTS };
          for (const [id, combo] of Object.entries(shortcuts)) {
            if (!(id in defaults) && id.startsWith('macro:')) defaults[id] = combo;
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
  render();
  const offProject = store.on('project', () => { if (dlg.root.isConnected) render(); });
  dlg.close = ((close) => () => { if (typeof offProject === 'function') offProject(); close(); })(dlg.close);
  return dlg;
}

export { formatCombo };
