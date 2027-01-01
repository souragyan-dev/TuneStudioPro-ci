// Track icon library — small rendered instrument illustrations, not line glyphs.
// Every icon is a shaded SVG artwork (wood, brass, chrome, ebony, ivory, skin)
// sitting on a glossy tile whose colour comes from the track, so instruments
// stay recognisable and look physical even at 24–30 px.
//
// Materials are defined once in a hidden SVG (see ensureDefs) and referenced by
// every icon, which keeps the DOM light.

import { el } from './controls.js';

export const TRACK_ICON_GROUPS = [
  { id: 'global', label: 'Global' },
  { id: 'iranian', label: 'Iranian' },
  { id: 'kurdish', label: 'Kurdish' },
];

const MATERIALS = `
  <linearGradient id="t-wood" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#e0aa6a"/><stop offset="0.42" stop-color="#a2642f"/><stop offset="1" stop-color="#4a2711"/>
  </linearGradient>
  <linearGradient id="t-wood2" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#f6dcae"/><stop offset="0.45" stop-color="#cb9560"/><stop offset="1" stop-color="#7a4820"/>
  </linearGradient>
  <linearGradient id="t-maple" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#ffe0ac"/><stop offset="0.5" stop-color="#d89a52"/><stop offset="1" stop-color="#8a4f1d"/>
  </linearGradient>
  <linearGradient id="t-ebony" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#4b4e57"/><stop offset="0.5" stop-color="#181a1f"/><stop offset="1" stop-color="#040506"/>
  </linearGradient>
  <linearGradient id="t-brass" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#fff3c0"/><stop offset="0.34" stop-color="#e8bf58"/><stop offset="0.72" stop-color="#a2721f"/><stop offset="1" stop-color="#5a3b0f"/>
  </linearGradient>
  <linearGradient id="t-chrome" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#ffffff"/><stop offset="0.38" stop-color="#cdd4dc"/><stop offset="0.72" stop-color="#7d868f"/><stop offset="1" stop-color="#333940"/>
  </linearGradient>
  <linearGradient id="t-ivory" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fffaf0"/><stop offset="0.6" stop-color="#e9dabd"/><stop offset="1" stop-color="#b5a17f"/>
  </linearGradient>
  <radialGradient id="t-skin" cx="0.42" cy="0.38" r="0.72">
    <stop offset="0" stop-color="#fff6e4"/><stop offset="0.55" stop-color="#e4cda6"/><stop offset="1" stop-color="#a07d52"/>
  </radialGradient>
  <radialGradient id="t-sunburst" cx="0.5" cy="0.52" r="0.62">
    <stop offset="0" stop-color="#ffc96b"/><stop offset="0.42" stop-color="#de8428"/><stop offset="0.76" stop-color="#8f4113"/><stop offset="1" stop-color="#2c1206"/>
  </radialGradient>
  <radialGradient id="t-sunburst-blue" cx="0.5" cy="0.52" r="0.62">
    <stop offset="0" stop-color="#a9dcff"/><stop offset="0.42" stop-color="#3b82c4"/><stop offset="0.78" stop-color="#17395c"/><stop offset="1" stop-color="#06111d"/>
  </radialGradient>
  <radialGradient id="t-violin" cx="0.44" cy="0.42" r="0.68">
    <stop offset="0" stop-color="#ffd590"/><stop offset="0.45" stop-color="#c96a22"/><stop offset="0.82" stop-color="#6a2a0b"/><stop offset="1" stop-color="#2a0f04"/>
  </radialGradient>
  <linearGradient id="t-glass" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#2e333c"/><stop offset="0.55" stop-color="#15181d"/><stop offset="1" stop-color="#07090b"/>
  </linearGradient>
  <linearGradient id="t-screen" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#0d2f31"/><stop offset="0.5" stop-color="#1d7a75"/><stop offset="1" stop-color="#0a2022"/>
  </linearGradient>
  <linearGradient id="t-shell-red" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#ef7a63"/><stop offset="0.5" stop-color="#a92f21"/><stop offset="1" stop-color="#48100a"/>
  </linearGradient>
  <linearGradient id="t-reed" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#f7e2ab"/><stop offset="0.5" stop-color="#c7a259"/><stop offset="1" stop-color="#71501d"/>
  </linearGradient>
  <linearGradient id="t-copper" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#ffd7a6"/><stop offset="0.45" stop-color="#c97a3a"/><stop offset="1" stop-color="#5f3210"/>
  </linearGradient>
  <radialGradient id="t-drumhead" cx="0.45" cy="0.4" r="0.7">
    <stop offset="0" stop-color="#faf5ea"/><stop offset="0.6" stop-color="#d8d0bf"/><stop offset="1" stop-color="#87806f"/>
  </radialGradient>
  <filter id="t-sh" x="-20%" y="-20%" width="140%" height="145%">
    <feDropShadow dx="0" dy="1.1" stdDeviation="0.85" flood-color="#000000" flood-opacity="0.55"/>
  </filter>
`;

let defsReady = false;
function ensureDefs() {
  if (defsReady || typeof document === 'undefined') return;
  defsReady = true;
  const host = el('div', { class: 'tune-icon-defs', style: { position: 'absolute', width: '0', height: '0', overflow: 'hidden' } });
  host.innerHTML = `<svg width="0" height="0" aria-hidden="true"><defs>${MATERIALS}</defs></svg>`;
  document.body.append(host);
}

// ── helper shorthands used inside the artwork strings ───────────────────
const shadeStr = (amount) => `opacity="${amount}"`;
void shadeStr;

