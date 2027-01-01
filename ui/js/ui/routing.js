// Routing workspace: an interactive signal-flow diagram of the session, drawn
// from the real project (tracks → inserts → sends → buses/FX → VCA → master → output).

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

export function createRoutingView({ store, engine }) {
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
    const buses = tracks.filter((t) => t.kind === 'bus' || t.kind === 'fx' || t.kind === 'group');
    const vcas = tracks.filter((t) => t.kind === 'vca');
    const regular = tracks.filter((t) => t.kind !== 'bus' && t.kind !== 'fx' && t.kind !== 'group' && t.kind !== 'vca');
    const rowH = 60;
    const height = Math.max(360, regular.length * rowH + 140 + buses.length * 70);
    const width = 1020;
    const diagram = svg('svg', { viewBox: `0 0 ${width} ${height}`, class: 'routing-svg', preserveAspectRatio: 'xMidYMin meet' });

    const masterX = 700, masterY = 40;
    const outX = 880, reverbY = height - 64;
    const hasReverb = tracks.some((t) => (t.sends?.reverb || 0) > 0) || (project.master?.reverbReturnDb ?? -8) > -60;
    const busY = new Map();
    buses.forEach((bus, index) => busY.set(bus.id, 150 + index * 70));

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
    diagram.append(svg('text', { x: outX + 12, y: masterY + 60, class: 'route-line' },
      engine.constructor?.name === 'NativeEngine' ? 'Native engine' : 'WebAudio engine'));
    diagram.append(svg('path', { d: `M ${masterX + 150} ${masterY + 38} C ${masterX + 190} ${masterY + 38}, ${outX - 40} ${masterY + 38}, ${outX} ${masterY + 38}`, class: 'route-wire' }));

    if (hasReverb) {
      diagram.append(svg('rect', { x: masterX, y: reverbY, width: 150, height: 52, rx: 8, class: 'route-node reverb' }));
      diagram.append(svg('text', { x: masterX + 12, y: reverbY + 22, class: 'route-title' }, 'Reverb Return'));
      diagram.append(svg('text', { x: masterX + 12, y: reverbY + 40, class: 'route-line' }, fmtDb(project.master?.reverbReturnDb ?? -8)));
      diagram.append(svg('path', { d: `M ${masterX + 75} ${reverbY} L ${masterX + 75} ${masterY + 76}`, class: 'route-wire' }));
    }

    // bus / FX nodes
    buses.forEach((bus) => {
      const y = busY.get(bus.id);
      const selected = store.selection.trackId === bus.id;
      const group = svg('g', { class: `route-track${selected ? ' selected' : ''}`, transform: `translate(340 ${y})`, style: 'cursor:pointer' });
      group.addEventListener('click', () => store.selectTrack(bus.id));
      group.append(svg('rect', { x: 0, y: 0, width: 230, height: 54, rx: 7, class: 'route-node bus' }));
      group.append(svg('rect', { x: 0, y: 0, width: 5, height: 54, rx: 2, fill: bus.color || '#6fa8c9' }));
      group.append(svg('text', { x: 14, y: 20, class: 'route-title' }, `${bus.kind === 'fx' ? 'FX' : bus.kind === 'group' ? 'Folder' : 'Bus'} · ${bus.name}`.slice(0, 28)));
      const inserts = (bus.inserts || []).map((p) => p.descriptor?.name || p.name || p.type).filter(Boolean);
      group.append(svg('text', { x: 14, y: 36, class: 'route-line' }, `${fmtDb(bus.volumeDb)} · ${inserts.length ? `INS: ${inserts.join(' › ')}`.slice(0, 30) : 'no inserts'}`));
      const members = tracks.filter((t) => t.outputBus === bus.id).length;
      group.append(svg('text', { x: 14, y: 48, class: 'route-line faint' },
        bus.kind === 'fx' ? 'Parallel FX return' : bus.kind === 'group' ? `Folder bus · ${members} track${members === 1 ? '' : 's'}` : 'Sub-mix bus'));
      diagram.append(group);
      const busMidY = y + 27;
      diagram.append(svg('path', {
        d: `M 570 ${busMidY} C 620 ${busMidY}, ${masterX - 80} ${masterY + 38}, ${masterX} ${masterY + 38}`,
        class: `route-wire${bus.mute ? ' muted' : ''}`,
      }));
    });

    // VCA nodes
    vcas.forEach((vca, index) => {
      const y = 40 + index * 62;
      const group = svg('g', { class: 'route-track', transform: `translate(340 ${y})`, style: 'cursor:pointer' });
      group.addEventListener('click', () => store.selectTrack(vca.id));
      group.append(svg('rect', { x: 0, y: 0, width: 230, height: 46, rx: 7, class: 'route-node vca' }));
      group.append(svg('text', { x: 14, y: 20, class: 'route-title' }, `VCA · ${vca.name}`.slice(0, 26)));
      const members = tracks.filter((t) => t.vcaId === vca.id).length;
      group.append(svg('text', { x: 14, y: 36, class: 'route-line' }, `${fmtDb(vca.volumeDb)} · controls ${members} track${members === 1 ? '' : 's'}`));
      diagram.append(group);
    });

    regular.forEach((track, index) => {
      const y = 20 + index * rowH;
      const selected = store.selection.trackId === track.id;
      const group = svg('g', { class: `route-track${selected ? ' selected' : ''}`, transform: `translate(24 ${y})`, style: 'cursor:pointer' });
      group.addEventListener('click', () => store.selectTrack(track.id));
      group.append(svg('rect', { x: 0, y: 0, width: 250, height: 50, rx: 7, class: 'route-node track' }));
      group.append(svg('rect', { x: 0, y: 0, width: 5, height: 50, rx: 2, fill: track.color || '#c98a4b' }));
      group.append(svg('text', { x: 14, y: 18, class: 'route-title' }, track.name.length > 26 ? `${track.name.slice(0, 25)}…` : track.name));
      const inserts = (track.inserts || []).map((p) => p.descriptor?.name || p.name || p.type).filter(Boolean);
      group.append(svg('text', { x: 14, y: 33, class: 'route-line' },
        `${fmtDb(track.volumeDb)} · pan ${Math.round((track.pan || 0) * 100)}${track.mute ? ' · M' : ''}${track.solo ? ' · S' : ''}${track.armed ? ' · ●' : ''}`));
      const extras = [];
      if (track.delayMs > 0) extras.push(`DLY ${Math.round(track.delayMs)}ms`);
      if (track.sidechainId) {
        const src = tracks.find((t) => t.id === track.sidechainId);
        if (src) extras.push(`SC: ${src.name.slice(0, 10)}`);
      }
      const vca = track.vcaId ? tracks.find((t) => t.id === track.vcaId) : null;
      if (vca) extras.push(`VCA ${vca.name.slice(0, 8)}`);
      group.append(svg('text', { x: 14, y: 45, class: 'route-line faint' },
        extras.length ? extras.join(' · ') : (inserts.length ? `INS: ${inserts.join(' › ')}`.slice(0, 38) : (track.kind === 'instrument' ? 'Instrument · Synth' : 'No inserts'))));
      diagram.append(group);

      const sx = 24 + 250, sy = y + 25;
      const targetBus = track.outputBus ? buses.find((b) => b.id === track.outputBus) : null;
      if (targetBus) {
        const ty = (busY.get(targetBus.id) || 150) + 27;
        diagram.append(svg('path', {
          d: `M ${sx} ${sy} C ${sx + 30} ${sy}, 320 ${ty}, 340 ${ty}`,
          class: `route-wire${track.mute ? ' muted' : ''}`,
        }));
      } else {
        diagram.append(svg('path', {
          d: `M ${sx} ${sy} C ${sx + 190} ${sy}, ${masterX - 160} ${masterY + 38}, ${masterX} ${masterY + 38}`,
          class: `route-wire${track.mute ? ' muted' : ''}`,
        }));
      }

      // reverb send (pre or post fader)
      const send = track.sends?.reverb || 0;
      if (hasReverb && send > 0.001) {
        const rx = 24 + 125, ry = y + 50;
        diagram.append(svg('path', {
          d: `M ${rx} ${ry} C ${rx + 30} ${ry + 80}, ${masterX - 60} ${reverbY + 26}, ${masterX} ${reverbY + 26}`,
          class: 'route-wire send',
        }));
        diagram.append(svg('text', { x: rx + 6, y: ry + 12, class: 'route-line faint' },
          `${track.sends?.preFader ? 'PRE' : 'POST'} RV ${Math.round(send * 100)}%`));
      }

      // VCA control wire (dashed)
      if (vca) {
        const vcaIndex = vcas.indexOf(vca);
        const vy = 40 + vcaIndex * 62 + 23;
        diagram.append(svg('path', {
          d: `M 340 ${vy} C 320 ${vy}, 300 ${sy}, 274 ${sy}`,
          class: 'route-wire vca-wire',
        }));
      }
    });

    const legendY = height - 26;
    const preCount = tracks.filter((t) => t.sends?.preFader && (t.sends?.reverb || 0) > 0).length;
    diagram.append(svg('text', { x: 24, y: legendY, class: 'route-line faint' },
      `Tracks ${regular.length} · Buses ${buses.length} · VCAs ${vcas.length} · Pre-fader sends ${preCount} · Sample rate ${project.sampleRate} Hz`));

    host.append(diagram);
  }

  store.on('project', () => { if (!root.hidden) render(); });
  store.on('selection', () => { if (!root.hidden) render(); });
  render();
  return { refresh: render, tick() {} };
}
