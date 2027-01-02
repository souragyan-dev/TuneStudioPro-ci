// Studio One style Appearance engine: Background hue shift, saturation,
// luminance and contrast plus Arrangement luminance/contrast, Plug-In and
// Score colour modes. Settings persist on this device and re-theme the whole
// app live (including dialogs and canvases) through one computed filter.

const APPEARANCE_KEY = 'tune.appearance.v1';
const PRESETS_KEY = 'tune.appearance.presets.v1';

export const DEFAULT_APPEARANCE = {
  hue: 22,
  saturation: 70,
  luminance: -37,
  contrast: 0,
  arrangeLuminance: 0,
  arrangeContrast: 100,
  pluginMode: 'colored',
  scoreMode: 'light',
  skin: 'studio',
};

export const SKINS = [
  ['studio', 'Studio'],
  ['glass', 'Glass'],
  ['neon', 'Neon'],
  ['carbon', 'Carbon'],
  ['warm', 'Warm'],
];

export const BUILTIN_PRESETS = {
  Default: { ...DEFAULT_APPEARANCE },
  Light: {
    hue: 22, saturation: 66, luminance: 100, contrast: 0,
    arrangeLuminance: 0, arrangeContrast: 100, pluginMode: 'light', scoreMode: 'light', skin: 'studio',
  },
  Glass: {
    hue: 195, saturation: 68, luminance: -37, contrast: 4,
    arrangeLuminance: 0, arrangeContrast: 102, pluginMode: 'colored', scoreMode: 'light', skin: 'glass',
  },
  Neon: {
    hue: 190, saturation: 78, luminance: -40, contrast: 8,
    arrangeLuminance: 0, arrangeContrast: 106, pluginMode: 'dark', scoreMode: 'dark', skin: 'neon',
  },
  Carbon: {
    hue: 22, saturation: 52, luminance: -38, contrast: 6,
    arrangeLuminance: 0, arrangeContrast: 104, pluginMode: 'dark', scoreMode: 'light', skin: 'carbon',
  },
  'Warm Studio': {
    hue: 34, saturation: 82, luminance: -30, contrast: 4,
    arrangeLuminance: 4, arrangeContrast: 104, pluginMode: 'colored', scoreMode: 'light', skin: 'warm',
  },
  'Cool Blue': {
    hue: 205, saturation: 62, luminance: -36, contrast: 6,
    arrangeLuminance: 0, arrangeContrast: 106, pluginMode: 'colored', scoreMode: 'dark', skin: 'studio',
  },
  Monochrome: {
    hue: 22, saturation: 0, luminance: -32, contrast: 8,
    arrangeLuminance: 0, arrangeContrast: 108, pluginMode: 'dark', scoreMode: 'light', skin: 'studio',
  },
  'High Contrast': {
    hue: 22, saturation: 78, luminance: -46, contrast: 22,
    arrangeLuminance: -8, arrangeContrast: 118, pluginMode: 'dark', scoreMode: 'light', skin: 'studio',
  },
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, Number(value) || 0));

function normalize(raw = {}) {
  const source = { ...DEFAULT_APPEARANCE, ...(raw && typeof raw === 'object' ? raw : {}) };
  const pluginModes = ['dark', 'light', 'colored'];
  const scoreModes = ['dark', 'light'];
  const skinIds = ['studio', 'glass', 'neon', 'carbon', 'warm'];
  return {
    hue: clamp(source.hue, 0, 360),
    saturation: clamp(source.saturation, 0, 100),
    luminance: clamp(source.luminance, -100, 100),
    contrast: clamp(source.contrast, -100, 100),
    arrangeLuminance: clamp(source.arrangeLuminance, -100, 100),
    arrangeContrast: clamp(source.arrangeContrast, 0, 200),
    pluginMode: pluginModes.includes(source.pluginMode) ? source.pluginMode : DEFAULT_APPEARANCE.pluginMode,
    scoreMode: scoreModes.includes(source.scoreMode) ? source.scoreMode : DEFAULT_APPEARANCE.scoreMode,
    skin: skinIds.includes(source.skin) ? source.skin : DEFAULT_APPEARANCE.skin,
  };
}

export function loadAppearance() {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    return normalize(raw ? JSON.parse(raw) : {});
  } catch (error) {
    return { ...DEFAULT_APPEARANCE };
  }
}

export function saveAppearance(appearance) {
  const next = normalize(appearance);
  try { localStorage.setItem(APPEARANCE_KEY, JSON.stringify(next)); } catch (error) { /* storage unavailable */ }
  return next;
}