export const TRACK_ICONS = [
  // ══ Global ═══════════════════════════════════════════════════════════
  { id: 'drums', label: 'Drums', group: 'global', art:
    `<ellipse cx="24" cy="41" rx="15" ry="3" fill="#000" opacity="0.28"/>
     <path d="M11 24v13M37 24v12" stroke="url(#t-chrome)" stroke-width="1.5" stroke-linecap="round"/>
     <ellipse cx="11" cy="9.4" rx="7.2" ry="2.1" fill="url(#t-brass)"/>
     <ellipse cx="11" cy="8.4" rx="5" ry="1.3" fill="#fff3c0" opacity="0.55"/>
     <ellipse cx="37" cy="11.6" rx="6.6" ry="1.9" fill="url(#t-brass)" transform="rotate(11 37 11.6)"/>
     <circle cx="24" cy="31.5" r="11.4" fill="url(#t-shell-red)" stroke="url(#t-chrome)" stroke-width="1.5"/>
     <circle cx="24" cy="31.5" r="8.7" fill="url(#t-drumhead)"/>
     <circle cx="24" cy="31.5" r="1.9" fill="#2a1a12"/>
     <path d="M17.2 26.8c1.8-1.9 4.2-2.9 6.8-3" stroke="#fff" stroke-width="1.2" fill="none" opacity="0.35" stroke-linecap="round"/>
     <rect x="4.6" y="28.4" width="9.4" height="10.6" rx="2.4" fill="url(#t-shell-red)"/>
     <ellipse cx="9.3" cy="28.6" rx="4.7" ry="1.7" fill="url(#t-drumhead)" stroke="url(#t-chrome)" stroke-width="0.7"/>
     <rect x="34" y="28.8" width="8.8" height="9.6" rx="2.2" fill="url(#t-shell-red)"/>
     <ellipse cx="38.4" cy="29" rx="4.4" ry="1.6" fill="url(#t-drumhead)" stroke="url(#t-chrome)" stroke-width="0.7"/>
     <path d="M18.6 17.2 27 8.6M29.4 17.2 21 8.6" stroke="url(#t-maple)" stroke-width="1.9" stroke-linecap="round"/>` },

  { id: 'percussion', label: 'Percussion', group: 'global', art:
    `<ellipse cx="24" cy="42" rx="14" ry="2.6" fill="#000" opacity="0.28"/>
     <path d="M12.5 17.5h8.6l1.6 21.4c.2 2.2-2.2 3.2-5.9 3.2s-6.1-1-5.9-3.2z" fill="url(#t-wood)"/>
     <path d="M14 22.4h5.6l1.1 15.4h-7.8z" fill="#ffffff" opacity="0.09"/>
     <ellipse cx="16.8" cy="17.6" rx="4.3" ry="1.9" fill="url(#t-skin)" stroke="url(#t-chrome)" stroke-width="0.7"/>
     <path d="M27 22.5h8l1.3 16.6c.1 2-2 3-5.3 3s-5.4-1-5.3-3z" fill="url(#t-maple)"/>
     <path d="M28.4 26.4h5.2l.8 11.8h-6.8z" fill="#ffffff" opacity="0.12"/>
     <ellipse cx="31" cy="22.6" rx="4" ry="1.8" fill="url(#t-skin)" stroke="url(#t-chrome)" stroke-width="0.7"/>
     <path d="M12.6 26.8c2.6 1.2 5.8 1.2 8.4 0M27.1 30.8c2.4 1 5.4 1 7.8 0" stroke="url(#t-chrome)" stroke-width="0.9" fill="none" opacity="0.8"/>` },

  { id: 'bass', label: 'Bass', group: 'global', art:
    `<g transform="rotate(-32 24 24)">
       <rect x="21.2" y="1.6" width="6.6" height="5.4" rx="1.6" fill="url(#t-maple)"/>
       <circle cx="19.6" cy="3.2" r="1" fill="url(#t-chrome)"/><circle cx="19.6" cy="5.6" r="1" fill="url(#t-chrome)"/>
       <circle cx="29.4" cy="3.2" r="1" fill="url(#t-chrome)"/><circle cx="29.4" cy="5.6" r="1" fill="url(#t-chrome)"/>
       <rect x="22.6" y="6.6" width="3.8" height="24" rx="1" fill="url(#t-ebony)"/>
       <ellipse cx="22.4" cy="34.6" rx="11.6" ry="8.4" fill="url(#t-sunburst-blue)"/>
       <ellipse cx="25.8" cy="27.6" rx="7.4" ry="6" fill="url(#t-sunburst-blue)"/>
       <path d="M15.6 32.2c2.4-3.6 9.2-4.2 13.6-1.6" stroke="#ffffff" stroke-width="1.1" fill="none" opacity="0.3"/>
       <path d="M20.2 34.4 27.8 34.4 27 37.4 21 37.4Z" fill="#0d0f12"/>
       <rect x="19.8" y="38.6" width="8.4" height="1.8" rx="0.9" fill="url(#t-chrome)"/>
       <circle cx="30.6" cy="37.6" r="1.3" fill="url(#t-brass)"/>
       <path d="M23.5 7v28M25 7v28M26.5 7v28" stroke="#f6ead2" stroke-width="0.45" opacity="0.8"/>
     </g>` },

  { id: 'guitar', label: 'E-Guitar', group: 'global', art:
    `<g transform="rotate(-32 24 24)">
       <rect x="21" y="1.4" width="6.8" height="5.6" rx="1.7" fill="url(#t-maple)"/>
       <g fill="url(#t-chrome)"><circle cx="19.4" cy="3" r="0.9"/><circle cx="19.4" cy="5.2" r="0.9"/><circle cx="19.4" cy="7.4" r="0.9"/><circle cx="29.4" cy="3" r="0.9"/><circle cx="29.4" cy="5.2" r="0.9"/><circle cx="29.4" cy="7.4" r="0.9"/></g>
       <rect x="22.4" y="6.8" width="4" height="24" rx="1" fill="url(#t-ebony)"/>
       <ellipse cx="23" cy="35" rx="12.2" ry="8.8" fill="url(#t-sunburst)"/>
       <ellipse cx="26.4" cy="27.8" rx="7.8" ry="6.3" fill="url(#t-sunburst)"/>
       <path d="M15.6 33.6c1.2-4.4 5.6-7 10.4-6.8 3.6.2 6.8 1.6 8.8 4.2-2.2 3.8-6.8 6.2-11.6 6.2-3 0-5.6-.8-7.6-3.6z" fill="#f2ecdf" opacity="0.9"/>
       <rect x="19.4" y="33.2" width="2.6" height="5" rx="0.8" fill="#1b1d21"/>
       <rect x="24.4" y="32.2" width="2.6" height="5.4" rx="0.8" fill="#1b1d21"/>
       <rect x="20" y="39.2" width="8.2" height="1.9" rx="0.9" fill="url(#t-chrome)"/>
       <circle cx="31.4" cy="36.6" r="1.35" fill="url(#t-ivory)"/><circle cx="33.8" cy="33.8" r="1.35" fill="url(#t-ivory)"/>
       <path d="M22.8 7.2v27M24.4 7.2v27M26 7.2v27" stroke="#f8eed8" stroke-width="0.42" opacity="0.8"/>
     </g>` },

  { id: 'guitar-acoustic', label: 'Acoustic', group: 'global', art:
    `<g transform="rotate(-30 24 24)">
       <rect x="21.4" y="2.2" width="5.8" height="5" rx="1.5" fill="url(#t-wood)"/>
       <g fill="url(#t-chrome)"><circle cx="20" cy="3.6" r="0.8"/><circle cx="20" cy="5.6" r="0.8"/><circle cx="28.8" cy="3.6" r="0.8"/><circle cx="28.8" cy="5.6" r="0.8"/></g>
       <rect x="22.6" y="7" width="3.4" height="22" rx="1" fill="url(#t-ebony)"/>
       <ellipse cx="23.2" cy="35.2" rx="11.6" ry="9.6" fill="url(#t-wood2)"/>
       <ellipse cx="24.4" cy="27.6" rx="8.2" ry="6.9" fill="url(#t-wood2)"/>
       <ellipse cx="23.6" cy="32" rx="4" ry="3.6" fill="#1a1008"/>
       <ellipse cx="23.6" cy="32" rx="4.9" ry="4.4" fill="none" stroke="url(#t-brass)" stroke-width="0.7" opacity="0.85"/>
       <path d="M15.2 29.6c-2 2 -2.4 5.2-.6 7l4.2-2.4c-1.6-1.2-2-3.2-1-4.8z" fill="url(#t-ebony)" opacity="0.85"/>
       <rect x="18.4" y="39.6" width="10.4" height="2.1" rx="1" fill="url(#t-ebony)"/>
       <path d="M18 37.4c3.6 1.4 8 1.4 11.6 0" stroke="url(#t-brass)" stroke-width="0.8" fill="none"/>
       <path d="M23 7.4v29M24.6 7.4v29" stroke="#fbf1de" stroke-width="0.5" opacity="0.85"/>
     </g>` },

  { id: 'piano', label: 'Piano', group: 'global', art:
    `<rect x="4" y="9" width="40" height="9" rx="2.4" fill="url(#t-wood)"/>
     <rect x="4" y="9" width="40" height="3" rx="1.6" fill="#ffffff" opacity="0.16"/>
     <rect x="18" y="13.4" width="12" height="1.6" rx="0.8" fill="url(#t-brass)"/>
     <rect x="4.6" y="18" width="38.8" height="22.4" rx="2.2" fill="url(#t-ivory)" stroke="#3a2c1c" stroke-width="0.8"/>
     <g stroke="#a8936f" stroke-width="0.7"><path d="M10.4 18.4v21.4M16.2 18.4v21.4M22 18.4v21.4M27.8 18.4v21.4M33.6 18.4v21.4M39.4 18.4v21.4"/></g>
     <g fill="url(#t-ebony)"><rect x="8.2" y="18.2" width="3.2" height="12.6" rx="0.7"/><rect x="14" y="18.2" width="3.2" height="12.6" rx="0.7"/><rect x="25.6" y="18.2" width="3.2" height="12.6" rx="0.7"/><rect x="31.4" y="18.2" width="3.2" height="12.6" rx="0.7"/><rect x="37.2" y="18.2" width="3.2" height="12.6" rx="0.7"/></g>
     <path d="M8.5 19.4h2.6M14.3 19.4h2.6M25.9 19.4h2.6M31.7 19.4h2.6M37.5 19.4h2.6" stroke="#8d949c" stroke-width="0.7" opacity="0.8"/>
     <rect x="4.6" y="38.4" width="38.8" height="2.6" rx="1.2" fill="#2a1b0e" opacity="0.75"/>` },

  { id: 'synth', label: 'Synth', group: 'global', art:
    `<rect x="3" y="11" width="7" height="27" rx="2.6" fill="url(#t-wood)"/>
     <rect x="38" y="11" width="7" height="27" rx="2.6" fill="url(#t-wood)"/>
     <rect x="8" y="12" width="32" height="25" rx="2" fill="url(#t-glass)" stroke="#3b414b" stroke-width="0.8"/>
     <rect x="11" y="15" width="14" height="8.4" rx="1.2" fill="url(#t-screen)" stroke="#0a0d0f" stroke-width="0.8"/>
     <path d="M12.6 19.6c1.4 0 1.4-2.4 2.8-2.4s1.4 3.6 2.8 3.6 1.4-4 2.8-4 1.4 2.8 2.8 2.8" stroke="#8df3e4" stroke-width="0.9" fill="none" opacity="0.9"/>
     <g fill="#14171c" stroke="url(#t-chrome)" stroke-width="0.7"><circle cx="31.6" cy="17" r="3.1"/><circle cx="38" cy="17" r="2.4"/><circle cx="31.6" cy="25" r="2.4"/><circle cx="38" cy="25" r="3.1"/></g>
     <g stroke="#f4c26b" stroke-width="0.8" stroke-linecap="round"><path d="M31.6 17v-2M38 17v-1.6M31.6 25v-1.6M38 25v-2"/></g>
     <g fill="url(#t-ivory)"><rect x="11" y="29" width="2.9" height="5.4" rx="0.6"/><rect x="15.2" y="29" width="2.9" height="5.4" rx="0.6"/><rect x="19.4" y="29" width="2.9" height="5.4" rx="0.6"/><rect x="23.6" y="29" width="2.9" height="5.4" rx="0.6"/><rect x="27.8" y="29" width="2.9" height="5.4" rx="0.6"/></g>
     <g fill="url(#t-ebony)"><rect x="13.4" y="29" width="1.8" height="3.2" rx="0.4"/><rect x="17.6" y="29" width="1.8" height="3.2" rx="0.4"/><rect x="26" y="29" width="1.8" height="3.2" rx="0.4"/></g>` },

  { id: 'violin', label: 'Violin', group: 'global', art:
    `<path d="M4 42 43 8" stroke="url(#t-maple)" stroke-width="2" stroke-linecap="round"/>
     <path d="M5.4 40.4 42.6 7.4" stroke="#fbf3e2" stroke-width="0.8" opacity="0.75"/>
     <ellipse cx="21.6" cy="33.4" rx="9.6" ry="8.4" fill="url(#t-violin)"/>
     <ellipse cx="23.2" cy="25" rx="7.4" ry="6.6" fill="url(#t-violin)"/>
     <path d="M20 22.4c1.2 1.4 1 3.2-.4 4.2M25.2 33.4c-.6 1.8.2 3.6 1.8 4.4" stroke="#1a0d05" stroke-width="1" fill="none" opacity="0.75"/>
     <path d="M23 8.4 23.6 21M22.4 38.4 24.8 42.6" stroke="url(#t-ebony)" stroke-width="2" stroke-linecap="round"/>
     <circle cx="23.2" cy="8" r="2.2" fill="url(#t-violin)" stroke="#3a1a08" stroke-width="0.6"/>
     <path d="M17.6 32.8c1.8-1.4 4.2-1.4 6 0v4.8c-1.8 1.4-4.2 1.4-6 0z" fill="url(#t-ebony)"/>
     <path d="M13.4 39.8c2.6 1.4 6 1.8 9 .8" stroke="#1a0d05" stroke-width="1.4" fill="none" opacity="0.65"/>` },

  { id: 'cello', label: 'Cello', group: 'global', art:
    `<ellipse cx="22.4" cy="31.4" rx="11" ry="10" fill="url(#t-violin)"/>
     <ellipse cx="23.4" cy="21.6" rx="8.4" ry="7.4" fill="url(#t-violin)"/>
     <path d="M20 18c1.4 1.6 1.2 3.6-.4 4.6M25.6 31c-.8 2 0 4 2 5" stroke="#1a0d05" stroke-width="1.1" fill="none" opacity="0.75"/>
     <path d="M23.4 6.6 23.8 16M23 42.4v4.4" stroke="url(#t-ebony)" stroke-width="2.2" stroke-linecap="round"/>
     <circle cx="23.4" cy="6.4" r="2.4" fill="url(#t-violin)" stroke="#3a1a08" stroke-width="0.6"/>
     <circle cx="23.2" cy="47" r="1.1" fill="url(#t-chrome)"/>
     <path d="M17 29.6c2.2-1.6 5-1.6 7.2 0v5.2c-2.2 1.6-5 1.6-7.2 0z" fill="url(#t-ebony)"/>
     <path d="M35 8 15 39" stroke="url(#t-maple)" stroke-width="1.7" stroke-linecap="round"/>
     <path d="M35.8 8.8 15.8 39.6" stroke="#fbf3e2" stroke-width="0.7" opacity="0.7"/>` },

  { id: 'brass', label: 'Brass', group: 'global', art:
    `<g transform="rotate(-16 24 24)">
       <path d="M5 24.6c3-1.8 7.8-2 11 0 3 1.9 3 5.4 0 7.2-3.2 2-8 1.8-11 0" fill="none" stroke="url(#t-brass)" stroke-width="3.2" stroke-linecap="round"/>
       <path d="M16.6 27c6 0 12.4 0 16.4 0" stroke="url(#t-brass)" stroke-width="4.4" stroke-linecap="round"/>
       <path d="M32 20.6 45 14.4v20.4l-13-6.2z" fill="url(#t-brass)"/>
       <ellipse cx="44.6" cy="24.6" rx="1.9" ry="10" fill="#6b4513"/>
       <ellipse cx="44.6" cy="24.6" rx="1.2" ry="8.4" fill="#2b1a07"/>
       <path d="M11 22.4c2.4-1 5.4-1 7.8 0" stroke="#fff" stroke-width="0.9" fill="none" opacity="0.4"/>
       <g fill="url(#t-chrome)"><rect x="20" y="18.4" width="2.6" height="9.4" rx="1.1"/><rect x="24.2" y="18.4" width="2.6" height="9.4" rx="1.1"/><rect x="28.4" y="18.4" width="2.6" height="9.4" rx="1.1"/></g>
       <g fill="url(#t-ivory)"><circle cx="21.3" cy="17.4" r="1.7"/><circle cx="25.5" cy="17.4" r="1.7"/><circle cx="29.7" cy="17.4" r="1.7"/></g>
       <rect x="2.8" y="25.4" width="3.4" height="3.2" rx="1.1" fill="url(#t-chrome)"/>
     </g>` },

  { id: 'sax', label: 'Sax', group: 'global', art:
    `<path d="M18.6 7.6c3-3.4 9-3.2 11.4.6" fill="none" stroke="url(#t-brass)" stroke-width="3" stroke-linecap="round"/>
     <path d="M29 9.6c2.2 9.6 1.8 18.4-2.6 24.4-2.8 3.8-7.2 5.4-11.2 4.2" fill="none" stroke="url(#t-brass)" stroke-width="4.6" stroke-linecap="round"/>
     <path d="M14.2 30.8 22 26l6.6 9.6-11.4 6z" fill="url(#t-brass)"/>
     <ellipse cx="17.2" cy="34.4" rx="5.6" ry="4" fill="#3a2408" transform="rotate(-24 17.2 34.4)"/>
     <g fill="url(#t-ivory)" stroke="#7a5a18" stroke-width="0.4"><circle cx="28.6" cy="16" r="1.7"/><circle cx="29.4" cy="21" r="1.7"/><circle cx="29" cy="26" r="1.7"/><circle cx="27.2" cy="30.4" r="1.6"/></g>
     <path d="M30.6 12.6c.6 3 .6 6 .2 9" stroke="#fff" stroke-width="0.9" fill="none" opacity="0.38"/>
     <rect x="17.4" y="4.4" width="4" height="4.2" rx="1.4" fill="url(#t-ebony)"/>` },

  { id: 'vocal', label: 'Vocal', group: 'global', art:
    `<ellipse cx="24" cy="44.6" rx="10" ry="2" fill="url(#t-chrome)"/>
     <rect x="23" y="37" width="2" height="7" fill="url(#t-chrome)"/>
     <path d="M16.4 10.6c0-3.8 3.4-6 7.6-6s7.6 2.2 7.6 6v9.8c0 3.8-3.4 6-7.6 6s-7.6-2.2-7.6-6z" fill="url(#t-chrome)"/>
     <path d="M16.4 10.6c0-3.8 3.4-6 7.6-6s7.6 2.2 7.6 6v9.8c0 3.8-3.4 6-7.6 6s-7.6-2.2-7.6-6z" fill="none" stroke="#2c3239" stroke-width="1"/>
     <g stroke="#5b636c" stroke-width="0.6" opacity="0.8"><path d="M18 9h12M18 12.4h12M18 15.8h12M18 19.2h12"/><path d="M20.6 5.6v21M24 4.8v22.6M27.4 5.6v21"/></g>
     <rect x="18" y="25.6" width="12" height="11.4" rx="3.6" fill="url(#t-ebony)"/>
     <rect x="18" y="29.4" width="12" height="2.2" fill="url(#t-brass)"/>
     <path d="M19.4 34.4c3 1 6.2 1 9.2 0" stroke="#8a94a0" stroke-width="1" fill="none" opacity="0.6"/>
     <path d="M19.2 16.4c1.4-1.6 3.4-2.4 5.4-2.6" stroke="#fff" stroke-width="1.1" fill="none" opacity="0.5" stroke-linecap="round"/>` },

  { id: 'audio', label: 'Audio', group: 'global', art:
    `<rect x="4" y="9" width="40" height="30" rx="6" fill="url(#t-glass)" stroke="#3a4049" stroke-width="0.9"/>
     <rect x="4.8" y="9.8" width="38.4" height="12" rx="5" fill="#ffffff" opacity="0.05"/>
     <g fill="url(#t-brass)">
       <rect x="8.4" y="20.4" width="2.4" height="7.2" rx="1.2"/>
       <rect x="12.2" y="17" width="2.4" height="14" rx="1.2"/>
       <rect x="16" y="13.6" width="2.4" height="20.8" rx="1.2"/>
       <rect x="19.8" y="19" width="2.4" height="10" rx="1.2"/>
       <rect x="23.6" y="15" width="2.4" height="18" rx="1.2"/>
       <rect x="27.4" y="18.4" width="2.4" height="11.2" rx="1.2"/>
       <rect x="31.2" y="14.4" width="2.4" height="19.2" rx="1.2"/>
       <rect x="35" y="17.6" width="2.4" height="12.8" rx="1.2"/>
       <rect x="38.8" y="20.6" width="2.4" height="6.8" rx="1.2"/>
     </g>
     <path d="M7 24h34" stroke="#ffffff" stroke-width="0.5" opacity="0.22"/>` },

  { id: 'midi', label: 'MIDI', group: 'global', art:
    `<circle cx="24" cy="24" r="18" fill="url(#t-ebony)" stroke="url(#t-chrome)" stroke-width="2"/>
     <circle cx="24" cy="24" r="13" fill="#0a0c0f" stroke="#2c3239" stroke-width="1"/>
     <g fill="url(#t-brass)"><circle cx="17.4" cy="22.4" r="2"/><circle cx="21.4" cy="18.4" r="2"/><circle cx="26.6" cy="18.4" r="2"/><circle cx="30.6" cy="22.4" r="2"/><circle cx="24" cy="30.4" r="2"/></g>
     <g fill="#fff" opacity="0.45"><circle cx="16.9" cy="21.9" r="0.6"/><circle cx="20.9" cy="17.9" r="0.6"/><circle cx="26.1" cy="17.9" r="0.6"/><circle cx="30.1" cy="21.9" r="0.6"/><circle cx="23.5" cy="29.9" r="0.6"/></g>
     <path d="M12 14c3-4.6 8-7 13-6.6" stroke="#fff" stroke-width="1.1" fill="none" opacity="0.32" stroke-linecap="round"/>` },

  { id: 'folder', label: 'Folder bus', group: 'global', art:
    `<path d="M5.4 12.6c0-1.5 1.2-2.6 2.6-2.6h10.6l3.2 3.4h14.2c1.4 0 2.6 1.1 2.6 2.6v14.4c0 1.5-1.2 2.6-2.6 2.6H8c-1.4 0-2.6-1.1-2.6-2.6V12.6z" fill="url(#t-brass)" stroke="#5a3b0f" stroke-width="0.9"/>
     <path d="M6.6 18.4h34.8v4.2H6.6z" fill="#ffffff" opacity="0.16"/>
     <rect x="7.6" y="24.2" width="32.8" height="10.2" rx="2.4" fill="#1b1f25" opacity="0.55"/>
     <g fill="url(#t-chrome)"><circle cx="13.4" cy="29.3" r="2.2"/><circle cx="20.2" cy="29.3" r="2.2"/><circle cx="27" cy="29.3" r="2.2"/></g>
     <circle cx="36.2" cy="29.3" r="3.1" fill="url(#t-brass)" stroke="#5a3b0f" stroke-width="0.7"/>
     <circle cx="36.2" cy="29.3" r="1.4" fill="#fff3c0" opacity="0.6"/>
     <path d="M9.2 13.4c.4-1 1.2-1.6 2.2-1.6h10.2" stroke="#fff" stroke-width="0.9" fill="none" opacity="0.28" stroke-linecap="round"/>` },

  { id: 'bus', label: 'Bus', group: 'global', art:
    `<rect x="4" y="8" width="40" height="32" rx="7" fill="url(#t-glass)" stroke="#3a4049" stroke-width="0.9"/>
     <g fill="url(#t-chrome)"><circle cx="11" cy="16" r="2.8"/><circle cx="11" cy="24" r="2.8"/><circle cx="11" cy="32" r="2.8"/></g>
     <g fill="none" stroke="url(#t-brass)" stroke-width="2.2" stroke-linecap="round">
       <path d="M14 16c6 0 7 4 10.4 5.6"/><path d="M14 32c6 0 7-4 10.4-5.6"/><path d="M14 24h17.6"/>
     </g>
     <circle cx="36.4" cy="24" r="4.2" fill="url(#t-brass)" stroke="#5a3b0f" stroke-width="0.8"/>
     <circle cx="36.4" cy="24" r="2" fill="#fff3c0" opacity="0.6"/>` },

  { id: 'fx', label: 'FX', group: 'global', art:
    `<rect x="4.6" y="12" width="38.8" height="24" rx="3.4" fill="url(#t-glass)" stroke="#3a4049" stroke-width="0.9"/>
     <rect x="4.6" y="12" width="38.8" height="4" rx="2" fill="#ffffff" opacity="0.07"/>
     <g fill="#14171c" stroke="url(#t-chrome)" stroke-width="0.8"><circle cx="13.6" cy="22.6" r="4"/><circle cx="24" cy="22.6" r="4"/><circle cx="34.4" cy="22.6" r="4"/></g>
     <g stroke="#f4c26b" stroke-width="1.1" stroke-linecap="round"><path d="M13.6 21.4v-2.2M24 21.4v-2.2M34.4 21.4v-2.2"/></g>
     <g><circle cx="11.6" cy="31.4" r="1.2" fill="#72d79a"/><circle cx="16" cy="31.4" r="1.2" fill="#e3c86a"/><circle cx="20.4" cy="31.4" r="1.2" fill="#e0644f"/><rect x="26" y="30" width="13" height="2.6" rx="1.3" fill="#0b0d10" stroke="#2a3038" stroke-width="0.6"/><rect x="26.6" y="30.5" width="7" height="1.5" rx="0.8" fill="url(#t-brass)"/></g>
     <g fill="url(#t-chrome)"><circle cx="8" cy="15.4" r="0.9"/><circle cx="40" cy="15.4" r="0.9"/></g>` },

  // ══ Iranian ══════════════════════════════════════════════════════════
  { id: 'setar', label: 'Setar', group: 'iranian', art:
    `<g transform="rotate(-16 24 24)">
       <ellipse cx="21" cy="37.4" rx="6.4" ry="7.8" fill="url(#t-maple)"/>
       <ellipse cx="21" cy="37.6" rx="4.1" ry="5.2" fill="url(#t-wood2)"/>
       <path d="M17.4 36.6h7.2" stroke="url(#t-ebony)" stroke-width="1.1"/>
       <rect x="19.7" y="7.6" width="2.7" height="24.6" rx="1" fill="url(#t-ebony)"/>
       <g fill="url(#t-chrome)"><circle cx="18.2" cy="9.4" r="1.1"/><circle cx="23" cy="9.4" r="1.1"/><circle cx="18.2" cy="13" r="1.1"/><circle cx="23" cy="13" r="1.1"/></g>
       <g stroke="url(#t-brass)" stroke-width="0.8"><path d="M19.8 16.6h2.6M19.8 20.2h2.6M19.8 23.8h2.6M19.8 27.4h2.6"/></g>
       <path d="M20.4 9v28M22.1 9v28" stroke="#fbf1de" stroke-width="0.45" opacity="0.85"/>
       <path d="M18 8.2c2.4-2 5.4-2 7.4 0" stroke="url(#t-maple)" stroke-width="1.6" fill="none"/>
     </g>` },

  { id: 'tar', label: 'Tar', group: 'iranian', art:
    `<g transform="rotate(-12 24 24)">
       <ellipse cx="22.4" cy="28.4" rx="7.4" ry="6.4" fill="url(#t-maple)"/>
       <ellipse cx="21.4" cy="36.8" rx="8.6" ry="7.4" fill="url(#t-maple)"/>
       <ellipse cx="22.2" cy="31.4" rx="5" ry="9" fill="url(#t-wood2)"/>
       <path d="M22.2 25.4v14" stroke="url(#t-ebony)" stroke-width="1.2"/>
       <path d="M18.2 30.6 26.2 30.6" stroke="url(#t-maple)" stroke-width="1" opacity="0.8"/>
       <rect x="21" y="6.8" width="2.8" height="20" rx="1" fill="url(#t-ebony)"/>
       <g fill="url(#t-ivory)"><circle cx="19.4" cy="8" r="1.1"/><circle cx="25" cy="8" r="1.1"/><circle cx="19.4" cy="11.4" r="1.1"/><circle cx="25" cy="11.4" r="1.1"/><circle cx="19.4" cy="14.8" r="1.1"/><circle cx="25" cy="14.8" r="1.1"/></g>
       <g stroke="url(#t-brass)" stroke-width="0.8"><path d="M21.2 17.6h2.6M21.2 21h2.6M21.2 24.4h2.6"/></g>
       <path d="M21.8 8.6v23M23.2 8.6v23" stroke="#fbf1de" stroke-width="0.42" opacity="0.85"/>
     </g>` },

  { id: 'santur', label: 'Santur', group: 'iranian', art:
    `<ellipse cx="24" cy="42" rx="18" ry="2.4" fill="#000" opacity="0.28"/>
     <path d="M6.4 16.8 42.6 12.8 46 35.4 10.6 39.6Z" fill="url(#t-wood)"/>
     <path d="M9 19.4 40.8 15.8 43.4 33 12 36.6Z" fill="url(#t-wood2)" opacity="0.92"/>
     <g fill="#2a180b" opacity="0.85"><path d="M13 22.6 19 21.8 17.4 25.6 11.4 26.4Z"/><path d="M17.6 30.6 23.6 29.8 22 33.6 16 34.4Z"/><path d="M28 20.2 34 19.4 32.4 23.2 26.4 24Z"/><path d="M32.6 28.2 38.6 27.4 37 31.2 31 32Z"/></g>
     <g stroke="url(#t-brass)" stroke-width="0.62" opacity="0.95"><path d="M9.4 22.8 43.4 19M9 25.4 43 21.6M8.6 28 42.6 24.2M8.4 30.6 42.2 26.8M8.2 33.2 41.8 29.4"/></g>
     <path d="M6.4 16.8 42.6 12.8 43.4 15.4 7.4 19.4Z" fill="url(#t-wood)"/>
     <path d="M14 18.4 30 16.4" stroke="#fff" stroke-width="0.8" opacity="0.22"/>` },

  { id: 'kamancheh', label: 'Kamanche', group: 'iranian', art:
    `<path d="M4.6 43.4 42.8 9.6" stroke="url(#t-maple)" stroke-width="1.9" stroke-linecap="round"/>
     <path d="M5.8 42 42.2 8.8" stroke="#fbf3e2" stroke-width="0.7" opacity="0.7"/>
     <circle cx="21.4" cy="34" r="8" fill="url(#t-maple)"/>
     <circle cx="21.4" cy="34" r="5.2" fill="url(#t-skin)"/>
     <path d="M21.4 29v-21" stroke="url(#t-ebony)" stroke-width="2.6" stroke-linecap="round"/>
     <path d="M21.4 40v6" stroke="url(#t-chrome)" stroke-width="1.6" stroke-linecap="round"/>
     <g fill="url(#t-ivory)"><circle cx="18.4" cy="10.6" r="1.2"/><circle cx="24.4" cy="10.6" r="1.2"/><circle cx="18.4" cy="14" r="1.2"/><circle cx="24.4" cy="14" r="1.2"/></g>
     <g stroke="url(#t-brass)" stroke-width="0.7"><path d="M19.2 19.6h4.4M19.2 22.8h4.4"/></g>
     <path d="M18 33.2c2-1.2 4.8-1.2 6.8 0" stroke="url(#t-ebony)" stroke-width="1" fill="none"/>` },

  { id: 'ney', label: 'Ney', group: 'iranian', art:
    `<g transform="rotate(-32 24 24)">
       <rect x="21.4" y="2.6" width="5.2" height="43" rx="2.4" fill="url(#t-reed)"/>
       <rect x="21.4" y="2.6" width="1.7" height="43" rx="0.8" fill="#ffffff" opacity="0.22"/>
       <g stroke="#6d4d18" stroke-width="1" opacity="0.75"><path d="M21.4 9h5.2M21.4 17h5.2M21.4 27h5.2M21.4 36h5.2M21.4 43h5.2"/></g>
       <g fill="#2a1808"><circle cx="24" cy="11.4" r="1.25"/><circle cx="24" cy="14.4" r="1.25"/><circle cx="24" cy="20.4" r="1.25"/><circle cx="24" cy="23.4" r="1.25"/><circle cx="24" cy="30.4" r="1.25"/><circle cx="24" cy="33.4" r="1.25"/></g>
       <g fill="#ffffff" opacity="0.35"><circle cx="23.6" cy="11" r="0.45"/><circle cx="23.6" cy="20" r="0.45"/><circle cx="23.6" cy="30" r="0.45"/></g>
       <rect x="20.8" y="2" width="6.4" height="2.6" rx="1.2" fill="url(#t-brass)"/>
     </g>` },

  { id: 'tombak', label: 'Tombak', group: 'iranian', art:
    `<ellipse cx="24" cy="43.4" rx="11" ry="2.2" fill="#000" opacity="0.28"/>
     <path d="M11.6 18.8c2.6 3.8 6 6 8 7.6 1.2 1 1.6 2.2 1.4 4l-1.6 9.6c-.2 1.6.8 2.6 4.6 2.6s4.8-1 4.6-2.6l-1.6-9.6c-.2-1.8.2-3 1.4-4 2-1.6 5.4-3.8 8-7.6z" fill="url(#t-wood)"/>
     <path d="M14.8 21.6c2.2 2 4.6 3.4 6 4.6" stroke="#fff" stroke-width="1" fill="none" opacity="0.2"/>
     <ellipse cx="24" cy="18.4" rx="13.4" ry="5.6" fill="url(#t-skin)" stroke="url(#t-wood)" stroke-width="1.6"/>
     <ellipse cx="24" cy="18.4" rx="9.4" ry="3.6" fill="none" stroke="#b08c5e" stroke-width="0.7" opacity="0.7"/>
     <path d="M17.6 30.6c4 1.4 8.8 1.4 12.8 0" stroke="url(#t-brass)" stroke-width="1" fill="none" opacity="0.75"/>
     <path d="M20.4 38.6h7.2" stroke="url(#t-brass)" stroke-width="0.9" opacity="0.7"/>` },

  { id: 'oud', label: 'Oud', group: 'iranian', art:
    `<g transform="rotate(-14 24 24)">
       <path d="M22.4 20.6c-9.4 0-16.4 5.4-16.4 13 0 6.8 6.6 11.4 15.6 11.4 9.6 0 17.2-4.6 17.2-12 0-7.2-6.8-12.4-16.4-12.4z" fill="url(#t-wood)"/>
       <g stroke="#2c1608" stroke-width="0.7" opacity="0.55" fill="none">
         <path d="M8 28c5-3 13-4.4 22-4.2M7 33.6c6.4-3.4 15.4-4.6 26-3.6M9 39.6c6.6-3 15.4-4.2 24.6-3.2"/>
       </g>
       <circle cx="20.6" cy="33.6" r="4.2" fill="#1a0f07"/>
       <circle cx="20.6" cy="33.6" r="5.2" fill="none" stroke="url(#t-brass)" stroke-width="0.8" opacity="0.9"/>
       <path d="M16.2 37.8h8.8" stroke="url(#t-ebony)" stroke-width="1.2"/>
       <path d="M26.4 21.6 40.2 7.2l2.6-2.2" stroke="url(#t-ebony)" stroke-width="3" fill="none" stroke-linecap="round"/>
       <path d="M38.2 4.6 44 6.8 40.8 11.6Z" fill="url(#t-wood)"/>
       <g fill="url(#t-ivory)"><circle cx="39.4" cy="4.6" r="1"/><circle cx="42.4" cy="5.8" r="1"/><circle cx="40.4" cy="8.6" r="1"/></g>
       <path d="M25.4 22 39 8.6" stroke="#fbf1de" stroke-width="0.5" opacity="0.75"/>
     </g>` },

  { id: 'qanun', label: 'Qanun', group: 'iranian', art:
    `<ellipse cx="24" cy="42.4" rx="18" ry="2.2" fill="#000" opacity="0.28"/>
     <path d="M5 20.6 42.4 10.6 45.6 33.4 10.6 41.6Z" fill="url(#t-wood)"/>
     <path d="M8 22.6 40.6 14.2 43 31.4 12.4 38.6Z" fill="url(#t-maple)" opacity="0.95"/>
     <g stroke="url(#t-brass)" stroke-width="0.6" opacity="0.95"><path d="M10.6 25 42.6 17M10 27.4 42.4 19.4M9.6 29.8 42.2 21.8M9.2 32.2 42 24.2M8.8 34.6 41.8 26.6M8.4 37 41.6 29"/></g>
     <g fill="#22130a" opacity="0.8"><path d="M13.8 24.8 17 30.6 13.4 31.8Z"/><path d="M31.6 21.4 35 27.4 31.2 28.6Z"/></g>
     <g fill="url(#t-ivory)" stroke="#7d6a48" stroke-width="0.5"><circle cx="39.8" cy="13" r="1.5"/><circle cx="41.6" cy="15.6" r="1.5"/><circle cx="42.6" cy="18.6" r="1.5"/><circle cx="43.2" cy="21.8" r="1.5"/><circle cx="43.6" cy="25" r="1.5"/></g>
     <path d="M7 21.6 42.4 11.8" stroke="#fff" stroke-width="0.8" opacity="0.22"/>` },

  { id: 'tanbur', label: 'Tanbur', group: 'iranian', art:
    `<g transform="rotate(-14 24 24)">
       <ellipse cx="21.6" cy="38" rx="6" ry="7.4" fill="url(#t-wood)"/>
       <ellipse cx="21.6" cy="38" rx="4" ry="5" fill="url(#t-maple)"/>
       <path d="M18.6 36.6h6" stroke="url(#t-ebony)" stroke-width="1.1"/>
       <rect x="20.3" y="7.4" width="2.6" height="25.4" rx="1" fill="url(#t-wood)"/>
       <path d="M20.6 8v23M21.6 8v23M22.6 8v23" stroke="#fbf1de" stroke-width="0.4" opacity="0.85"/>
       <g fill="url(#t-ebony)"><circle cx="18.8" cy="9.6" r="1"/><circle cx="24.4" cy="9.6" r="1"/><circle cx="18.8" cy="13" r="1"/></g>
       <g stroke="url(#t-brass)" stroke-width="0.75"><path d="M20.4 16.4h2.4M20.4 20h2.4M20.4 23.6h2.4M20.4 27.2h2.4"/></g>
       <path d="M18.6 8.4c2-1.6 4.4-1.6 6.2 0" stroke="url(#t-wood)" stroke-width="1.6" fill="none"/>
     </g>` },

  // ══ Kurdish ══════════════════════════════════════════════════════════
  { id: 'diwan', label: 'Diwan', group: 'kurdish', art:
    `<g transform="rotate(-14 24 24)">
       <ellipse cx="21.4" cy="37.6" rx="7.4" ry="8.4" fill="url(#t-wood)"/>
       <ellipse cx="21.4" cy="37.8" rx="5" ry="6" fill="url(#t-maple)"/>
       <g fill="url(#t-brass)" opacity="0.85"><circle cx="21.4" cy="32.6" r="0.8"/><circle cx="17.6" cy="37.4" r="0.8"/><circle cx="25.2" cy="37.4" r="0.8"/><circle cx="21.4" cy="42.4" r="0.8"/></g>
       <path d="M19 37.2h4.8" stroke="url(#t-ebony)" stroke-width="1.1"/>
       <rect x="20" y="6.8" width="2.8" height="25.2" rx="1" fill="url(#t-wood2)"/>
       <path d="M20.4 7.6v24M21.4 7.6v24M22.4 7.6v24" stroke="#fbf1de" stroke-width="0.42" opacity="0.85"/>
       <path d="M20 7.4c1.6-2 4.4-2 6 0l-2.6 2.4-2.6-2.4z" fill="url(#t-wood)"/>
       <g fill="url(#t-ivory)"><circle cx="19" cy="9" r="1"/><circle cx="24.8" cy="9" r="1"/><circle cx="19" cy="12.4" r="1"/><circle cx="24.8" cy="12.4" r="1"/></g>
       <g stroke="url(#t-brass)" stroke-width="0.75"><path d="M20.2 16h2.4M20.2 19.6h2.4M20.2 23.2h2.4M20.2 26.8h2.4"/></g>
     </g>` },

  { id: 'saz', label: 'Saz', group: 'kurdish', art:
    `<g transform="rotate(-24 24 24)">
       <ellipse cx="20.4" cy="38" rx="6.2" ry="7" fill="url(#t-wood)"/>
       <ellipse cx="20.4" cy="38.2" rx="4.2" ry="5" fill="url(#t-wood2)"/>
       <path d="M17.4 37.4h6" stroke="url(#t-ebony)" stroke-width="1.1"/>
       <rect x="19.2" y="4.6" width="2.6" height="28.4" rx="1" fill="url(#t-maple)"/>
       <path d="M19.6 5.4v27M20.5 5.4v27M21.4 5.4v27" stroke="#fbf1de" stroke-width="0.4" opacity="0.88"/>
       <g fill="url(#t-ivory)"><circle cx="17.8" cy="6.4" r="1"/><circle cx="23.2" cy="6.4" r="1"/><circle cx="17.8" cy="9.6" r="1"/><circle cx="23.2" cy="9.6" r="1"/><circle cx="17.8" cy="12.8" r="1"/><circle cx="23.2" cy="12.8" r="1"/></g>
       <g stroke="url(#t-chrome)" stroke-width="0.7"><path d="M19.4 16.4h2.2M19.4 20h2.2M19.4 23.6h2.2M19.4 27.2h2.2"/></g>
     </g>` },

  { id: 'zurna', label: 'Zurna', group: 'kurdish', art:
    `<g transform="rotate(-14 24 24)">
       <path d="M22 8h4l5.4 29.4c.4 2.4-1.8 4-7.4 4s-7.8-1.6-7.4-4z" fill="url(#t-wood)"/>
       <path d="M23 9h1.4l4.2 29c.2 1.6-1.2 2.6-4.9 2.6s-5.1-1-4.9-2.6z" fill="#ffffff" opacity="0.12"/>
       <g fill="url(#t-brass)"><rect x="20" y="16" width="8" height="2" rx="1"/><rect x="18.6" y="28" width="10.8" height="2.2" rx="1.1"/><ellipse cx="24" cy="41" rx="7.4" ry="2.2"/></g>
       <ellipse cx="24" cy="41" rx="5.6" ry="1.4" fill="#2b1a07"/>
       <g fill="#1c0f06"><circle cx="24" cy="21" r="1.15"/><circle cx="24" cy="24" r="1.15"/><circle cx="24" cy="33.4" r="1.25"/></g>
       <rect x="22.4" y="3" width="3.2" height="6" rx="1.2" fill="url(#t-reed)"/>
       <rect x="22.4" y="3" width="1.1" height="6" rx="0.5" fill="#ffffff" opacity="0.35"/>
     </g>` },

  { id: 'daf', label: 'Daf', group: 'kurdish', art:
    `<ellipse cx="24" cy="42.6" rx="14" ry="2.2" fill="#000" opacity="0.28"/>
     <circle cx="24" cy="23.6" r="18.4" fill="none" stroke="url(#t-wood)" stroke-width="4.4"/>
     <circle cx="24" cy="23.6" r="15.8" fill="url(#t-skin)"/>
     <circle cx="24" cy="23.6" r="15.8" fill="none" stroke="#8a6438" stroke-width="1" opacity="0.6"/>
     <circle cx="24" cy="23.6" r="11.4" fill="none" stroke="#b08c5e" stroke-width="0.7" opacity="0.55"/>
     <g fill="url(#t-chrome)"><circle cx="15" cy="14.4" r="1.5"/><circle cx="33" cy="14.4" r="1.5"/><circle cx="12.6" cy="26" r="1.4"/><circle cx="35.4" cy="26" r="1.4"/><circle cx="17" cy="35.4" r="1.4"/><circle cx="31" cy="35.4" r="1.4"/></g>
     <g fill="url(#t-chrome)" opacity="0.85"><circle cx="8.6" cy="20.4" r="1.2"/><circle cx="39.4" cy="20.4" r="1.2"/><circle cx="24" cy="5.4" r="1.2"/></g>
     <path d="M12.4 18c2.6-5 8.4-8 14.2-7" stroke="#fff" stroke-width="1.1" fill="none" opacity="0.28" stroke-linecap="round"/>` },
];

