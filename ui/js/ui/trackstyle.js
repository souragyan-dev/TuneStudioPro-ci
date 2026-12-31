// Track style menu (color + icon), modelled on Fender Studio Pro's track
// colour strip and track-icon picker: click the colour strip next to a track
// (or a mixer channel) to swap its colour, pick an instrument icon, and turn
// on "colorize channel strips" for the mixer.

import { el } from '../controls.js';
import * as actions from '../actions.js';
import { TRACK_COLORS } from '../store.js';
import {
  TRACK_ICONS, TRACK_ICON_GROUPS, TRACK_ICON_MAP, createTrackIcon, inferTrackIcon, shade,
} from '../icons.js';
import { getPref, setPref } from '../prefs.js';

let activePop = null;
let activeCleanup = null;

export function closeTrackStyleMenu() {
  if (activeCleanup) { activeCleanup(); activeCleanup = null; }
  if (activePop) { activePop.remove(); activePop = null; }
}

const sameColor = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

export function openTrackStyleMenu({ store, trackId, anchor, focus = 'color' }) {
  closeTrackStyleMenu();
  let group = 'global';
  const pop = el('div', { class: 'style-popover', role: 'dialog', 'aria-label': 'Track color and icon' });
  document.body.append(pop);
  activePop = pop;

  const place = () => {
    const rect = anchor.getBoundingClientRect();
    const width = pop.offsetWidth || 276;
    const height = pop.offsetHeight || 330;
    let left = rect.left;
    if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
    if (left < 8) left = 8;
    let top = rect.bottom + 6;
    if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 6);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  };

  const render = () => {
    const track = store.project.tracks.find((t) => t.id === trackId);
    if (!track) { closeTrackStyleMenu(); return; }
    const currentIcon = track.icon || inferTrackIcon(track);
    pop.replaceChildren();

    pop.append(el('div', { class: 'sp-head' },
      el('span', {}, 'Track color & icon'),
      el('span', { class: 'sp-spacer' }),
      el('button', { class: 'sp-close', title: 'Close', onclick: closeTrackStyleMenu }, '✕'),
    ));

    pop.append(el('div', { class: 'sp-label' }, 'Color'));
    const swatches = el('div', { class: 'sp-swatches' });
    for (const color of TRACK_COLORS) {
      swatches.append(el('button', {
        class: `sp-swatch${sameColor(color, track.color) ? ' active' : ''}`,
        style: { background: `linear-gradient(160deg, ${shade(color, 0.32)}, ${color} 55%, ${shade(color, -0.36)})` },
        title: color,
        'aria-label': `Color ${color}`,
        onclick: () => { actions.updateTrack(store, trackId, { color }, 'Track color'); render(); },
      }));
    }
    pop.append(swatches);

    pop.append(el('div', { class: 'sp-label' }, `Icon · ${TRACK_ICON_MAP.get(currentIcon)?.label || 'Audio'}`));
    const tabs = el('div', { class: 'sp-tabs' });
    for (const groupDef of TRACK_ICON_GROUPS) {
      tabs.append(el('button', {
        class: `sp-tab${group === groupDef.id ? ' active' : ''}`,
        onclick: () => { group = groupDef.id; render(); },
      }, groupDef.label));
    }
    pop.append(tabs);

    const grid = el('div', { class: 'sp-icons' });
    for (const icon of TRACK_ICONS.filter((item) => item.group === group)) {
      grid.append(el('button', {
        class: `sp-icon-btn${currentIcon === icon.id ? ' active' : ''}`,
        title: icon.label,
        'aria-label': icon.label,
        onclick: () => { actions.updateTrack(store, trackId, { icon: icon.id }, 'Track icon'); render(); },
      }, createTrackIcon(icon.id, track.color, 36), el('span', { class: 'sp-icon-label' }, icon.label)));
    }
    pop.append(grid);

    const toggle = el('input', {
      type: 'checkbox',
      onchange: (e) => { setPref('colorizeStrips', e.target.checked); store.emit('pref'); },
    });
    toggle.checked = !!getPref('colorizeStrips');
    pop.append(el('label', { class: 'sp-toggle' }, toggle, el('span', {}, 'Colorize channel strips in the mixer')));

    place();
    if (focus === 'icon') grid.scrollIntoView?.({ block: 'nearest' });
  };

  const onDown = (event) => {
    if (!pop.contains(event.target) && event.target !== anchor && !anchor?.contains?.(event.target)) closeTrackStyleMenu();
  };
  const onKey = (event) => { if (event.key === 'Escape') closeTrackStyleMenu(); };
  setTimeout(() => {
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
  }, 0);
  activeCleanup = () => {
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('keydown', onKey);
  };

  render();
  return { close: closeTrackStyleMenu, element: pop };
}
