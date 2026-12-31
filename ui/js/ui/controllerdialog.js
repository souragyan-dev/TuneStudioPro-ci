// Controllers & network audio dialog: save controller maps (Mackie MCU, OSC,
// EuCon) in the project and configure Dante/AES67 network-audio routing.

import { el, openDialog, toast } from '../controls.js';
import * as actions from '../actions.js';
import { OSC_ADDRESSES, createOscBridge, applyOscMessage, defaultNetworkAudio, setNetworkRoute, NETWORK_PROTOCOLS, EUCON_PROFILE } from '../osc.js';

export function openControllerDialog({ store, app }) {
  const body = el('div');
  let oscUrl = 'ws://localhost:8080';
  let bridge = null;
  let newType = 'mcu';

  const render = () => {
    body.replaceChildren();
    const project = store.project;
    const controllers = project.controllers || [];
    const network = { ...defaultNetworkAudio(), ...(project.networkAudio || {}) };

    // ── controller map ────────────────────────────────────────────────────
    const typeSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { newType = e.target.value; } });
    for (const [v, l] of [['mcu', 'Mackie MCU (USB MIDI)'], ['osc', 'OSC over WebSocket'], ['eucon', 'EuCon-style WebSocket'], ['eucon', 'EuCon']]) {
      const o = el('option', { value: v }, l); if (v === newType) o.selected = true; typeSelect.append(o);
    }
    const nameInput = el('input', { class: 'input', placeholder: 'Surface name', value: newType === 'mcu' ? 'X-Touch' : 'Studio OSC' });
    const urlInput = el('input', { class: 'input', placeholder: 'ws://host:port', value: oscUrl, style: { width: '160px' }, onchange: (e) => { oscUrl = e.target.value.trim(); } });

    const rows = controllers.map((ctrl) => el('div', { class: 'insp-row', style: { gap: '6px', flexWrap: 'wrap' } },
      el('span', { class: 'readout', style: { flex: '1' } },
        `${ctrl.type.toUpperCase()} · ${ctrl.name}${ctrl.url ? ` · ${ctrl.url}` : ' · Web MIDI'}`),
      el('button', { class: 'btn sm', onclick: () => {
        actions.updateProject(store, { controllers: controllers.filter((c) => c.id !== ctrl.id) }, 'Remove controller');
      } }, 'Remove'),
    ));

    body.append(
      el('div', { class: 'hint-text', style: { marginBottom: '8px' } },
        'MCU surfaces (X-Touch, Platform M+, QCon…) connect through the system MIDI ports automatically. '
        + 'OSC controllers talk to a WebSocket ↔ UDP bridge. The controller map is stored in the project.'),
      ...(rows.length ? rows : [el('div', { class: 'hint-text' }, 'No controllers mapped yet.')]),
      el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '5px', marginTop: '6px' } },
        el('span', { class: 'mini-label' }, 'Add'), typeSelect, nameInput, urlInput,
        el('button', {
          class: 'btn sm active',
          onclick: () => {
            const controller = {
              id: `ctl-${Date.now().toString(36)}`,
              type: newType,
              name: nameInput.value.trim() || 'Controller',
              url: newType === 'mcu' ? null : urlInput.value.trim(),
              channels: 8,
              mapping: newType === 'mcu' ? { faders: 8, transport: true, lcd: true } : { profile: 'default' },
            };
            actions.updateProject(store, { controllers: [...controllers, controller] }, 'Add controller');
            toast(`${controller.name} saved to the project`);
          },
        }, 'Add controller'),
      ),
      el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '5px', marginTop: '6px' } },
        el('button', {
          class: 'btn sm',
          onclick: () => {
            if (bridge) { bridge.disconnect(); bridge = null; toast('OSC bridge disconnected'); }
            else {
              bridge = createOscBridge({ store, app, url: oscUrl });
              toast(bridge.connect() ? `Connecting to ${oscUrl}…` : 'Could not open the OSC bridge');
            }
          },
        }, 'OSC bridge on/off'),
        el('button', {
          class: 'btn sm',
          onclick: () => {
            applyOscMessage(store, { address: OSC_ADDRESSES.trackMute(1), args: [store.project.tracks[0]?.mute ? 0 : 1] }, app);
            toast('OSC test: toggled track 1 mute');
          },
        }, 'OSC test'),
      ),
      el('div', { class: 'hint-text', style: { marginTop: '6px' } },
        `OSC map: ${OSC_ADDRESSES.trackFader('%track%')}, ${OSC_ADDRESSES.trackPan('%track%')}, ${OSC_ADDRESSES.masterVolume}, ${OSC_ADDRESSES.transportPlay} · EuCon profile ${EUCON_PROFILE.length} commands`),

      // ── network audio ────────────────────────────────────────────────────
      el('div', { class: 'mini-label', style: { marginTop: '12px' } }, 'Network audio (Dante / AES67)'),
    );

    const enableBox = el('input', { type: 'checkbox', onchange: (e) => {
      actions.updateProject(store, { networkAudio: { ...network, enabled: e.target.checked } }, 'Network audio');
    } });
    enableBox.checked = !!network.enabled;
    const protoSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => {
      actions.updateProject(store, { networkAudio: { ...network, protocol: e.target.value } }, 'Network protocol');
    } });
    for (const p of NETWORK_PROTOCOLS) {
      const o = el('option', { value: p }, p); if (p === network.protocol) o.selected = true; protoSelect.append(o);
    }
    const deviceInput = el('input', { class: 'input', value: network.device, style: { width: '170px' }, onchange: (e) => {
      actions.updateProject(store, { networkAudio: { ...network, device: e.target.value.trim() || 'Dante Virtual Soundcard' } }, 'Network device');
    } });
    const channelInput = el('input', { class: 'input', type: 'number', min: '2', max: '128', step: '1', value: String(network.channels), style: { width: '58px' }, onchange: (e) => {
      actions.updateProject(store, { networkAudio: { ...network, channels: Math.max(2, Math.min(128, Number(e.target.value) || 32)) } }, 'Network channels');
    } });

    const routeRows = [];
    const routeChannels = Math.min(16, network.channels);
    for (let ch = 1; ch <= routeChannels; ch++) {
      const select = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => {
        actions.updateProject(store, { networkAudio: setNetworkRoute(project, ch, e.target.value || null) }, 'Network route');
      } });
      select.append(el('option', { value: '' }, '—'));
      select.append(el('option', { value: 'master' }, 'Master L/R'));
      for (const track of project.tracks) {
        const o = el('option', { value: track.id }, track.name.slice(0, 18)); if (network.outputs?.[ch] === track.id) o.selected = true; select.append(o);
      }
      if (network.outputs?.[ch] === 'master') select.value = 'master';
      routeRows.push(el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
        el('span', { class: 'mini-label', style: { width: '54px' } }, `Out ${ch}`), select));
    }

    body.append(
      el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '6px' } },
        el('label', { style: { display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px' } }, enableBox, 'Enabled'),
        el('span', { class: 'mini-label' }, 'Protocol'), protoSelect,
        el('span', { class: 'mini-label' }, 'Device'), deviceInput,
        el('span', { class: 'mini-label' }, 'Channels'), channelInput,
      ),
      el('div', { class: 'hint-text', style: { marginTop: '4px' } },
        'Route each network output channel to a track or the master. The device itself appears as a CoreAudio / ASIO / WASAPI device in Audio settings (e.g. Dante Virtual Soundcard).'),
      el('div', { class: 'insp-grid', style: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', marginTop: '6px' } }, ...routeRows),
    );
  };

  const dlg = openDialog({
    title: 'Controllers & Network',
    body,
    footer: [el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Close')],
    width: 'min(560px, 100%)',
  });
  render();
  const off = store.on('project', () => { if (dlg.root.isConnected) render(); });
  const originalClose = dlg.close;
  dlg.close = () => { if (typeof off === 'function') off(); if (bridge) bridge.disconnect(); originalClose(); };
  return dlg;
}
