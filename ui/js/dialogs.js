// Studio dialogs: audio settings (device / buffer / latency / recording options)
// and the session dialog (snapshots, cue mixes, journal, delivery bundle).

import { el, toast, openDialog, promptDialog, fmtDb, makeKnob } from './controls.js';
import * as actions from './actions.js';
import { buildCueMix, buildStems } from './audio/export.js';
import { buildDeliveryBundle } from './delivery.js';
import { downloadBytes, createZip } from './audio/wav.js';
import { TEMPLATES, applyTemplate } from './templates.js';
import { addAdrCue, updateAdrCue, removeAdrCue, seekToCue } from './post.js';
import { exportExchange, importExchange } from './exchange.js';
import { exportAaf, importAaf } from './aaf.js';
import { barTicks } from './store.js';
import { INSERT_PARAM_DEFS } from './audio/insertparams.js';
import { getPresets, savePreset, deletePreset } from './audio/pluginpresets.js';

const SNAPSHOT_KEY = 'tune.snapshots.v1';

function readSnapshots(projectName) {
  try {
    const all = JSON.parse(localStorage.getItem(SNAPSHOT_KEY) || '{}');
    return all[projectName] || [];
  } catch (error) {
    return [];
  }
}

function writeSnapshots(projectName, list) {
  try {
    const all = JSON.parse(localStorage.getItem(SNAPSHOT_KEY) || '{}');
    all[projectName] = list;
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(all));
  } catch (error) {
    toast('Snapshots could not be stored');
  }
}

function formRow(label, control) {
  return el('div', { class: 'form-row' }, el('span', { class: 'mini-label' }, label), control);
}

