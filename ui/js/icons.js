// Track icon library — high-contrast instrument tiles that stay readable at
// small sizes. Global, Iranian and Kurdish instruments, drawn as SVG with a
// colour-derived gradient tile and a single-weight cream glyph (subtle depth
// via a drop shadow), so icons pick up the track colour automatically.

import { el } from './controls.js';

export const TRACK_ICON_GROUPS = [
  { id: 'global', label: 'Global' },
  { id: 'iranian', label: 'Iranian' },
  { id: 'kurdish', label: 'Kurdish' },
];

// Each glyph lives in a 24×24 box (rendered inside a 28×28 tile).
export const TRACK_ICONS = [
  // ── Global instruments ────────────────────────────────────────────────
  { id: 'drums', label: 'Drums', group: 'global', glyph:
    '<path d="M5.8 13.2c0-1 2.8-1.8 6.2-1.8s6.2.8 6.2 1.8v4.4c0 1-2.8 1.8-6.2 1.8s-6.2-.8-6.2-1.8z"/><ellipse cx="12" cy="13.2" rx="6.2" ry="1.8"/><path d="M7.4 4.2 14.4 10.4M16.6 4.2 9.6 10.4"/>' },
  { id: 'percussion', label: 'Percussion', group: 'global', glyph:
    '<circle cx="12" cy="12.4" r="8"/><circle cx="12" cy="12.4" r="5.4"/><circle cx="12" cy="12.4" r="1.6"/><circle cx="8" cy="9.6" r="0.9"/><circle cx="16" cy="9.6" r="0.9"/><circle cx="8" cy="15.4" r="0.9"/><circle cx="16" cy="15.4" r="0.9"/>' },
  { id: 'bass', label: 'Bass', group: 'global', glyph:
    '<path d="M19.4 4 12 11.6"/><path d="M9 11.2c2.5 0 4.4 1.6 4.4 3.8 0 2.7-2.5 4.8-5.4 4.8-2.4 0-4.2-1.7-4.2-4 0-2.2 2-4.6 5.2-4.6z"/><path d="M17.4 3l1.2 1.2M19.6 5.2l1.2 1.2M17.4 7.4l1.2 1.2M19.6 3l1.2 1.2"/><path d="M7 15.2h2.6"/>' },
  { id: 'guitar', label: 'Electric Guitar', group: 'global', glyph:
    '<path d="M11.4 11.7 18.4 4.7"/><path d="M8.6 10.4c1.9 0 3.2 1.2 3.2 2.8 0 .7-.4 1.3-.4 1.9 0 1.6-1.7 2.8-3.9 2.8-2.4 0-4.2-1.6-4.2-3.9 0-2.1 2.1-3.6 5.3-3.6z"/><path d="M16.8 3.2l1.2 1.2M19 5.4l1.2 1.2"/><path d="M6.9 14.9h2"/>' },
  { id: 'guitar-acoustic', label: 'Acoustic Guitar', group: 'global', glyph:
    '<path d="M11.6 11.4 18.4 4.6"/><path d="M8.8 9.8c1.9 0 3.1 1.1 3.1 2.6 0 .7-.4 1.2-.4 1.8 0 1.6-1.8 2.8-4 2.8-2.4 0-4.2-1.6-4.2-3.8 0-2 2-3.4 5.5-3.4z"/><circle cx="7.4" cy="14.4" r="1.3"/><path d="M16.9 3.3l1.1 1.1M18.9 5.3l1.1 1.1"/>' },
  { id: 'piano', label: 'Piano / Keys', group: 'global', glyph:
    '<rect x="3.2" y="5.6" width="17.6" height="12.8" rx="1.8"/><path d="M7.6 5.8v6M12 5.8v6M16.4 5.8v6"/><path d="M5.4 12.2v6M9.8 12.2v6M14.2 12.2v6M18.6 12.2v6"/>' },
  { id: 'synth', label: 'Synth / Pad', group: 'global', glyph:
    '<path d="M3.8 15.2c1.6 0 1.6-6.4 3.2-6.4s1.6 6.4 3.2 6.4 1.6-6.4 3.2-6.4 1.6 6.4 3.2 6.4 1.6-6.4 3.2-6.4 1.6 6.4 3.2 6.4"/><circle cx="8.4" cy="5.6" r="1.3"/><circle cx="14.4" cy="5.6" r="1.3"/>' },
  { id: 'violin', label: 'Violin / Strings', group: 'global', glyph:
    '<path d="M8.8 9.6c1.6 0 2.6 1 2.6 2.2 0 .7-.4 1.2-.4 1.8 0 1.4-1.5 2.4-3.3 2.4-2 0-3.6-1.5-3.6-3.4 0-1.8 1.8-3 4.7-3z"/><path d="M11 10.6 18.6 3"/><path d="M17.6 2.4l1.8 1.8M5.4 16.8l-1.2 3.2"/><path d="M4.4 6.2 20 18.2"/>' },
  { id: 'cello', label: 'Cello / Bass', group: 'global', glyph:
    '<path d="M9.4 9.2c1.5 0 2.4.9 2.4 2 0 .6-.4 1-.4 1.6 0 1.2-1.4 2.1-3 2.1-1.8 0-3.2-1.3-3.2-2.9 0-1.5 1.7-2.8 4.2-2.8z"/><path d="M11.4 10.2 16.8 3.4"/><path d="M15.8 2.8l1.8 1.6M12.2 21V8.8"/>' },
  { id: 'brass', label: 'Brass', group: 'global', glyph:
    '<path d="M3.6 10.4h9.6c2.4 0 4 1.2 4.8 2.8l1.8 3.2h-4.4c-1.7 0-3-1.1-4-2.4H3.6z"/><path d="M8 10.4V8M11.4 10.4V8"/><path d="M5.4 10.4V8.8"/>' },
  { id: 'sax', label: 'Sax / Woodwind', group: 'global', glyph:
    '<path d="M14.8 3.6c1.5 0 2.6 1.1 2.6 2.6 0 4.2-1.1 7.2-3.6 9.7-2 2-4.7 2.8-7.1 2.2-.8-.2-1.2-1-.8-1.7.8-1.7 2.3-2.5 4-2.5 1.7 0 3-1.1 3.8-2.8.6-1.4.8-3.3.8-4.9 0-1.5.8-2.6 2.1-2.6z"/><path d="M8.6 16.4c.8.5 1.7.7 2.6.5"/>' },
  { id: 'vocal', label: 'Vocal / Mic', group: 'global', glyph:
    '<rect x="9" y="3.2" width="6" height="10.2" rx="3"/><path d="M6 11.2c0 3.3 2.7 6 6 6s6-2.7 6-6"/><path d="M12 17.2v3.2M8.8 20.4h6.4"/>' },
  { id: 'audio', label: 'Audio', group: 'global', glyph:
    '<path d="M4 12h0M6.6 8.4v7.2M9.6 5.4v13.2M12.6 9v6M15.6 6.4v11.2M18.6 9.8v4.4"/>' },
  { id: 'midi', label: 'MIDI', group: 'global', glyph:
    '<path d="M4.8 15.6v-3a7.2 7.2 0 0114.4 0v3z"/><circle cx="8.6" cy="12.8" r="0.95"/><circle cx="10.8" cy="10.6" r="0.95"/><circle cx="13.2" cy="10.6" r="0.95"/><circle cx="15.4" cy="12.8" r="0.95"/><path d="M8 18.6h8"/>' },
  { id: 'bus', label: 'Bus', group: 'global', glyph:
    '<circle cx="4.4" cy="6.4" r="1.5"/><circle cx="4.4" cy="17.6" r="1.5"/><path d="M4.4 6.4h5c2.4 0 3.4 1.8 4.8 3.6s2.4 3.6 4.8 3.6"/><path d="M4.4 17.6h5c2.4 0 3.4-1.8 4.8-3.6"/><path d="M17.6 11.6 20 13.6l-2.4 2"/>' },
  { id: 'fx', label: 'FX', group: 'global', glyph:
    '<path d="M11 4.2l1.5 3.9 3.9 1.5-3.9 1.5L11 15l-1.5-3.9-3.9-1.5 3.9-1.5z"/><path d="M17.6 14.4l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7z"/>' },
  // ── Iranian instruments ───────────────────────────────────────────────
  { id: 'setar', label: 'Setar', group: 'iranian', glyph:
    '<path d="M17.4 3.6 11 13.8"/><path d="M8.4 13.4c1.7 0 2.9 1.2 2.9 2.8 0 1.8-1.7 3.2-3.8 3.2-1.9 0-3.3-1.2-3.3-2.8 0-1.8 1.8-3.2 4.2-3.2z"/><path d="M16.4 3l2 1.1M14.8 5.6l2 1.1"/>' },
  { id: 'tar', label: 'Tar', group: 'iranian', glyph:
    '<path d="M9.2 10c1.5 0 2.5.9 2.5 2.1 0 .7-.4 1.1-.4 1.7 0 1.4-1.5 2.6-3.5 2.6-2 0-3.6-1.5-3.6-3.3 0-1.7 1.7-3.1 5-3.1z"/><path d="M11 11.6 18 5"/><path d="M16.6 3.8l2.4 1M15.2 6l2.4 1"/><path d="M6.6 13.6h3"/>' },
  { id: 'santur', label: 'Santur', group: 'iranian', glyph:
    '<path d="M3.8 8.4h16.4l-2.4 9.2H6.2z"/><path d="M7 10.4v5.6M10 10.4v5.6M13 10.4v5.6M16 10.4v5.6"/><path d="M5.8 16h12.4"/>' },
  { id: 'kamancheh', label: 'Kamancheh', group: 'iranian', glyph:
    '<circle cx="9" cy="13.6" r="3.9"/><path d="M9 9.7V3.8M9 17.5V21"/><path d="M20 4.8 15.2 19.2"/>' },
  { id: 'ney', label: 'Ney', group: 'iranian', glyph:
    '<path d="M5.2 19.6 18.2 4.4"/><path d="M9.2 14.2l1.4.6M11.8 11.2l1.4.6M14.4 8.2l1.4.6"/><path d="M17.2 3.4l2 1.7"/>' },
  { id: 'tombak', label: 'Tombak', group: 'iranian', glyph:
    '<path d="M7 6.6c0-1 2.2-1.8 5-1.8s5 .8 5 1.8c0 1.8-1.6 3.5-2.5 5-.8 1.3-.8 2.5-.4 4.5.3 1.5-.6 2.6-2.1 2.6s-2.4-1.1-2.1-2.6c.4-2 .4-3.2-.4-4.5C8.6 10.1 7 8.4 7 6.6z"/><path d="M9.6 8.6h4.8"/>' },
  { id: 'daf', label: 'Daf', group: 'kurdish', glyph:
    '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4.2"/><path d="M12 4.4v1.6M12 18v1.6M4.4 12h1.6M18 12h1.6M6.6 6.6l1.2 1.2M17.4 6.6l-1.2 1.2M6.6 17.4l1.2-1.2M17.4 17.4l-1.2-1.2"/>' },
  { id: 'oud', label: 'Oud / Barbat', group: 'iranian', glyph:
    '<path d="M8.4 10.4c2.1 0 3.6 1.4 3.6 3.2 0 2.1-2.1 3.8-4.8 3.8-2.3 0-4-1.5-4-3.6 0-2 2-3.4 5.2-3.4z"/><path d="M11.4 11.6 18 5.2l1.6-2"/><circle cx="8.6" cy="14.8" r="1"/>' },
  { id: 'qanun', label: 'Qanun', group: 'iranian', glyph:
    '<path d="M3.4 8.8h15.8l1.4 9.2H6.6z"/><path d="M8 9.6v7.6M11.6 9.6v7.6M15.2 9.6v7.6"/><circle cx="19.6" cy="6.6" r="1"/>' },
  { id: 'tanbur', label: 'Tanbur', group: 'iranian', glyph:
    '<path d="M9 11.4c1.7 0 2.9 1.1 2.9 2.7 0 1.8-1.7 3.2-3.8 3.2-1.9 0-3.3-1.2-3.3-2.9 0-1.7 1.7-2.9 4.2-3z"/><path d="M11.4 12.4 18.2 5l.9-1.8"/><path d="M16.6 4.4l2 1.2"/>' },
  // ── Kurdish instruments ───────────────────────────────────────────────
  { id: 'diwan', label: 'Diwan', group: 'kurdish', glyph:
    '<path d="M9.2 11c1.9 0 3.3 1.2 3.3 2.9 0 1.9-1.9 3.5-4.3 3.5-2.1 0-3.7-1.4-3.7-3.3 0-1.8 1.7-3.1 4.7-3.1z"/><path d="M12 12 18.4 4.8l.8-1.8"/><path d="M16.8 4.6l2.2 1.2M14.8 7l2.2 1.2"/>' },
  { id: 'saz', label: 'Saz / Bağlama', group: 'kurdish', glyph:
    '<path d="M8.8 11.6c1.6 0 2.7 1 2.7 2.4 0 1.6-1.6 3-3.5 3-1.8 0-3.2-1.2-3.2-2.8 0-1.5 1.4-2.6 4-2.6z"/><path d="M11 12.2 18.2 5"/><path d="M16 3.6l1.2 1.2M18 5.6l1.2 1.2M17.4 2.4l1.2 1.2"/>' },
  { id: 'zurna', label: 'Zurna / Sorna', group: 'kurdish', glyph:
    '<path d="M10.6 3.6 8 9.2l-1.4 8.4c-.2 1.2.6 2.2 1.8 2.2h1c1.2 0 2-1 1.8-2.2L10 9.2"/><path d="M10.6 3.6l2.4-1M9 7.2l-2.6-1M8 11.4l-2.8-.6"/>' },
];