export function loadUserPresets() {
  try {
    const raw = localStorage.getItem(PRESETS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (error) {
    return {};
  }
}

export function storeAppearancePreset(name, appearance) {
  const label = String(name || '').trim().slice(0, 40);
  if (!label) return null;
  const presets = loadUserPresets();
  presets[label] = normalize(appearance);
  try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch (error) { /* storage unavailable */ }
  return label;
}

export function deleteAppearancePreset(name) {
  const presets = loadUserPresets();
  if (!(name in presets)) return false;
  delete presets[name];
  try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch (error) { /* storage unavailable */ }
  return true;
}

export function appearancePresets() {
  return { ...BUILTIN_PRESETS, ...loadUserPresets() };
}

function appearanceFilter(a) {
  const isDefault = Math.abs(a.hue - DEFAULT_APPEARANCE.hue) < 0.01
    && Math.abs(a.saturation - DEFAULT_APPEARANCE.saturation) < 0.01
    && Math.abs(a.luminance - DEFAULT_APPEARANCE.luminance) < 0.01
    && Math.abs(a.contrast - DEFAULT_APPEARANCE.contrast) < 0.01;
  if (isDefault) return { filter: 'none', invert: 0 };

  const luminanceNorm = (a.luminance - DEFAULT_APPEARANCE.luminance) / (100 - DEFAULT_APPEARANCE.luminance);
  let invert = 0;
  let brightness = 1;
  if (luminanceNorm >= 0) {
    invert = Math.min(0.94, luminanceNorm * 0.94);
    brightness = 1 + 0.06 * (invert / 0.94);
  } else {
    brightness = Math.max(0.35, 1 + Math.max(-1, luminanceNorm) * 0.72);
  }
  const saturation = Math.max(0, a.saturation / DEFAULT_APPEARANCE.saturation);
  const contrast = Math.max(0.2, 1 + a.contrast / 100);
  const hue = a.hue - DEFAULT_APPEARANCE.hue + 180 * (invert / 0.94);
  return {
    invert,
    filter: `invert(${invert.toFixed(3)}) hue-rotate(${hue.toFixed(1)}deg) saturate(${saturation.toFixed(2)}) brightness(${brightness.toFixed(2)}) contrast(${contrast.toFixed(2)})`,
  };
}

/**
 * Applies an appearance to the whole document. Arrangement luminance and
 * contrast filter the timeline only; Plug-In and Score modes pick an extra
 * filter that accounts for the global invert when a light background is used.
 */
export function applyAppearance(appearance = loadAppearance()) {
  const a = normalize(appearance);
  const root = document.documentElement;
  const { filter, invert } = appearanceFilter(a);
  root.style.filter = filter === 'none' ? '' : filter;
  root.dataset.appearance = filter === 'none' ? 'default' : 'custom';

  const arrangeFilter = (Math.abs(a.arrangeLuminance) < 0.01 && Math.abs(a.arrangeContrast - 100) < 0.01)
    ? 'none'
    : `brightness(${(1 + a.arrangeLuminance / 100).toFixed(2)}) contrast(${(a.arrangeContrast / 100).toFixed(2)})`;
  root.style.setProperty('--arrange-filter', arrangeFilter);

  const lightBackground = invert > 0.45;
  let pluginExtra = 'none';
  if (!lightBackground) {
    if (a.pluginMode === 'light') pluginExtra = 'invert(0.94) hue-rotate(180deg)';
    else if (a.pluginMode === 'dark') pluginExtra = 'brightness(0.82)';
  } else if (a.pluginMode === 'dark') {
    pluginExtra = 'invert(0.9) hue-rotate(180deg) brightness(0.9)';
  }
  root.style.setProperty('--plugin-extra-filter', pluginExtra);

  let scoreExtra = 'none';
  if (!lightBackground) {
    if (a.scoreMode === 'light') scoreExtra = 'invert(1) hue-rotate(180deg)';
  } else if (a.scoreMode === 'dark') {
    scoreExtra = 'invert(1) hue-rotate(180deg)';
  }
  root.style.setProperty('--score-extra-filter', scoreExtra);
  root.dataset.pluginMode = a.pluginMode;
  root.dataset.scoreMode = a.scoreMode;
  root.dataset.skin = a.skin;
  return a;
}

/** Applies the saved appearance at startup and follows changes from other windows. */
export function applySavedAppearance() {
  const a = applyAppearance(loadAppearance());
  try {
    window.addEventListener('storage', (event) => {
      if (event.key === APPEARANCE_KEY) applyAppearance(loadAppearance());
    });
  } catch (error) { /* ignore */ }
  return a;
}
