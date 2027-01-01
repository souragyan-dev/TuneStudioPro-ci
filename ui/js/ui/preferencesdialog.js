// Preferences — Studio One style preferences window with a category sidebar:
// General, Appearance, Audio, Editing, Automation, Recording, External Devices,
// Keyboard Shortcuts, Locations, Sharing and Advanced.

import { el, openDialog, toast } from '../controls.js';
import { getPref, setPref } from '../prefs.js';
import * as actions from '../actions.js';

const CATEGORIES = [
  ['general', 'General'],
  ['appearance', 'Appearance'],
  ['audio', 'Audio'],
  ['editing', 'Editing'],
  ['automation', 'Automation'],
  ['recording', 'Recording'],
  ['devices', 'External Devices'],
  ['shortcuts', 'Keyboard Shortcuts'],
  ['locations', 'Locations'],
  ['sharing', 'Sharing'],
  ['advanced', 'Advanced'],
];

export function openPreferencesDialog({ store, app = null }) {
  let category = 'general';
  const body = el('div', { class: 'pref-window' });

  const checkRow = (label, checked, onChange, hint = '') => el('label', { class: 'pref-row' },
    el('input', { type: 'checkbox', checked: checked ? 'checked' : undefined, onchange: (e) => onChange(e.target.checked) }),
    el('span', {}, label), hint ? el('span', { class: 'pref-hint' }, hint) : null);

  const infoRow = (label, value) => el('div', { class: 'pref-info' },
    el('span', { class: 'pref-info-label' }, label), el('span', { class: 'pref-info-value' }, value));

  const render = () => {
    body.replaceChildren();
    const sidebar = el('div', { class: 'pref-sidebar' });
    for (const [id, label] of CATEGORIES) {
      sidebar.append(el('button', {
        class: `pref-cat${category === id ? ' active' : ''}`,
        onclick: () => { category = id; render(); },
      }, label));
    }
    const panel = el('div', { class: 'pref-panel' });
    const project = store.project;

    if (category === 'general') {
      panel.append(
        el('div', { class: 'pref-title' }, 'General'),
        infoRow('Application', 'Tune Studio Pro · 0.2.0'),
        infoRow('Engine', app?.isNativeEngine ? 'Native C++ real-time engine' : 'WebAudio AudioWorklet engine'),
        checkRow('Large tooltips / hints', getPref('showHints') !== false, (v) => { setPref('showHints', v); }, 'Show helper descriptions across dialogs'),
        el('div', { class: 'pref-hint-block' }, 'Preferences are stored on this device. Song-specific settings live in Song Setup (Project Info).'),
      );
    } else if (category === 'appearance') {
      panel.append(
        el('div', { class: 'pref-title' }, 'Appearance'),
        checkRow('Colorize mixer channel strips', getPref('colorizeStrips') !== false, (v) => { setPref('colorizeStrips', v); store.emit('pref'); }, 'Strips follow each track colour'),
        checkRow('Show track icons on clips', getPref('showClipIcons') !== false, (v) => { setPref('showClipIcons', v); store.emit('pref'); }, 'Show track instrument icons in the timeline'),
        el('div', { class: 'pref-hint-block' }, 'Track colours can be changed directly from the colour strip next to each track and mixer channel.'),
      );
    } else if (category === 'audio') {
      panel.append(
        el('div', { class: 'pref-title' }, 'Audio'),
        infoRow('Project sample rate', `${project.sampleRate} Hz`),
        infoRow('Audio engine', app?.isNativeEngine ? 'CoreAudio / WASAPI (desktop)' : 'Browser audio device'),
        el('div', { class: 'pref-hint-block' }, 'Device selection, buffer size and sample rate live in Audio Device Settings; channel names and routing live in Audio I/O Setup.'),
        el('div', { class: 'insp-row', style: { marginTop: '10px', flexWrap: 'wrap' } },
          el('button', { class: 'btn sm active', onclick: () => app?.openAudioSettings?.() }, 'Audio Device Settings…'),
          el('button', { class: 'btn sm', onclick: () => app?.openIOSetup?.() }, 'Audio I/O Setup…'),
          el('button', { class: 'btn sm', onclick: () => app?.openTuning?.() }, 'Tuning & Microtonal…'),
        ),
      );
    } else if (category === 'editing') {
      const snapSelect = el('select', { class: 'input', onchange: (e) => { store.snap = e.target.value; store.emit('pref'); } });
      for (const [value, label] of [['bar', 'Bar'], ['beat', 'Beat'], ['half', '1/2 Beat'], ['quarter', '1/4 Beat'], ['off', 'Off']]) {
        snapSelect.append(el('option', { value, selected: store.snap === value && 'selected' }, label));
      }
      panel.append(
        el('div', { class: 'pref-title' }, 'Editing'),
        el('label', { class: 'pref-row' }, el('span', { class: 'pref-name' }, 'Default snap to grid'), snapSelect),
        checkRow('Snap clip edges to grid', !!getPref('snapClipEdges'), (v) => setPref('snapClipEdges', v), 'Resize and move clips snapped to the grid'),
        checkRow('Warn before deleting clips', getPref('confirmDeleteClips') === true, (v) => setPref('confirmDeleteClips', v), 'Ask before removing selected clips'),
        el('div', { class: 'pref-hint-block' }, 'Clip fade lengths and quantize settings are set per clip and in the editors.'),
      );
    } else if (category === 'automation') {
      const selected = store.findTrack(store.selection.trackId);
      panel.append(
        el('div', { class: 'pref-title' }, 'Automation'),
        infoRow('Automation lane display', 'On the track itself (inline)'),
        infoRow('Available modes', 'Read · Touch · Latch · Write · Off'),
        selected ? infoRow('Selected track', selected.name) : null,
        el('div', { class: 'pref-hint-block' }, 'Open automation on a track with the A button on the track header or the A shortcut. Click the lane to add a point, drag points to edit, double-click to remove.'),
        el('div', { class: 'insp-row', style: { marginTop: '10px', flexWrap: 'wrap' } },
          ...['read', 'touch', 'latch', 'write', 'off'].map((mode) => el('button', {
            class: 'btn sm', onclick: () => { if (app?.setAutomationMode) app.setAutomationMode(mode); },
          }, mode[0].toUpperCase() + mode.slice(1))),
        ),
      );
    } else if (category === 'recording') {
      panel.append(
        el('div', { class: 'pref-title' }, 'Recording'),
        checkRow('Count-in (one bar before record)', store.record.countIn, (v) => { store.record.countIn = v; store.emit('transport'); }),
        checkRow('Monitor input while recording', store.record.monitor, (v) => { store.record.monitor = v; store.emit('transport'); }),
        checkRow('Punch in/out using loop range', store.record.punch, (v) => { store.record.punch = v; store.emit('transport'); }),
        el('div', { class: 'pref-hint-block' }, 'Recorded takes are written as 24-bit WAV files on the armed track.'),
      );
    } else if (category === 'devices') {
      panel.append(
        el('div', { class: 'pref-title' }, 'External Devices'),
        infoRow('Hardware controllers', 'Mackie MCU · EuCon · OSC'),
        infoRow('Network audio', 'Dante / AES67'),
        el('div', { class: 'insp-row', style: { marginTop: '10px', flexWrap: 'wrap' } },
          el('button', { class: 'btn sm active', onclick: () => app?.openControllers?.() }, 'Controllers & Network Audio…'),
          el('button', { class: 'btn sm', onclick: () => app?.openControllers?.() }, 'Configure External Devices…'),
        ),
      );
    } else if (category === 'shortcuts') {
      panel.append(
        el('div', { class: 'pref-title' }, 'Keyboard Shortcuts'),
        infoRow('Available commands', '130+ (Transport, Edit, Tracks, Mix, Inserts, Automation, View, Audio, File)'),
        infoRow('Macro support', 'Studio One style macros · Logic style Key Commands'),
        el('div', { class: 'pref-hint-block' }, 'Click a command, press the new key combination, and it is saved on this device. Macros run a whole sequence of commands from one key.'),
        el('div', { class: 'insp-row', style: { marginTop: '10px' } },
          el('button', { class: 'btn sm active', onclick: () => app?.openShortcuts?.() }, 'Open Key Commands & Macros…'),
        ),
      );
    } else if (category === 'locations') {
      panel.append(
        el('div', { class: 'pref-title' }, 'Locations'),
        infoRow('Project media entries', String((project.media || []).length)),
        infoRow('Autosave', 'Every 20 seconds while the project is modified'),
        infoRow('Exports', 'Downloads folder (browser) / native save dialog (desktop app)'),
        el('div', { class: 'insp-row', style: { marginTop: '10px' } },
          el('button', { class: 'btn sm', onclick: () => app?.openProjectManager?.() }, 'Project Manager…'),
        ),
      );
    } else if (category === 'sharing') {
      panel.append(
        el('div', { class: 'pref-title' }, 'Sharing'),
        infoRow('Review links', 'Hosted review page with timecode comments'),
        infoRow('Library', 'Session templates stored on this device'),
        el('div', { class: 'insp-row', style: { marginTop: '10px' } },
          el('button', { class: 'btn sm active', onclick: () => app?.openCloud?.() }, 'Cloud, Review & Library…'),
        ),
      );
    } else {
      panel.append(
        el('div', { class: 'pref-title' }, 'Advanced'),
        el('div', { class: 'pref-hint-block' }, 'Reset workspace layout, preferences or keyboard shortcuts to defaults.'),
        el('div', { class: 'insp-row', style: { marginTop: '10px', flexWrap: 'wrap' } },
          el('button', { class: 'btn sm', onclick: () => { setPref('colorizeStrips', true); setPref('showClipIcons', true); store.emit('pref'); render(); toast('Appearance reset'); } }, 'Reset Appearance'),
          el('button', { class: 'btn sm', onclick: () => { store.record.countIn = false; store.record.monitor = false; store.record.punch = false; render(); toast('Recording defaults reset'); } }, 'Reset Recording'),
          el('button', { class: 'btn sm', onclick: () => { store.panels = { browser: true, inspector: true, editor: true }; app?.setView?.('arrange'); store.emit('view'); toast('Workspace reset'); } }, 'Reset Workspace'),
        ),
      );
    }

    body.append(sidebar, panel);
  };

  const dlg = openDialog({
    title: 'Preferences',
    body,
    width: 'min(760px, 100%)',
    footer: [el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Done')],
  });
  render();
  return dlg;
}
