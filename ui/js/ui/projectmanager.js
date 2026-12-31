// Project manager: track versions & groups, markers and arranger sections,
// tempo map, strip silence, freeze/render, groove quantise, missing media and
// customisable keyboard shortcuts.

import { el, openDialog, toast, promptDialog } from '../controls.js';
import * as actions from '../actions.js';
import * as tools from '../projecttools.js';
import { barTicks, TICKS_PER_QUARTER, ticksToSamples } from '../store.js';

export function openProjectManagerDialog({ store, engine }) {
  const body = el('div');
  let grooveTemplate = 'swing16';
  let grooveStrength = 0.75;
  let groupSelection = new Set();
  let shortcuts = tools.loadShortcuts();
  let groupsRefresh = null;

  const render = () => {
    body.replaceChildren();
    const project = store.project;
    const track = store.findTrack(store.selection.trackId) || project.tracks[0] || null;
    const bar = barTicks(project);

    // ── track versions ────────────────────────────────────────────────────
    const versionRows = (track?.versions || []).map((version) => el('div', { class: 'insp-row', style: { gap: '6px', flexWrap: 'wrap' } },
      el('span', { class: 'readout', style: { flex: '1' } }, `${version.name} · ${version.data?.clips?.length ?? 0} clips · ${version.data?.notes?.length ?? 0} notes`),
      el('button', { class: 'btn sm', onclick: () => { tools.recallTrackVersion(store, track.id, version.id); toast(`Recalled ${version.name}`); } }, 'Recall'),
      el('button', {
        class: 'btn sm', onclick: () => promptDialog('Rename version', 'Version name', version.name, (name) => tools.renameTrackVersion(store, track.id, version.id, name)),
      }, 'Rename'),
      el('button', { class: 'btn sm warn', onclick: () => tools.deleteTrackVersion(store, track.id, version.id) }, 'Delete'),
    ));
    const versionSection = el('div', {},
      el('div', { class: 'mini-label', style: { marginTop: '8px' } }, `Track versions${track ? ` · ${track.name}` : ''}`),
      ...(versionRows.length ? versionRows : [el('div', { class: 'hint-text' }, 'No versions saved for this track yet.')]),
      el('div', { class: 'insp-row', style: { marginTop: '4px' } },
        el('button', {
          class: 'btn sm active',
          onclick: () => {
            if (!track) return;
            promptDialog('Save track version', 'Version name', `Version ${(track.versions || []).length + 1}`, (name) => {
              const v = tools.saveTrackVersion(store, track.id, name);
              if (v) toast(`${v.name} saved`);
            });
          },
        }, 'Save version'),
      ),
    );

    // ── track groups ──────────────────────────────────────────────────────
    const groupRows = (project.trackGroups || []).map((group) => el('div', { class: 'insp-row', style: { gap: '5px', flexWrap: 'wrap' } },
      el('span', { class: 'readout', style: { flex: '1' } }, `${group.name} · ${group.trackIds.length} track(s)`),
      el('button', { class: 'btn sm', onclick: () => {
        const members = project.tracks.filter((t) => group.trackIds.includes(t.id));
        const avg = members.reduce((sum, t) => sum + t.volumeDb, 0) / Math.max(1, members.length);
        tools.applyGroupValue(store, group.id, 'volumeDb', Math.max(-60, Math.min(6, Math.round((avg - 3) * 10) / 10)));
      } }, 'Vol −3'),
      el('button', { class: 'btn sm', onclick: () => {
        const members = project.tracks.filter((t) => group.trackIds.includes(t.id));
        const avg = members.reduce((sum, t) => sum + t.volumeDb, 0) / Math.max(1, members.length);
        tools.applyGroupValue(store, group.id, 'volumeDb', Math.max(-60, Math.min(6, Math.round((avg + 3) * 10) / 10)));
      } }, 'Vol +3'),
      el('button', { class: 'btn sm', onclick: () => {
        const anyUnmuted = project.tracks.some((t) => group.trackIds.includes(t.id) && !t.mute);
        tools.applyGroupValue(store, group.id, 'mute', anyUnmuted);
      } }, 'Mute'),
      el('button', { class: 'btn sm warn', onclick: () => tools.removeTrackGroup(store, group.id) }, 'Remove'),
    ));
    const groupChecks = project.tracks.map((t) => {
      const box = el('input', {
        type: 'checkbox',
        onchange: (e) => { if (e.target.checked) groupSelection.add(t.id); else groupSelection.delete(t.id); },
      });
      box.checked = groupSelection.has(t.id);
      return el('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '10.5px', marginRight: '6px' } }, box, t.name.slice(0, 12));
    });
    groupsRefresh = () => {};
    const groupSection = el('div', {},
      el('div', { class: 'mini-label', style: { marginTop: '10px' } }, 'Track groups'),
      ...(groupRows.length ? groupRows : [el('div', { class: 'hint-text' }, 'No groups yet — tick tracks and create one.')]),
      el('div', { style: { marginTop: '4px' } }, ...groupChecks),
      el('div', { class: 'insp-row', style: { marginTop: '4px' } },
        el('button', {
          class: 'btn sm active',
          onclick: () => {
            if (!groupSelection.size) { toast('Tick at least one track'); return; }
            promptDialog('Create track group', 'Group name', `Group ${(project.trackGroups || []).length + 1}`, (name) => {
              tools.createTrackGroup(store, name, [...groupSelection]);
              toast('Group created');
            });
          },
        }, 'Create group from ticked tracks'),
      ),
    );

    // ── markers & arranger ────────────────────────────────────────────────
    const playheadTick = store.positionTicks();
    const markerRows = (project.markers || []).map((marker) => el('div', { class: 'insp-row', style: { gap: '6px' } },
      el('span', { class: 'readout', style: { flex: '1' } }, `${marker.name} · bar ${(marker.tick / bar + 1).toFixed(2)}`),
      el('button', { class: 'btn sm', onclick: () => engine.seekTicks(marker.tick) }, 'Go'),
      el('button', { class: 'btn sm warn', onclick: () => tools.removeMarker(store, marker.id) }, '×'),
    ));
    const arrangerRows = (project.arranger || []).map((section) => el('div', { class: 'insp-row', style: { gap: '6px' } },
      el('span', { class: 'readout', style: { flex: '1' } },
        `${section.name} · bar ${(section.startTicks / bar + 1).toFixed(1)}–${(section.endTicks / bar + 1).toFixed(1)}`),
      el('button', { class: 'btn sm', onclick: () => engine.seekTicks(section.startTicks) }, 'Go'),
      el('button', { class: 'btn sm warn', onclick: () => tools.removeArrangerSection(store, section.id) }, '×'),
    ));
    const markersSection = el('div', {},
      el('div', { class: 'mini-label', style: { marginTop: '10px' } }, 'Markers & arranger'),
      ...(markerRows.length ? markerRows : [el('div', { class: 'hint-text' }, 'No markers.')]),
      el('div', { class: 'insp-row', style: { marginTop: '4px', flexWrap: 'wrap' } },
        el('button', { class: 'btn sm', onclick: () => tools.addMarker(store, playheadTick, `Marker ${(project.markers || []).length + 1}`) }, 'Add marker at playhead'),
        el('button', {
          class: 'btn sm', onclick: () => tools.addArrangerSection(store, project.loop.startTicks, project.loop.endTicks, `Section ${(project.arranger || []).length + 1}`),
        }, 'Add section from loop'),
      ),
      ...(arrangerRows.length ? [el('div', { class: 'mini-label', style: { marginTop: '6px' } }, 'Arranger sections'), ...arrangerRows] : []),
    );

    // ── tempo map ─────────────────────────────────────────────────────────
    const bpmInput = el('input', { class: 'input', type: 'number', min: '20', max: '300', step: '0.1', value: String(project.tempo.bpm), style: { width: '62px' } });
    const numInput = el('input', { class: 'input', type: 'number', min: '1', max: '16', value: String(project.tempo.timeNumerator), style: { width: '46px' } });
    const denSelect = el('select', { class: 'input', style: { width: 'auto' } });
    for (const d of [1, 2, 4, 8, 16]) { const o = el('option', { value: String(d) }, `/${d}`); if (d === project.tempo.timeDenominator) o.selected = true; denSelect.append(o); }
    const tempoRows = (project.tempoMap || []).map((change) => el('div', { class: 'insp-row', style: { gap: '6px' } },
      el('span', { class: 'readout', style: { flex: '1' } },
        `bar ${(change.tick / bar + 1).toFixed(2)} · ${change.bpm} BPM · ${change.numerator}/${change.denominator}`),
      el('button', { class: 'btn sm warn', onclick: () => tools.removeTempoChange(store, change.tick) }, '×'),
    ));
    const tempoSection = el('div', {},
      el('div', { class: 'mini-label', style: { marginTop: '10px' } }, 'Tempo map & time signature'),
      ...(tempoRows.length ? tempoRows : [el('div', { class: 'hint-text' }, 'Only the base tempo is set.')]),
      el('div', { class: 'insp-row', style: { marginTop: '4px', flexWrap: 'wrap', gap: '5px' } },
        el('span', { class: 'mini-label' }, 'At playhead'), bpmInput, numInput, denSelect,
        el('button', {
          class: 'btn sm',
          onclick: () => {
            const change = tools.addTempoChange(store, { tick: playheadTick, bpm: bpmInput.value, numerator: numInput.value, denominator: denSelect.value });
            toast(`${change.bpm} BPM ${change.numerator}/${change.denominator} at bar ${(change.tick / bar + 1).toFixed(2)}`);
          },
        }, 'Add change'),
        el('span', { class: 'hint-text' }, `current tempo at playhead: ${tools.tempoAtTick(project, playheadTick)} BPM`),
      ),
    );

    // ── tools: strip silence, freeze, groove ──────────────────────────────
    const grooveSelect = el('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { grooveTemplate = e.target.value; } });
    for (const tpl of tools.GROOVE_TEMPLATES) {
      const o = el('option', { value: tpl.id }, tpl.name); if (tpl.id === grooveTemplate) o.selected = true; grooveSelect.append(o);
    }
    const grooveSlider = el('input', {
      type: 'range', min: '0', max: '1', step: '0.05', value: String(grooveStrength), style: { width: '80px' },
      oninput: (e) => { grooveStrength = Number(e.target.value); },
    });
    const toolsSection = el('div', {},
      el('div', { class: 'mini-label', style: { marginTop: '10px' } }, `Track tools${track ? ` · ${track.name}` : ''}`),
      el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '5px' } },
        el('button', {
          class: 'btn sm',
          onclick: () => {
            if (!track) return;
            const count = tools.stripSilenceTrack(store, track.id);
            toast(count ? `Strip silence: ${count} clips created` : 'No silent gaps found');
          },
        }, 'Strip silence'),
        el('button', {
          class: 'btn sm',
          onclick: async () => {
            if (!track) return;
            toast('Freezing track…');
            const result = await tools.freezeTrack(store, track.id);
            toast(result ? `Frozen (${result.seconds.toFixed(1)}s)` : 'Nothing to freeze');
          },
        }, track?.frozen ? 'Frozen ✓ (click to re-freeze)' : 'Freeze / render'),
        el('button', { class: 'btn sm', onclick: () => { if (track?.frozen) { tools.unfreezeTrack(store, track.id); toast('Unfrozen'); } } }, 'Unfreeze'),
      ),
      el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '5px', marginTop: '4px' } },
        el('span', { class: 'mini-label' }, 'Groove'), grooveSelect, grooveSlider,
        el('button', {
          class: 'btn sm',
          onclick: () => {
            if (!track || !(track.notes || []).length) { toast('Select an instrument track with notes'); return; }
            const notes = tools.grooveQuantizeNotes(track.notes, grooveTemplate, grooveStrength, TICKS_PER_QUARTER / 4);
            actions.replaceNotes(store, track.id, notes, 'Groove quantize');
            toast(`Groove quantized ${notes.length} notes`);
          },
        }, 'Apply groove'),
      ),
    );

    // ── media report ──────────────────────────────────────────────────────
    const report = tools.mediaReport(store);
    const mediaSection = el('div', {},
      el('div', { class: 'mini-label', style: { marginTop: '10px' } }, 'Project media'),
      el('div', { class: 'readout dim' },
        `${report.tracks} tracks · ${report.clipCount} clips · ${report.media.length} media entries · ${report.missingCount} missing`),
      ...report.missing.slice(0, 6).map((item) => el('div', { class: 'hint-text' }, `Missing: ${item.trackName} › ${item.clipName} (${item.source})`)),
    );

    // ── shortcuts ─────────────────────────────────────────────────────────
    const shortcutInputs = new Map();
    const shortcutGrid = el('div', { class: 'insp-grid', style: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '4px', marginTop: '4px' } });
    for (const id of Object.keys(tools.DEFAULT_SHORTCUTS)) {
      const input = el('input', {
        class: 'input', value: shortcuts[id] || '', placeholder: 'unassigned',
        onchange: (e) => { shortcuts = { ...shortcuts, [id]: e.target.value.trim() }; },
      });
      shortcutInputs.set(id, input);
      shortcutGrid.append(el('div', { style: { display: 'flex', alignItems: 'center', gap: '4px' } },
        el('span', { class: 'mini-label', style: { flex: '1' } }, id), input));
    }
    const shortcutsSection = el('div', {},
      el('div', { class: 'mini-label', style: { marginTop: '10px' } }, 'Keyboard shortcuts'),
      shortcutGrid,
      el('div', { class: 'insp-row', style: { marginTop: '4px' } },
        el('button', {
          class: 'btn sm active',
          onclick: () => { tools.saveShortcuts(shortcuts); toast('Shortcuts saved'); },
        }, 'Save shortcuts'),
        el('button', {
          class: 'btn sm',
          onclick: () => { tools.saveShortcuts(tools.DEFAULT_SHORTCUTS); shortcuts = tools.loadShortcuts(); render(); toast('Shortcuts reset'); },
        }, 'Reset defaults'),
      ),
    );

    body.append(
      el('div', { class: 'hint-text', style: { marginBottom: '6px' } },
        `Project: ${project.name} · ${project.sampleRate / 1000} kHz · ${project.tempo.bpm} BPM`),
      versionSection, groupSection, markersSection, tempoSection, toolsSection, mediaSection, shortcutsSection,
    );
  };

  const dlg = openDialog({
    title: 'Project Manager',
    body,
    footer: [el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Close')],
    width: 'min(600px, 100%)',
  });
  render();
  const off = store.on('project', () => { if (dlg.root.isConnected) render(); });
  const originalClose = dlg.close;
  dlg.close = () => { if (typeof off === 'function') off(); originalClose(); };
  return dlg;
}
