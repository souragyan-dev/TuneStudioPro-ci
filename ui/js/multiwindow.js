// Second-display mixer: opens the Mixer in its own window and places it on
// the other monitor automatically. The main window keeps the timeline; the
// detached mixer stays in sync through the session bridge (BroadcastChannel).

import { toast } from './controls.js';

const DUAL_KEY = 'tune.dualmixer.v1';

export function createMultiWindow({ store, engine, app, bridge = null }) {
  let popup = null;
  let enabled = false;
  let screenDetails = null;
  let placeTimer = null;
  let retryArmed = false;
  let retryCleanup = null;
  try { enabled = localStorage.getItem(DUAL_KEY) === '1'; } catch (error) { /* storage unavailable */ }

  const persist = (value) => {
    enabled = value;
    try { localStorage.setItem(DUAL_KEY, value ? '1' : '0'); } catch (error) { /* storage unavailable */ }
    store.emit('pref');
  };

  const isOpen = () => !!(popup && !popup.closed);
  const mixerUrl = () => {
    const url = new URL(window.location.href);
    url.search = '?mixer=1';
    url.hash = '';
    return url.href;
  };

  async function getScreens() {
    if (screenDetails && screenDetails.screens) return screenDetails;
    if (typeof window.getScreenDetails === 'function') {
      try {
        screenDetails = await window.getScreenDetails();
        return screenDetails;
      } catch (error) { /* permission or unsupported */ }
    }
    return null;
  }

  const screenOf = (details, x, y) => {
    if (!details || !details.screens) return null;
    return details.screens.find((s) => x >= s.availLeft && x < s.availLeft + s.availWidth
      && y >= s.availTop && y < s.availTop + s.availHeight) || null;
  };

  async function placeOnOtherDisplay() {
    if (!isOpen()) return;
    const details = await getScreens();
    if (!details || !details.screens || details.screens.length < 2) return;
    const mainCenterX = window.screenX + window.outerWidth / 2;
    const mainCenterY = window.screenY + window.outerHeight / 2;
    const mainScreen = screenOf(details, mainCenterX, mainCenterY) || details.currentScreen || details.screens[0];
    let popupX = 0;
    let popupY = 0;
    try { popupX = popup.screenX + 80; popupY = popup.screenY + 40; } catch (error) { /* cross-window blocked */ }
    const popupScreen = screenOf(details, popupX, popupY);
    if (popupScreen && popupScreen === mainScreen) {
      const target = details.screens.find((s) => s !== mainScreen);
      if (target) {
        try {
          popup.moveTo(target.availLeft, target.availTop);
          popup.resizeTo(target.availWidth, target.availHeight);
        } catch (error) { /* window.moveTo may be blocked */ }
      }
    }
  }

  function startPlacementPolling() {
    if (placeTimer) clearInterval(placeTimer);
    placeTimer = setInterval(() => {
      if (!isOpen()) { clearInterval(placeTimer); placeTimer = null; return; }
      placeOnOtherDisplay();
    }, 2000);
  }

  function armGestureRetry() {
    if (retryArmed) return;
    retryArmed = true;
    const tryOpen = () => {
      if (!enabled || isOpen()) { finish(); return; }
      if (open()) finish();
    };
    const finish = () => {
      document.removeEventListener('pointerdown', tryOpen, true);
      document.removeEventListener('keydown', tryOpen, true);
      retryArmed = false;
      retryCleanup = null;
    };
    retryCleanup = finish;
    document.addEventListener('pointerdown', tryOpen, true);
    document.addEventListener('keydown', tryOpen, true);
  }

  function open(options = {}) {
    const silent = !!options.silent;
    if (isOpen()) {
      try { popup.focus(); } catch (error) { /* ignore */ }
      return true;
    }
    if (typeof BroadcastChannel === 'undefined' && typeof localStorage === 'undefined') {
      toast('This browser cannot sync a second window');
      return false;
    }
    if (!screenDetails && typeof window.getScreenDetails === 'function') {
      try {
        window.getScreenDetails().then((details) => {
          screenDetails = details;
          placeOnOtherDisplay();
        }).catch(() => { /* permission denied */ });
      } catch (error) { /* ignore */ }
    }
    // On desktop the native host can open a real OS window if it offers one.
    if (bridge && typeof bridge.openMixerWindow === 'function') {
      bridge.openMixerWindow();
      popup = { closed: false, focus() {}, moveTo() {}, resizeTo() {}, screenX: 0, screenY: 0 };
      startPlacementPolling();
      return true;
    }
    const width = Math.min(1280, Math.max(900, Math.round((window.screen?.availWidth || 1440) * 0.55)));
    const height = Math.min(900, Math.max(560, Math.round((window.screen?.availHeight || 900) * 0.82)));
    let left = (window.screenX || 0) + 120;
    let top = (window.screenY || 0) + 60;
    const details = screenDetails;
    if (details && details.screens && details.screens.length > 1) {
      const mainCenterX = window.screenX + window.outerWidth / 2;
      const mainCenterY = window.screenY + window.outerHeight / 2;
      const mainScreen = screenOf(details, mainCenterX, mainCenterY) || details.currentScreen;
      const target = details.screens.find((s) => s !== mainScreen);
      if (target) {
        left = target.availLeft;
        top = target.availTop;
      }
    }
    const features = `popup=yes,width=${width},height=${height},left=${Math.round(left)},top=${Math.round(top)},resizable=yes,scrollbars=no`;
    let win = null;
    try { win = window.open(mixerUrl(), 'tuneMixerWindow', features); } catch (error) { win = null; }
    if (!win) {
      if (!silent) toast('Allow pop-ups for Tune Studio Pro to open the Mixer on the second display');
      return false;
    }
    popup = win;
    try { win.focus(); } catch (error) { /* ignore */ }
    startPlacementPolling();
    placeOnOtherDisplay();
    if (screenDetails && typeof screenDetails.addEventListener === 'function') {
      try { screenDetails.addEventListener('screenschange', placeOnOtherDisplay); } catch (error) { /* ignore */ }
    }
    return true;
  }

  function close() {
    if (retryCleanup) retryCleanup();
    if (placeTimer) { clearInterval(placeTimer); placeTimer = null; }
    if (isOpen()) {
      try { popup.close(); } catch (error) { /* ignore */ }
    }
    if (bridge && typeof bridge.closeMixerWindow === 'function') {
      try { bridge.closeMixerWindow(); } catch (error) { /* ignore */ }
    }
    popup = null;
  }

  function enable() {
    persist(true);
    if (!open()) armGestureRetry();
    return true;
  }

  function disable() {
    persist(false);
    close();
    return false;
  }

  function toggle() {
    if (enabled && (isOpen() || !bridge)) {
      if (isOpen() || !enabled) return disable();
    }
    if (!enabled) return enable();
    // enabled but window was closed manually → reopen
    if (open()) return true;
    armGestureRetry();
    return false;
  }

  // On startup, reopen the mixer on the other display when the user left the
  // second-display mode on. Browsers may block window.open without a gesture,
  // so it falls back to the first click or key press.
  async function startAuto() {
    if (!enabled) return;
    try { await getScreens(); } catch (error) { /* ignore */ }
    if (!enabled) return;
    if (!open({ silent: true })) armGestureRetry();
  }

  return {
    enable,
    disable,
    toggle,
    open,
    close,
    startAuto,
    get enabled() { return enabled; },
    get isOpen() { return isOpen(); },
  };
}