export const TRACK_ICON_MAP = new Map(TRACK_ICONS.map((icon) => [icon.id, icon]));

// Rendered 3D icons (MIT-licensed Microsoft Fluent Emoji 3D set, see docs/09)
// for the instrument types that have a real 3D asset; the rest use the shaded
// vector artwork above on the same dark glass tile.
const ICON_IMAGES = {
  drums: 'assets/icons3d/drums.png',
  percussion: 'assets/icons3d/percussion.png',
  guitar: 'assets/icons3d/guitar.png',
  'guitar-acoustic': 'assets/icons3d/guitar-acoustic.png',
  piano: 'assets/icons3d/piano.png',
  synth: 'assets/icons3d/synth.png',
  violin: 'assets/icons3d/violin.png',
  brass: 'assets/icons3d/brass.png',
  sax: 'assets/icons3d/sax.png',
  vocal: 'assets/icons3d/vocal.png',
  audio: 'assets/icons3d/audio.png',
  midi: 'assets/icons3d/midi.png',
  fx: 'assets/icons3d/fx.png',
};

let tileUid = 0;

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
    [['bus', 'group'], 'bus'],
    [['folder', 'stack'], 'folder'],
  ];
  if (track.kind === 'group') return 'folder';
  for (const [needles, id] of rules) {
    if (needles.some((needle) => name.includes(needle))) return id;
  }
  if (track.kind === 'instrument') return 'synth';
  return 'audio';
}

/**
 * Builds the glossy 48-unit tile with the illustrated instrument in it.
 * The tile gradient is derived from the track colour so every icon carries
 * its track's identity while the artwork itself stays realistic.
 */
export function createTrackIcon(iconId, color = '#c98a4b', size = 24) {
  ensureDefs();
  const icon = TRACK_ICON_MAP.get(iconId) || TRACK_ICON_MAP.get('audio');
  const source = ICON_IMAGES[icon.id] || null;
  const tile = el('span', {
    class: `ticon${source ? ' ticon-3d' : ' ticon-vector'}`,
    title: icon.label,
    style: {
      width: `${size}px`,
      height: `${size}px`,
      background: `radial-gradient(130% 110% at 30% 0%, ${hexToRgba(color, 0.55)} 0%, rgba(21, 23, 28, 0.95) 58%, #0a0c0f 100%)`,
      borderColor: hexToRgba(color, 0.6),
    },
  });
  if (source) {
    tile.innerHTML = `<img src="${source}" alt="" draggable="false">`;
  } else {
    tile.innerHTML = `<svg viewBox="0 0 48 48" width="100%" height="100%" aria-hidden="true"><g filter="url(#t-sh)">${icon.art}</g></svg>`;
  }
  return tile;
}
