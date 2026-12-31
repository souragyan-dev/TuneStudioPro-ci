// Small persisted UI preferences (localStorage), shared across the views.

const KEY = 'tune.prefs.v1';

export const PREF_DEFAULTS = {
  colorizeStrips: false,
};

let cache = null;

export function readPrefs() {
  if (cache) return cache;
  cache = { ...PREF_DEFAULTS };
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(KEY);
      if (raw) Object.assign(cache, JSON.parse(raw));
    }
  } catch (error) { /* storage unavailable */ }
  return cache;
}

export function getPref(key) {
  const prefs = readPrefs();
  return key in prefs ? prefs[key] : PREF_DEFAULTS[key];
}

export function setPref(key, value) {
  const prefs = readPrefs();
  prefs[key] = value;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch (error) { /* storage unavailable */ }
  return prefs;
}