export const TRACK_ICON_MAP = new Map(TRACK_ICONS.map((icon) => [icon.id, icon]));

let gradientUid = 0;

export function hexToRgb(hex) {
  const clean = String(hex || '').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0').slice(0, 6);
  const value = parseInt(full, 16);
  if (!Number.isFinite(value)) return { r: 201, g: 138, b: 75 };
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

/** amount > 0 mixes toward white, < 0 toward black (−1…1). Returns #rrggbb. */
export function shade(hex, amount) {
  const { r, g, b } = hexToRgb(hex);
  const mix = (channel) => {
    const target = amount >= 0 ? 255 : 0;
    const t = Math.min(1, Math.abs(amount));
    return Math.round(channel + (target - channel) * t);
  };
  const toHex = (v) => v.toString(16).padStart(2, '0');
  return `#${toHex(mix(r))}${toHex(mix(g))}${toHex(mix(b))}`;
}

export function hexToRgba(hex, alpha = 1) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Guesses a sensible icon from the track's name and kind. */
export function inferTrackIcon(track) {
  if (!track) return 'audio';
  if (track.icon && TRACK_ICON_MAP.has(track.icon)) return track.icon;
  const name = String(track.name || '').toLowerCase();
  const rules = [
    [['diwan', 'دیوان'], 'diwan'],
    [['saz', 'باغلاما', 'باغلما'], 'saz'],
    [['zurna', 'sorna', 'زرنا', 'سرنا'], 'zurna'],
    [['daf', 'دف'], 'daf'],
    [['tombak', 'tonbak', 'تنبک', 'تنبك'], 'tombak'],
    [['santur', 'santoor', 'سنتر', 'سنتور'], 'santur'],
    [['kamanche', 'kamancheh', 'کمانچه'], 'kamancheh'],
    [['setar', 'سه تار', 'سه‌تار'], 'setar'],
    [['tanbur', 'تنبور'], 'tanbur'],
    [['qanun', 'قانون'], 'qanun'],
    [['oud', 'barbat', 'عود', 'بربط'], 'oud'],
    [['ney', 'نی '], 'ney'],
    [['tar', 'تار'], 'tar'],
    [['kick', 'snare', 'drum', 'درام', 'درامز', 'کیک', 'drumkit'], 'drums'],
    [['perc', 'cong', 'shaker', 'پرکاشن', 'کوبه'], 'percussion'],
    [['bass', 'باس', 'بیس', 'sub'], 'bass'],
    [['acoustic', 'کلاسیک', 'آکوستیک'], 'guitar-acoustic'],
    [['guitar', 'گیتار'], 'guitar'],
    [['cello', 'contrabass', 'ویولنسل'], 'cello'],
    [['violin', 'string', 'ویولن', 'استرینگ'], 'violin'],
    [['piano', 'keys', 'key ', 'پیانو', 'کیبورد'], 'piano'],
    [['synth', 'pad', 'lead', 'سینت', 'پد'], 'synth'],
    [['brass', 'trumpet', 'horn', 'برنجی'], 'brass'],
    [['sax', 'ساکس'], 'sax'],
    [['vocal', 'vox', 'voice', 'وکال', 'آواز', 'خواننده'], 'vocal'],
    [['midi', 'میدی'], 'midi'],
    [['fx', 'effect', 'افکت'], 'fx'],
    [['bus', 'group', 'bus '], 'bus'],
  ];
  for (const [needles, id] of rules) {
    if (needles.some((needle) => name.includes(needle))) return id;
  }
  if (track.kind === 'instrument') return 'synth';
  return 'audio';
}

/** Builds the 28×28 tile for an icon id in the given colour. */
export function createTrackIcon(iconId, color = '#c98a4b', size = 22) {
  const icon = TRACK_ICON_MAP.get(iconId) || TRACK_ICON_MAP.get('audio');
  const tile = el('span', {
    class: 'ticon',
    title: icon.label,
    style: { width: `${size}px`, height: `${size}px` },
  });
  gradientUid += 1;
  const gid = `ticon-g${gradientUid}`;
  tile.innerHTML = `<svg viewBox="0 0 28 28" width="${size}" height="${size}" aria-hidden="true">
    <defs>
      <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${shade(color, 0.34)}"/>
        <stop offset="0.52" stop-color="${color}"/>
        <stop offset="1" stop-color="${shade(color, -0.46)}"/>
      </linearGradient>
    </defs>
    <rect x="0.8" y="0.8" width="26.4" height="26.4" rx="7.4" fill="url(#${gid})" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
    <rect x="1.7" y="1.7" width="24.6" height="24.6" rx="6.7" fill="none" stroke="rgba(255,255,255,0.26)" stroke-width="0.7"/>
    <g transform="translate(2 2)" fill="none" stroke="#fdf6e9" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" style="filter: drop-shadow(0 1px 0.8px rgba(0,0,0,0.55))">${icon.glyph}</g>
  </svg>`;
  return tile;
}