// ── audio settings ────────────────────────────────────────────────────────
export function openAudioSettingsDialog({ store, engine, hostBridge }) {
  const body = el('div');
  let info = null;

  const refresh = () => {
    body.replaceChildren();
    const record = store.record;

    if (hostBridge) {
      body.append(el('div', { class: 'hint-text' }, 'Native audio device (CoreAudio on macOS, WASAPI / ASIO on Windows).'));
      if (info == null) {
        body.append(el('div', { class: 'empty-note' }, 'Reading audio devices…'));
      } else {
        const outSel = el('select', { class: 'input' });
        for (const device of info.outputDevices || []) {
          const option = el('option', { value: device.name }, `${device.name}${device.type ? ` · ${device.type}` : ''}`);
          if (device.name === info.currentOutput) option.selected = true;
          outSel.append(option);
        }
        const inSel = el('select', { class: 'input' });
        inSel.append(el('option', { value: '' }, 'No input'));
        for (const device of info.inputDevices || []) {
          const option = el('option', { value: device.name }, `${device.name}${device.type ? ` · ${device.type}` : ''}`);
          if (device.name === info.currentInput) option.selected = true;
          inSel.append(option);
        }
        const rateSel = el('select', { class: 'input' });
        for (const rate of info.availableSampleRates || [info.sampleRate]) {
          const option = el('option', { value: rate }, `${rate} Hz`);
          if (Number(rate) === Number(info.sampleRate)) option.selected = true;
          rateSel.append(option);
        }
        const bufferSel = el('select', { class: 'input' });
        for (const size of info.availableBufferSizes || [info.bufferSize]) {
          const option = el('option', { value: size }, `${size} frames`);
          if (Number(size) === Number(info.bufferSize)) option.selected = true;
          bufferSel.append(option);
        }
        const latency = Number(info.latencyMs || 0);
        body.append(
          formRow('Output', outSel),
          formRow('Input', inSel),
          formRow('Sample rate', rateSel),
          formRow('Buffer', bufferSel),
          el('div', { class: 'readout', style: { margin: '8px 0' } },
            `${info.sampleRate} Hz · ${info.bufferSize} frames · ${latency.toFixed(1)} ms reported latency`),
          el('div', { class: 'insp-row' },
            el('button', {
              class: 'btn active',
              onclick: () => {
                hostBridge.setAudioDevice({
                  outputDevice: outSel.value,
                  inputDevice: inSel.value || undefined,
                  sampleRate: Number(rateSel.value),
                  bufferSize: Number(bufferSel.value),
                });
                toast('Applying audio device…');
              },
            }, 'Apply'),
            el('button', { class: 'btn', onclick: () => hostBridge.audioInfo() }, 'Refresh'),
          ),
        );
      }
    } else {
      const ctx = engine.ctx;
      body.append(el('div', { class: 'hint-text' },
        'In the browser preview the browser chooses the audio device. The desktop app adds device selection, buffer size and driver choice.'));
      const rows = [
        ['Sample rate', ctx ? `${ctx.sampleRate} Hz` : 'engine idle — starts on first play'],
        ['Base latency', ctx && ctx.baseLatency ? `${(ctx.baseLatency * 1000).toFixed(1)} ms` : '—'],
        ['Output latency', ctx && ctx.outputLatency ? `${(ctx.outputLatency * 1000).toFixed(1)} ms` : '—'],
        ['Engine', 'AudioWorklet · JS mixer'],
      ];
      for (const [key, value] of rows) {
        body.append(el('div', { class: 'form-row' }, el('span', { class: 'mini-label' }, key), el('span', { class: 'readout' }, value)));
      }
      if (navigator.mediaDevices?.enumerateDevices) {
        navigator.mediaDevices.enumerateDevices().then((devices) => {
          const inputs = devices.filter((d) => d.kind === 'audioinput');
          if (!body.isConnected) return;
          body.append(el('div', { class: 'hint-text', style: { marginTop: '6px' } },
            `Audio inputs visible: ${inputs.length}${inputs[0]?.label ? ` (${inputs[0].label})` : ''}`));
        }).catch(() => {});
      }
    }

    const channelSel = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { record.inputChannels = Number(e.target.value); } });
    for (const [value, label] of [[1, 'Mono'], [2, 'Stereo']]) {
      const option = el('option', { value }, label);
      if ((record.inputChannels || 1) === value) option.selected = true;
      channelSel.append(option);
    }
    const toggle = (label, key) => el('button', {
      class: `btn sm${record[key] ? ' active' : ''}`,
      onclick: (e) => { record[key] = !record[key]; e.currentTarget.classList.toggle('active', record[key]); },
    }, label);

    body.append(
      el('div', { class: 'insp-title', style: { marginTop: '14px' } }, 'Recording'),
      formRow('Input channels', channelSel),
      el('div', { class: 'insp-row', style: { marginTop: '6px', flexWrap: 'wrap' } },
        toggle('Count-in', 'countIn'), toggle('Monitor input', 'monitor'), toggle('Punch (loop range)', 'punch')),
    );
  };

  const unsubscribe = store.on('audioInfo', (message) => {
    if (!dlg.root.isConnected) { unsubscribe(); return; }
    info = message;
    refresh();
  });

  if (hostBridge) hostBridge.audioInfo();

  const dlg = openDialog({
    title: 'Audio settings',
    body,
    footer: [
      el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Done'),
    ],
    width: 'min(520px, 100%)',
  });
  refresh();
  return dlg;
}

