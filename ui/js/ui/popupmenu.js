// Reusable nested popup menu (Studio One / Logic style context menus and
// submenus). Items: [label, handler] or [label, submenuItems] or '-' or
// { label, checked, handler, disabled }.

import { el } from '../controls.js';

let cleanup = null;

function formatMenuShortcut(combo) {
  if (!combo) return '';
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
  return String(combo).split('+').map((part) => {
    const lower = part.toLowerCase();
    if (lower === 'mod') return isMac ? '⌘' : 'Ctrl';
    if (lower === 'shift') return isMac ? '⇧' : 'Shift';
    if (lower === 'alt') return isMac ? '⌥' : 'Alt';
    if (part.length === 1) return part.toUpperCase();
    return part;
  }).join(isMac ? '' : '+');
}

export function closePopupMenu() {
  if (cleanup) { cleanup(); cleanup = null; }
}

function buildItems(items, onClose, arg = undefined) {
  const menu = el('div', { class: 'menu-popup popup-sub', role: 'menu' });
  for (const item of items) {
    if (item == null || item === '-') {
      menu.append(el('div', { class: 'menu-sep' }));
      continue;
    }
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      if (item.separator) { menu.append(el('div', { class: 'menu-sep' })); continue; }
      menu.append(el('button', {
        class: `menu-item${item.checked ? ' checked' : ''}${item.disabled ? ' disabled' : ''}`,
        role: 'menuitem', disabled: item.disabled ? 'disabled' : undefined,
        onclick: (event) => {
          event.stopPropagation();
          if (item.disabled) return;
          onClose();
          item.handler?.(arg, event);
        },
      }, el('span', { class: 'menu-check' }, item.checked ? '✓' : ''), el('span', { class: 'menu-label' }, item.label),
      item.shortcut ? el('span', { class: 'menu-shortcut' }, formatMenuShortcut(item.shortcut)) : null));
      continue;
    }
    const [label, action, shortcut = null] = item;
    if (typeof action === 'function') {
      menu.append(el('button', {
        class: 'menu-item', role: 'menuitem',
        onclick: (event) => { event.stopPropagation(); onClose(); action(arg, event); },
      }, el('span', { class: 'menu-label' }, label), shortcut ? el('span', { class: 'menu-shortcut' }, formatMenuShortcut(shortcut)) : null));
    } else if (Array.isArray(action)) {
      const row = el('div', { class: 'menu-sub-wrap' });
      const button = el('button', { class: 'menu-item has-sub', role: 'menuitem' },
        el('span', { class: 'menu-label' }, label),
        shortcut ? el('span', { class: 'menu-shortcut' }, formatMenuShortcut(shortcut)) : null,
        el('span', { class: 'menu-arrow' }, '▸'));
      let sub = null;
      const openSub = () => {
        for (const other of row.parentElement?.querySelectorAll('.menu-sub-wrap.open') || []) other.classList.remove('open');
        row.classList.add('open');
        if (sub) sub.remove();
        sub = buildItems(action, onClose, arg);
        sub.classList.add('popup-submenu');
        row.append(sub);
        const rect = button.getBoundingClientRect();
        const subRect = sub.getBoundingClientRect();
        if (rect.right + subRect.width > window.innerWidth - 6) sub.style.left = 'auto';
        if (rect.top + subRect.height > window.innerHeight - 6) sub.style.top = `${Math.max(-subRect.height + rect.height, window.innerHeight - rect.top - subRect.height - 6)}px`;
      };
      button.addEventListener('pointerenter', openSub);
      button.addEventListener('click', (event) => { event.stopPropagation(); openSub(); });
      row.append(button);
      menu.append(row);
    }
  }
  return menu;
}

export function buildMenuElement(items, onClose, arg = undefined) {
  return buildItems(items, onClose, arg);
}

export function openPopupMenu({ items, anchor = null, x = null, y = null, minWidth = 210 }) {
  closePopupMenu();
  const popup = buildItems(items, closePopupMenu);
  popup.style.minWidth = `${minWidth}px`;
  popup.style.zIndex = '400';
  document.body.append(popup);
  const rect = anchor?.getBoundingClientRect?.();
  const px = x ?? (rect ? rect.left : 12);
  const py = y ?? (rect ? rect.bottom + 2 : 12);
  popup.style.left = `${Math.max(6, Math.min(px, window.innerWidth - (popup.offsetWidth || minWidth) - 8))}px`;
  popup.style.top = `${Math.max(6, Math.min(py, window.innerHeight - 48))}px`;
  const onDown = (event) => { if (!popup.contains(event.target)) closePopupMenu(); };
  const onKey = (event) => { if (event.key === 'Escape') closePopupMenu(); };
  const onResize = () => closePopupMenu();
  document.addEventListener('pointerdown', onDown, true);
  window.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  cleanup = () => {
    document.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    popup.remove();
  };
  return popup;
}
