// Preferences: appearance, recording defaults, snap and automation options.

import { el, openDialog, toast } from '../controls.js';
import { getPref, setPref } from '../prefs.js';

export function openPreferencesDialog({ store }) {
  const body = el('div');
  let snap = store.snap;

  const render = () => {
    body.replaceChildren();
    const colorize = el('input', {
      type: 'checkbox', checked: getPref('colorizeStrips') ? 'checked' : undefined,
      onchange: (e) => { setPref('colorizeStrips', e.target.checked); store.emit('pref'); },
    });
    const countIn = el('input', { type: 'checkbox', checked: store.record.countIn ? 'checked' : undefined, onchange: (e) => { store.record.countIn = e.target.checked; store.emit('transport'); } });
    const monitor = el('input', { type: 'checkbox', checked: store.record.monitor ? 'checked' : undefined, onchange: (e) => { store.record.monitor = e.target.checked; store.emit('transport'); } });
    const punch = el('input', { type: 'checkbox', checked: store.record.punch ? 'checked' : undefined, onchange: (e) => { store.record.punch = e.target.checked; store.emit('transport'); } });
    const snapSel = el('select', { class: 'input', onchange: (e) => { store.snap = e.target.value; store.emit('pref'); } });
    for (const [value, label] of [['bar', 'Bar'], ['beat', 'Beat'], ['half', '1/2 Beat'], ['quarter', '1/4 Beat'], ['off', 'Off']]) {
      snapSel.append(el('option', { value, selected: store.snap === value && 'selected' }, label));
    }
    const loopSnap = el('input', { type: 'checkbox', checked: getPref('snapClipEdges') ? 'checked' : undefined, onchange: (e) => { setPref('snapClipEdges', e.target.checked); } });

    body.append(
      el('div', { class: 'pref-section' },
        el('div', { class: 'mini-label' }, 'Appearance'),
        el('label', { class: 'pref-row' }, colorize, el('span', {}, 'Colorize mixer channel strips'),
          el('span', { class: 'pref-hint' }, 'Channel strips follow each track colour'))),
      el('div', { class: 'pref-section' },
        el('div', { class: 'mini-label' }, 'Editing'),
        el('label', { class: 'pref-row' }, el('span', { class: 'pref-name' }, 'Snap to grid'), snapSel),
        el('label', { class: 'pref-row' }, loopSnap, el('span', {}, 'Snap clip edges to grid'),
          el('span', { class: 'pref-hint' }, 'Resize and move clips snapped to the grid'))),
      el('div', { class: 'pref-section' },
        el('div', { class: 'mini-label' }, 'Recording defaults'),
        el('label', { class: 'pref-row' }, countIn, el('span', {}, 'Count-in (one bar before record)')),
        el('label', { class: 'pref-row' }, monitor, el('span', {}, 'Monitor input while recording')),
        el('label', { class: 'pref-row' }, punch, el('span', {}, 'Punch in/out using the loop range'))),
      el('div', { class: 'hint-text', style: { marginTop: '8px' } }, `Project sample rate: ${store.project.sampleRate} Hz · Audio device and I/O setup are in Settings → Audio Settings / Audio I/O Setup.`),
    );
  };

  const dlg = openDialog({
    title: 'Preferences',
    body,
    width: 'min(520px, 100%)',
    footer: [
      el('button', { class: 'btn sm', onclick: () => { setPref('colorizeStrips', true); store.emit('pref'); render(); toast('Appearance reset'); } }, 'Reset appearance'),
      el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Done'),
    ],
  });
  render();
  return dlg;
}