// ── session dialog ────────────────────────────────────────────────────────
export function openSessionDialog({ store, hostBridge, app, engine }) {
  const body = el('div');

  const refresh = () => {
    body.replaceChildren();
    const project = store.project;
    const snapshots = readSnapshots(project.name);

    // templates
    body.append(el('div', { class: 'insp-title' }, 'Session templates'));
    body.append(el('div', { class: 'hint-text', style: { marginBottom: '6px' } },
      'Start a new session from a ready layout: the current session is replaced (save a snapshot first if you want it back).'));
    const templateGrid = el('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '6px', marginBottom: '6px' } });
    for (const template of TEMPLATES) {
      templateGrid.append(el('button', {
        class: 'btn sm', style: { height: 'auto', padding: '7px 8px', textAlign: 'left', display: 'block' },
        title: template.description,
        onclick: () => promptDialog('New session from template', 'Session name', template.name, (name) => {
          applyTemplate(store, template.id, name.trim() || template.name);
          toast(`New session: ${template.name}`);
          refresh();
        }),
      }, el('div', { style: { fontWeight: 600 } }, template.name), el('div', { class: 'hint-text', style: { marginTop: '2px', whiteSpace: 'normal' } }, template.description)));
    }
    body.append(templateGrid);

    // snapshots
    body.append(el('div', { class: 'insp-title', style: { marginTop: '14px' } }, 'Snapshots'));
    body.append(el('div', { class: 'hint-text', style: { marginBottom: '6px' } },
      'Save the whole session at any point (a re-take, a mix version, a before/after) and come back to it later.'));
    body.append(el('div', { class: 'insp-row', style: { marginBottom: '6px' } },
      el('button', {
        class: 'btn sm active',
        onclick: () => promptDialog('Save snapshot', 'Snapshot name', `Snapshot ${snapshots.length + 1}`, (name) => {
          const list = readSnapshots(store.project.name);
          list.unshift({ id: `snap-${Date.now().toString(36)}`, name: name.trim() || 'Snapshot', at: Date.now(), project: structuredClone(store.project) });
          writeSnapshots(store.project.name, list);
          refresh();
        }),
      }, 'Save snapshot'),
    ));
    if (snapshots.length) {
      const list = el('div', { class: 'undo-tree' });
      for (const snap of snapshots) {
        const row = el('div', { class: 'undo-node', style: { paddingLeft: '8px' } },
          el('span', {}, snap.name),
          el('span', { class: 'branch-tag', style: { flex: '1', textAlign: 'right' } }, new Date(snap.at).toLocaleString()),
          el('button', {
            class: 'btn sm', style: { height: '20px' },
            onclick: () => {
              store.replaceProject(structuredClone(snap.project), `Snapshot · ${snap.name}`);
              toast(`Restored: ${snap.name}`);
              refresh();
            },
          }, 'Restore'),
          el('button', {
            class: 'btn sm warn', style: { height: '20px' },
            onclick: () => {
              writeSnapshots(store.project.name, readSnapshots(store.project.name).filter((s) => s.id !== snap.id));
              refresh();
            },
          }, '✕'),
        );
        list.append(row);
      }
      body.append(list);
    } else {
      body.append(el('div', { class: 'empty-note' }, 'No snapshots yet.'));
    }

    // cue mixes
    body.append(el('div', { class: 'insp-title', style: { marginTop: '14px' } }, 'Cue mixes'));
    body.append(el('div', { class: 'hint-text', style: { marginBottom: '6px' } },
      'A cue mix feeds one pair of headphones: only the tracks that have a level are included.'));
    body.append(el('div', { class: 'insp-row', style: { marginBottom: '6px' } },
      el('button', {
        class: 'btn sm',
        onclick: () => promptDialog('New cue mix', 'Cue mix name', 'Musician cue', (name) => {
          actions.addCueMix(store, name.trim() || 'Cue mix');
          refresh();
        }),
      }, '＋ Add cue mix'),
    ));
    for (const cue of project.cues || []) {
      const cueBlock = el('div', { style: { border: '1px solid var(--line)', borderRadius: '6px', padding: '8px', marginBottom: '8px' } });
      cueBlock.append(el('div', { class: 'insp-row between', style: { marginBottom: '6px' } },
        el('span', { style: { fontWeight: 600 } }, cue.name),
        el('div', { class: 'insp-row' },
          el('button', {
            class: 'btn sm active',
            onclick: async () => {
              toast('Rendering cue mix…');
              await new Promise((r) => setTimeout(r, 20));
              const result = await buildCueMix(store.project, cue, {});
              downloadBytes(result.bytes, result.name, 'audio/wav');
              toast(`${result.name} exported`);
            },
          }, 'Render WAV'),
          el('button', { class: 'btn sm warn', onclick: () => { actions.removeCueMix(store, cue.id); refresh(); } }, '✕'),
        ),
      ));
      for (const track of project.tracks) {
        const level = cue.levels?.[track.id];
        const slider = el('input', {
          type: 'range', min: '-60', max: '6', step: '0.5', value: String(level ?? -6), style: { flex: '1' },
          oninput: (e) => { e.target.title = `${fmtDb(Number(e.target.value))} dB`; },
          onchange: (e) => actions.setCueLevel(store, cue.id, track.id, Number(e.target.value)),
        });
        cueBlock.append(el('div', { class: 'insp-row', style: { gap: '6px' } },
          el('span', { style: { width: '36px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '11px', color: track.mute ? 'var(--text-faint)' : undefined } }, track.name),
          slider,
          el('span', { class: 'readout dim', style: { width: '56px', textAlign: 'right' } }, level === undefined ? 'off' : `${fmtDb(level)} dB`),
          el('button', {
            class: 'btn sm ghost', title: 'Include / exclude in this cue',
            onclick: () => {
              if (cue.levels?.[track.id] === undefined) actions.setCueLevel(store, cue.id, track.id, track.volumeDb);
              else {
                store.do('Cue level', (draft) => {
                  const c = (draft.cues || []).find((x) => x.id === cue.id);
                  if (c) delete c.levels[track.id];
                });
              }
              refresh();
            },
          }, level === undefined ? '＋' : '−'),
        ));
      }
      body.append(cueBlock);
    }

    // post-production: picture + ADR
    body.append(el('div', { class: 'insp-title', style: { marginTop: '14px' } }, 'Post-production · picture & ADR'));
    body.append(el('div', { class: 'hint-text', style: { marginBottom: '6px' } },
      'Load a picture and it follows the transport; ADR cues jump to a line, arm a track and record the take.'));
    const fpsSelect = el('select', {
      class: 'input', style: { width: '88px' }, title: 'Frame rate for SMPTE timecode',
      onchange: (e) => store.do('Frame rate', (draft) => { draft.video = { ...(draft.video || {}), fps: Number(e.target.value) }; }),
    });
    for (const fps of [23.976, 24, 25, 29.97, 30]) {
      fpsSelect.append(el('option', { value: String(fps), selected: String(project.video?.fps || 25) === String(fps) }, `${fps} fps`));
    }
    body.append(el('div', { class: 'insp-row', style: { flexWrap: 'wrap', marginBottom: '6px' } },
      el('span', { class: 'mini-label' }, 'Picture'),
      el('span', { class: 'readout dim', style: { flex: '1' } }, project.video?.name ? project.video.name : 'none loaded'),
      el('button', { class: 'btn sm', title: 'Open the picture panel', onclick: () => app?.openVideo() }, 'Video panel'),
      fpsSelect,
    ));
    body.append(el('div', { class: 'insp-row', style: { flexWrap: 'wrap', marginBottom: '6px' } },
      el('button', {
        class: 'btn sm',
        onclick: () => {
          const position = store.positionTicks();
          addAdrCue(store, { startTicks: position, endTicks: position + barTicks(store.project) });
          refresh();
        },
      }, '＋ Add ADR cue at playhead'),
    ));
    if ((project.adr || []).length) {
      const adrList = el('div', {});
      for (const cue of project.adr) {
        adrList.append(el('div', { style: { border: '1px solid var(--line)', borderRadius: '6px', padding: '6px', marginBottom: '6px' } },
          el('div', { class: 'insp-row', style: { gap: '6px', flexWrap: 'wrap' } },
            el('span', { class: 'mini-label', style: cue.done ? { textDecoration: 'line-through' } : {} }, cue.name),
            el('span', { class: 'readout dim', style: { flex: '1' } }, `bar ${Math.floor(cue.startTicks / barTicks(project)) + 1}`),
            el('button', {
              class: 'btn sm active', title: 'Jump the playhead to this cue and arm an audio track',
              onclick: () => {
                seekToCue(store, engine, cue);
                const selected = store.findTrack(store.selection.trackId);
                const target = (selected && selected.kind === 'audio') ? selected : store.project.tracks.find((t) => t.kind === 'audio');
                if (target && !target.armed) actions.updateTrack(store, target.id, { armed: true }, 'Arm for ADR');
                toast(`Cued: ${cue.name}${target ? ` → ${target.name}` : ''}`);
              },
            }, 'Cue'),
            el('button', { class: 'btn sm', onclick: () => { updateAdrCue(store, cue.id, { done: !cue.done }); refresh(); } }, cue.done ? 'Redo' : 'Done'),
            el('button', { class: 'btn sm warn', onclick: () => { removeAdrCue(store, cue.id); refresh(); } }, '✕'),
          ),
          el('input', {
            class: 'input', type: 'text', value: cue.text || '', placeholder: 'Line to record…',
            style: { marginTop: '6px', width: '100%' },
            onchange: (e) => updateAdrCue(store, cue.id, { text: e.target.value }),
          }),
        ));
      }
      body.append(adrList);
    } else {
      body.append(el('div', { class: 'empty-note' }, 'No ADR cues yet.'));
    }

    // journal
    body.append(el('div', { class: 'insp-title', style: { marginTop: '14px' } }, 'Session journal'));
    const noteInput = el('textarea', {
      class: 'input', rows: '2', placeholder: 'Session note — who played what, what changed, what to fix…',
      style: { height: '52px', padding: '6px 8px', resize: 'vertical' },
    });
    body.append(el('div', { class: 'insp-row', style: { alignItems: 'stretch' } },
      noteInput,
      el('button', {
        class: 'btn sm active',
        onclick: () => {
          const text = noteInput.value.trim();
          if (!text) return;
          actions.addJournalEntry(store, text);
          refresh();
        },
      }, 'Add'),
    ));
    if ((project.journal || []).length) {
      const log = el('div', { class: 'undo-tree', style: { marginTop: '6px' } });
      for (const entry of project.journal) {
        log.append(el('div', { class: 'undo-node', style: { cursor: 'default', alignItems: 'flex-start' } },
          el('span', { class: 'branch-tag', style: { flex: 'none' } }, new Date(entry.at).toLocaleString()),
          el('span', { style: { flex: '1' } }, entry.text)));
      }
      body.append(log);
    } else {
      body.append(el('div', { class: 'empty-note' }, 'No session notes yet.'));
    }

    // delivery
    body.append(el('div', { class: 'insp-title', style: { marginTop: '14px' } }, 'Delivery'));
    body.append(el('div', { class: 'hint-text', style: { marginBottom: '6px' } },
      'One ZIP with the 24-bit master, stems, loudness report, a self-contained review page for the client and the project bundle.'));
    body.append(el('div', { class: 'insp-row', style: { flexWrap: 'wrap' } },
      el('button', {
        class: 'btn sm active',
        onclick: async () => {
          toast('Building delivery bundle…');
          await new Promise((r) => setTimeout(r, 20));
          const bundle = await buildDeliveryBundle(store, {});
          downloadBytes(bundle.bytes, bundle.filename, 'application/zip');
          toast(`${bundle.filename} ready`);
        },
      }, 'Delivery bundle (ZIP)'),
      el('button', {
        class: 'btn sm',
        onclick: async () => {
          toast('Rendering stems…');
          await new Promise((r) => setTimeout(r, 20));
          const stems = await buildStems(store.project, {});
          const zip = createZip(stems.map((s) => ({ name: `${s.name}.wav`, data: s.bytes })));
          downloadBytes(zip, `${(store.project.name || 'project').replace(/[^\w-]+/g, '_')}_stems.zip`, 'application/zip');
          toast(`${stems.length} stems exported`);
        },
      }, 'Stems only (ZIP)'),
    ));

    // exchange
    body.append(el('div', { class: 'insp-title', style: { marginTop: '14px' } }, 'Exchange · AAF / OMF-style bundle'));
    body.append(el('div', { class: 'hint-text', style: { marginBottom: '6px' } },
      'Pro Tools / Nuendo exchange: nested ZIP with exchange.json (EDL: tracks, clip positions, pan, volume, tempo) and one consolidated 24-bit WAV per track in Audio Files/.'));
    const exchangeInput = el('input', {
      type: 'file', accept: '.zip,application/zip', style: { display: 'none' },
      onchange: async () => {
        const file = exchangeInput.files[0];
        exchangeInput.value = '';
        if (!file) return;
        try {
          const report = await importExchange(store, new Uint8Array(await file.arrayBuffer()));
          toast(`Imported ${report.tracks} tracks, ${report.clips} clips${report.skipped.length ? ` · skipped ${report.skipped.length}` : ''}`);
          refresh();
        } catch (error) {
          toast(`Import failed: ${error.message}`);
        }
      },
    });
    body.append(el('div', { class: 'insp-row', style: { flexWrap: 'wrap' } },
      el('button', {
        class: 'btn sm active',
        onclick: async () => {
          toast('Building exchange bundle…');
          await new Promise((r) => setTimeout(r, 20));
          const result = await exportExchange(store);
          toast(`${result.filename} · ${result.tracks} tracks`);
        },
      }, 'Export exchange (ZIP)'),
      el('button', { class: 'btn sm', onclick: () => exchangeInput.click() }, 'Import exchange (ZIP)'),
      exchangeInput,
    ));

    // AAF / OMF container export & import
    const aafInput = el('input', {
      type: 'file', accept: '.aaf,.omf,application/octet-stream', style: { display: 'none' },
      onchange: async () => {
        const file = aafInput.files[0];
        aafInput.value = '';
        if (!file) return;
        try {
          const report = await importAaf(store, new Uint8Array(await file.arrayBuffer()));
          toast(`${report.format}: +${report.addedTracks} tracks, +${report.addedClips} clips${report.skipped.length ? ` · skipped ${report.skipped.length}` : ''}`);
          if (report.warnings.length) toast(report.warnings[0]);
          refresh();
        } catch (error) {
          toast(`AAF/OMF import failed: ${error.message}`);
        }
      },
    });
    body.append(el('div', { class: 'insp-row', style: { flexWrap: 'wrap', marginTop: '6px' } },
      el('button', {
        class: 'btn sm',
        onclick: async () => {
          toast('Writing AAF…');
          await new Promise((r) => setTimeout(r, 20));
          toast('AAF written');
          await exportAaf(store, { container: 'aaf' });
        },
      }, 'Export AAF'),
      el('button', {
        class: 'btn sm',
        onclick: async () => {
          toast('Writing OMF…');
          await new Promise((r) => setTimeout(r, 20));
          await exportAaf(store, { container: 'omf' });
        },
      }, 'Export OMF'),
      el('button', { class: 'btn sm', onclick: () => aafInput.click() }, 'Import AAF / OMF (.aaf/.omf)'),
      aafInput,
    ));
  };

  const dlg = openDialog({
    title: 'Session',
    body,
    footer: [el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Close')],
    width: 'min(560px, 100%)',
  });
  refresh();
  store.on('project', () => { if (dlg.root.isConnected) refresh(); });
  return dlg;
}


// ── internal plugin window (Tune EQ / Tune Comp) ──────────────────────────
// The plugin window (live graph, knob panel, presets) lives in ./ui/pluginwindow.js.
export { openInsertDialog } from './ui/pluginwindow.js';
/*
export function openInsertDialog({ store, engine, trackId, insertId }) {
  const body = el('div');
  const lookup = () => {
    const track = store.project.tracks.find((t) => t.id === trackId);
    const insert = track?.inserts.find((i) => i.id === insertId);
    return { track, insert };
  };
  const render = () => {
    body.replaceChildren();
    const { track, insert } = lookup();
    if (!track || !insert) {
      body.append(el('div', { class: 'hint-text' }, 'This insert was removed.'));
      return;
    }
    const defs = INSERT_PARAM_DEFS[insert.type] || [];
    if (!defs.length) {
      body.append(el('div', { class: 'hint-text' }, 'Open this plugin in its own window (VST3 / AU plugin editor).'));
      return;
    }

    // preset bar: factory + user presets, save / delete
    const presets = getPresets(insert.type);
    const presetSelect = el('select', { class: 'input', style: { flex: '1', minWidth: '0' } });
    presetSelect.append(el('option', { value: '' }, 'Presets…'));
    for (const preset of presets) {
      const option = el('option', { value: preset.name }, preset.user ? `${preset.name} · user` : preset.name);
      presetSelect.append(option);
    }
    presetSelect.onchange = () => {
      const preset = presets.find((p) => p.name === presetSelect.value);
      if (!preset) return;
      actions.setInsertParams(store, track.id, insert.id, preset.params, `Preset ${preset.name}`);
      render();
    };
    const presetRow = el('div', { class: 'insp-row', style: { marginBottom: '10px', gap: '6px' } },
      el('span', { class: 'mini-label' }, 'Preset'), presetSelect,
      el('button', {
        class: 'btn sm',
        onclick: () => {
          promptDialog('Save preset', 'Preset name', `${insert.name} custom`, (name) => {
            savePreset(insert.type, name, insert.params || {});
            toast(`Preset "${name}" saved`);
            render();
          });
        },
      }, 'Save'),
      el('button', {
        class: 'btn sm',
        onclick: () => {
          const preset = presets.find((p) => p.name === presetSelect.value);
          if (!preset || !preset.user) { toast('Pick one of your own presets first'); return; }
          deletePreset(insert.type, preset.name);
          toast(`Preset "${preset.name}" removed`);
          render();
        },
      }, 'Delete'),
    );

    body.append(
      el('div', { class: 'hint-text', style: { marginBottom: '8px' } },
        `${track.name} · ${insert.name}${insert.bypassed ? ' · bypassed' : ''}`),
      presetRow,
      el('div', { class: 'insert-dialog-grid' },
        ...defs.map(([param, label, min, max, def, fmt]) => {
          const laneKey = `ins:${insert.id}:${param}`;
          const automated = !!track.automation?.[laneKey] && track.automation[laneKey].mode !== 'off';
          const knob = makeKnob({
            value: insert.params?.[param] ?? def, min, max, defaultValue: def, bipolar: min < 0, format: fmt,
            onInput: () => engine.liveTrack(track.id, { inserts: track.inserts }),
            onCommit: (v) => actions.setInsertParam(store, track.id, insert.id, param, v, `Insert ${insert.name}`),
          });
          const autoBtn = el('button', {
            class: `btn sm ghost${automated ? ' active' : ''}`,
            title: automated ? 'Automation armed — edit in the Automation tab' : 'Arm automation for this parameter',
            onclick: () => {
              actions.armInsertAutomation(store, track.id, insert.id, param);
              toast(`${insert.name} · ${label} added to Automation`);
              render();
            },
          }, 'A');
          return el('div', { class: 'insert-knob' },
            knob.root,
            el('div', { class: 'mini-label', style: { display: 'flex', alignItems: 'center', gap: '4px', justifyContent: 'center' } },
              label, autoBtn));
        })),
    );
  };
  const dlg = openDialog({
    title: 'Insert',
    body,
    footer: [
      el('button', {
        class: 'btn sm',
        onclick: () => { actions.toggleInsertBypass(store, trackId, insertId); render(); },
      }, 'Bypass'),
      el('button', {
        class: 'btn sm warn',
        onclick: () => { actions.removeInsert(store, trackId, insertId); dlg.close(); },
      }, 'Remove'),
      el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Close'),
    ],
    width: 'min(430px, 100%)',
  });
  const { insert } = lookup();
  const titleEl = dlg.dialog.querySelector('.dialog-title');
  if (titleEl && insert) titleEl.textContent = insert.name;
  render();
  return dlg;
}
*/
