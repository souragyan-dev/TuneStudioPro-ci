// Surround / Atmos export dialog: pick a layout, place each track in 3D
// (azimuth / elevation), render the session and write an ADM-BWF master.

import { el, openDialog, toast } from '../controls.js';
import * as actions from '../actions.js';
import { downloadBytes } from '../audio/wav.js';
import { SURROUND_FORMATS, surroundFormat, renderSurround, encodeAdmBwf, admXml } from '../audio/surround.js';

export function openSurroundDialog({ store }) {
  const body = el('div');
  let formatId = store.project.surround?.format || '5.1';
  let busy = false;

  const render = () => {
    body.replaceChildren();
    const project = store.project;
    const format = surroundFormat(formatId);
    const tracks = project.tracks.filter((t) => t.kind !== 'vca' && t.kind !== 'bus' && t.kind !== 'fx');

    const formatSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => {
      formatId = e.target.value;
      actions.updateProject(store, { surround: { ...(project.surround || {}), format: formatId } }, 'Surround format');
    } });
    for (const f of SURROUND_FORMATS) {
      if (f.id === 'stereo') continue;
      const option = el('option', { value: f.id }, `${f.name} · ${f.channels} ch`);
      if (f.id === formatId) option.selected = true;
      formatSelect.append(option);
    }

    const trackRows = tracks.map((track) => {
      const az = Number.isFinite(track.surroundPan?.az) ? track.surroundPan.az : Math.round((track.pan || 0) * 90);
      const elv = Number.isFinite(track.surroundPan?.el) ? track.surroundPan.el : 0;
      const azInput = el('input', {
        class: 'input', type: 'number', min: '-180', max: '180', step: '5', value: String(az), style: { width: '58px' },
        onchange: (e) => actions.updateTrack(store, track.id, {
          surroundPan: { az: Math.max(-180, Math.min(180, Number(e.target.value) || 0)), el: elv },
        }, 'Surround pan'),
      });
      const elInput = el('input', {
        class: 'input', type: 'number', min: '0', max: '90', step: '5', value: String(elv), style: { width: '52px' },
        onchange: (e) => actions.updateTrack(store, track.id, {
          surroundPan: { az, el: Math.max(0, Math.min(90, Number(e.target.value) || 0)) },
        }, 'Surround elevation'),
      });
      return el('div', { class: 'insp-row', style: { gap: '5px' } },
        el('span', { class: 'readout', style: { flex: '1' } }, track.mute ? `${track.name} (muted)` : track.name),
        el('span', { class: 'mini-label' }, 'Az'), azInput,
        el('span', { class: 'mini-label' }, 'El'), elInput,
      );
    });

    const exportAll = async () => {
      if (busy) return;
      busy = true;
      try {
        toast(`Rendering ${format.name}…`);
        await new Promise((r) => setTimeout(r, 20));
        const mix = await renderSurround(store.project, formatId);
        const bytes = encodeAdmBwf(mix.channels, mix.sampleRate, {
          formatId, title: store.project.name, programme: 'Tune Studio Pro',
        });
        const name = `${(store.project.name || 'session').replace(/[^\w-]+/g, '_')}_${format.id.replace(/\./g, '_')}_ADM.wav`;
        downloadBytes(bytes, name, 'audio/wav');
        toast(`${name} · ${format.channels} channels · ${(bytes.length / 1048576).toFixed(1)} MB`);
      } catch (error) {
        toast(`Surround export failed: ${error.message}`);
      }
      busy = false;
    };

    const exportXml = () => {
      const xml = admXml({
        formatId, title: store.project.name, programme: 'Tune Studio Pro',
        durationSeconds: 0,
      });
      downloadBytes(new TextEncoder().encode(xml), `${(store.project.name || 'session').replace(/[^\w-]+/g, '_')}_ADM.xml`, 'application/xml');
      toast('ADM XML exported');
    };

    body.append(
      el('div', { class: 'hint-text', style: { marginBottom: '8px' } },
        'Renders every track to its 3D position into a multichannel Broadcast Wave with an ADM XML chunk (bext + axml + WAVE_FORMAT_EXTENSIBLE 24-bit PCM). '
        + 'Tracks with elevation above 0 feed the overhead speakers.'),
      el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '6px', marginBottom: '8px' } },
        el('span', { class: 'mini-label' }, 'Layout'), formatSelect,
        el('span', { class: 'readout dim' }, `${format.channels} channels · mask 0x${format.mask.toString(16).toUpperCase()}`),
      ),
      el('div', { class: 'mini-label', style: { marginBottom: '4px' } }, `Speakers (${format.speakers.map((s) => s.id).join(' · ')})`),
      ...(trackRows.length ? trackRows : [el('div', { class: 'hint-text' }, 'No audio tracks in the session yet.')]),
      el('div', { class: 'insp-row', style: { marginTop: '10px', flexWrap: 'wrap', gap: '6px' } },
        el('button', { class: 'btn sm active', onclick: exportAll }, `Render & export ${format.name} (ADM-BWF)`),
        el('button', { class: 'btn sm', onclick: exportXml }, 'Export ADM XML'),
      ),
    );
  };

  const dlg = openDialog({
    title: 'Surround / Atmos',
    body,
    footer: [el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Close')],
    width: 'min(540px, 100%)',
  });
  render();
  const off = store.on('project', () => { if (dlg.root.isConnected) render(); });
  const originalClose = dlg.close;
  dlg.close = () => { if (typeof off === 'function') off(); originalClose(); };
  return dlg;
}
