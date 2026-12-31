// Routing workspace: an interactive signal-flow diagram of the session, drawn
// from the real project (tracks → inserts → sends → master → audio output).

import { el } from '../controls.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svg(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  if (text != null) node.textContent = text;
  return node;
}

function fmtDb(value) {
  return `${value > 0 ? '+' : ''}${Number(value || 0).toFixed(1)} dB`;
}

export function createRoutingView({ store, engine, app }) {
  const root = document.getElementById('routing');
  const host = el('div', { class: 'routing-host' });
  root.append(
    el('div', { class: 'ws-header' },
      el('div', { class: 'ws-title' }, 'Routing & Hardware'),
      el('span', { class: 'hint-text' }, 'Signal flow of the session — click a track to select it'),
    ),
    host,
  );

  function render() {
    host.replaceChildren();
    const project = store.project;
    const tracks = project.tracks;
    const rowH = 64;
    const height = Math.max(340, tracks.length * rowH + 120);
    const width = 980;
    const diagram = svg('svg', { viewBox: `0 0 ${width} ${height}`, class: 'routing-svg', preserveAspectRatio: 'xMidYMin meet' });

    const masterX = 640, masterY = Math.max(40, (tracks.length * rowH) / 2 - 20);
    const outX = 840, reverbY = height - 70;
    const hasReverb = tracks.some((t) => (t.sends?.reverb || 0) > 0) || (project.master?.reverbReturnDb ?? -8) > -60;

    // master node
    diagram.append(svg('rect', { x: masterX, y: masterY, width: 150, height: 76, rx: 8, class: 'route-node master' }));
    diagram.append(svg('text', { x: masterX + 12, y: masterY + 22, class: 'route-title' }, 'Master Bus'));
    diagram.append(svg('text', { x: masterX + 12, y: masterY + 42, class: 'route-line' }, fmtDb(project.master?.volumeDb || 0)));
    diagram.append(svg('text', { x: masterX + 12, y: masterY + 60, class: 'route-line' },
      project.master?.limiter ? `Limiter ${Number(project.master?.ceilingDb ?? -0.3).toFixed(1)} dB` : 'Limiter off'));

    // output node
    diagram.append(svg('rect', { x: outX, y: masterY, width: 130, height: 76, rx: 8, class: 'route-node out' }));
    diagram.append(svg('text', { x: outX + 12, y: masterY + 22, class: 'route-title' }, 'Audio Output'));
    diagram.append(svg('text', { x: outX + 12, y: masterY + 42, class: 'route-line' }, `Stereo · ${project.sampleRate / 1000} kHz`));
    diagram.append(svg('text', { x: outX + 12, y: masterY + 60, class: 'route-line' }, engine.constructor?.name === 'NativeEngine' ? 'Native engine' : 'WebAudio engine'));
    diagram.append(svg('path', { d: `M ${masterX + 150} ${masterY + 38} C ${masterX + 190} ${masterY + 38}, ${outX - 40} ${masterY + 38}, ${outX} ${masterY + 38}`, class: 'route-wire' }));

    if (hasReverb) {
      diagram.append(svg('rect', { x: masterX, y: reverbY, width: 150, height: 52, rx: 8, class: 'route-node reverb' }));
      diagram.append(svg('text', { x: masterX + 12, y: reverbY + 22, class: 'route-title' }, 'Reverb Return'));
      diagram.append(svg('text', { x: masterX + 12, y: reverbY + 40, class: 'route-line' }, fmtDb(project.master?.reverbReturnDb ?? -8)));
      diagram.append(svg('path', { d: `M ${masterX + 75} ${reverbY} L ${masterX + 75} ${masterY + 76}`, class: 'route-wire' }));
    }

    tracks.forEach((track, index) => {
      const y = 20 + index * rowH;
      const selected = store.selection.trackId === track.id;
      const group = svg('g', { class: `route-track${selected ? ' selected' : ''}`, transform: `translate(24 ${y})`, style: 'cursor:pointer' });
      group.addEventListener('click', () => store.selectTrack(track.id));
      group.append(svg('rect', { x: 0, y: 0, width: 250, height: 52, rx: 7, class: 'route-node track' }));
      group.append(svg('rect', { x: 0, y: 0, width: 5, height: 52, rx: 2, fill: track.color || '#c98a4b' }));
      group.append(svg('text', { x: 14, y: 19, class: 'route-title' }, track.name.length > 26 ? `${track.name.slice(0, 25)}…` : track.name));
      const inserts = (track.inserts || []).map((p) => p.descriptor?.name || p.name || p.type).filter(Boolean);
      group.append(svg('text', { x: 14, y: 35, class: 'route-line' },
        `${fmtDb(track.volumeDb)} · ${Math.round((track.pan || 0) * 100)} pan${track.mute ? ' · M' : ''}${track.solo ? ' · S' : ''}${track.armed ? ' · ●' : ''}`));
      group.append(svg('text', { x: 14, y: 47, class: 'route-line faint' },
        inserts.length ? `INS: ${inserts.join(' › ').slice(0, 38)}` : (track.kind === 'instrument' ? 'Instrument · Synth' : 'No inserts')));
      diagram.append(group);

      // wire to master bus
      const sx = 24 + 250, sy = y + 26;
      diagram.append(svg('path', {
        d: `M ${sx} ${sy} C ${sx + 140} ${sy}, ${masterX - 140} ${masterY + 38}, ${masterX} ${masterY + 38}`,
        class: `route-wire${track.mute ? ' muted' : ''}`,
      }));
      // reverb send
      const send = track.sends?.reverb || 0;
      if (hasReverb && send > 0.001) {
        const rx = 24 + 125, ry = y + 52;
        diagram.append(svg('path', {
          d: `M ${rx} ${ry} C ${rx + 30} ${ry + 80}, ${masterX - 60} ${reverbY + 26}, ${masterX} ${reverbY + 26}`,
          class: 'route-wire send',
        }));
        diagram.append(svg('text', { x: rx + 6, y: ry + 12, class: 'route-line faint' }, `RV ${Math.round(send * 100)}%`));
      }
    });

    // hardware / controller legend
    const legendY = height - 26;
    diagram.append(svg('text', { x: 24, y: legendY, class: 'route-line faint' },
      `Tracks ${tracks.length} · Sample rate ${project.sampleRate} Hz · MIDI controllers and MCU surfaces connect through the system MIDI ports`));

    host.append(diagram);
  }

  store.on('project', () => { if (!root.hidden) render(); });
  store.on('selection', () => { if (!root.hidden) render(); });
  render();
  return { refresh: render, tick() {} };
}
