// Add Track menu: one place for every kind of track — audio, instrument, MIDI
// instrument, folder bus (Summing Stack), bus, FX return and VCA group.

import { el } from '../controls.js';
import * as actions from '../actions.js';

const TRACK_TYPES = [
  { label: 'Audio track', hint: 'Record and edit audio clips', run: (store) => actions.addTrack(store, null, 'audio') },
  { label: 'Instrument track', hint: 'Synth instrument with MIDI notes', run: (store) => actions.addInstrumentTrack(store) },
  { label: 'MIDI instrument track', hint: 'Empty instrument track ready for MIDI', run: (store) => actions.addTrack(store, null, 'instrument') },
  { separator: true },
  { label: 'Folder bus', hint: 'Folder track that buses its member tracks', run: (store) => actions.addTrack(store, null, 'group') },
  { label: 'Bus', hint: 'Sub-mix routing bus', run: (store) => actions.addTrack(store, null, 'bus') },
  { label: 'FX track', hint: 'Parallel effects return', run: (store) => actions.addTrack(store, null, 'fx') },
  { label: 'VCA group', hint: 'Group fader controlling several tracks', run: (store) => actions.addTrack(store, null, 'vca') },
];

let activePopup = null;
let activeCleanup = null;

function closeMenu() {
  if (activePopup) activePopup.remove();
  if (activeCleanup) activeCleanup();
  activePopup = null;
  activeCleanup = null;
}

export function openAddTrackMenu({ store, anchor }) {
  if (activePopup && activePopup.dataset.anchor === (anchor?.id || anchor?.className || '')) {
    closeMenu();
    return;
  }
  closeMenu();
  const popup = el('div', { class: 'menu-popup add-track-menu', role: 'menu', style: { minWidth: '236px' } });
  popup.dataset.anchor = anchor?.id || anchor?.className || '';
  for (const item of TRACK_TYPES) {
    if (item.separator) {
      popup.append(el('div', { class: 'menu-sep' }));
      continue;
    }
    popup.append(el('button', {
      class: 'menu-item add-track-item', role: 'menuitem',
      onclick: (event) => {
        event.stopPropagation();
        closeMenu();
        item.run(store);
      },
    },
    el('span', { class: 'add-track-label' }, item.label),
    el('span', { class: 'add-track-hint' }, item.hint)));
  }
  const rect = anchor?.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 12, bottom: 80 };
  popup.style.left = `${Math.max(6, Math.min(rect.left, window.innerWidth - 252))}px`;
  popup.style.top = `${Math.min(window.innerHeight - 40, rect.bottom + 4)}px`;
  document.body.append(popup);
  activePopup = popup;

  const onPointerDown = (event) => {
    if (popup.contains(event.target) || (anchor && anchor.contains(event.target))) return;
    closeMenu();
  };
  const onKeyDown = (event) => { if (event.key === 'Escape') closeMenu(); };
  const onResize = () => closeMenu();
  document.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onResize);
  activeCleanup = () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', onResize);
  };
}
