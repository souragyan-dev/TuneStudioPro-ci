// Vocal editing & repair dialog: pitch/formant shifting, spectral noise
// reduction, click removal, silence removal, take alignment and ARA-style
// pitch-contour analysis for the selected audio clip.

import { el, openDialog, toast } from '../controls.js';
import * as actions from '../actions.js';
import { mediaRegistry } from '../media.js';
import {
  pitchShiftChannels, reduceNoiseChannels, removeClicksChannels, removeSilenceChannels,
  findAudioRegions, analyzeAra, alignTake, shiftChannels,
} from '../audio/vocal.js';

export function openVocalToolsDialog({ store }) {
  const body = el('div');
  let semitones = 0;
  let formant = 0;
  let reductionDb = 12;
  let clipRef = null;

  const render = () => {
    body.replaceChildren();
    const clipId = store.selection.clipIds[0] || clipRef;
    const found = clipId ? store.findClip(clipId) : null;
    if (!found) {
      body.append(el('div', { class: 'hint-text' },
        'Select an audio clip on the timeline to edit its vocal: pitch, formants, noise and clicks.'));
      return;
    }
    clipRef = found.clip.id;
    const entry = mediaRegistry.get(found.clip.source);
    if (!entry) {
      body.append(el('div', { class: 'hint-text' }, 'The clip source is not loaded in this session.'));
      return;
    }
    const seconds = (entry.channels[0].length / entry.sampleRate).toFixed(2);
    const regions = findAudioRegions(entry.channels, entry.sampleRate);
    const ara = store.project.ara?.[found.clip.id];

    const semisInput = el('input', {
      class: 'input', type: 'number', min: '-12', max: '12', step: '0.5', value: String(semitones), style: { width: '64px' },
      onchange: (e) => { semitones = Math.max(-12, Math.min(12, Number(e.target.value) || 0)); render(); },
    });
    const formantSlider = el('input', {
      type: 'range', min: '0', max: '1', step: '0.05', value: String(formant), style: { width: '90px' },
      oninput: (e) => { formant = Number(e.target.value); formantLabel.textContent = `${Math.round(formant * 100)}%`; },
    });
    const formantLabel = el('span', { class: 'readout dim' }, `${Math.round(formant * 100)}%`);
    const noiseSlider = el('input', {
      type: 'range', min: '6', max: '30', step: '1', value: String(reductionDb), style: { width: '90px' },
      oninput: (e) => { reductionDb = Number(e.target.value); noiseLabel.textContent = `${reductionDb} dB`; },
    });
    const noiseLabel = el('span', { class: 'readout dim' }, `${reductionDb} dB`);

    const run = (label, transform) => {
      toast(`${label}…`);
      const result = actions.applyClipAudioProcess(store, found.clip.id, label, transform);
      toast(result ? `${label} applied (new take created)` : 'Process failed');
      render();
    };

    body.append(
      el('div', { class: 'hint-text', style: { marginBottom: '8px' } },
        `${found.clip.name} · ${entry.name} · ${seconds}s · ${entry.sampleRate} Hz · ${entry.channels.length} ch · ${regions.length} audible region${regions.length === 1 ? '' : 's'}`),

      el('div', { class: 'mini-label', style: { marginTop: '6px' } }, 'Pitch & formant (offline phase vocoder)'),
      el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '6px' } },
        el('span', { class: 'mini-label' }, 'Semitones'), semisInput,
        el('span', { class: 'mini-label' }, 'Formant'), formantSlider, formantLabel,
        el('button', {
          class: 'btn sm active',
          disabled: semitones === 0,
          onclick: () => run(`Pitch ${semitones > 0 ? '+' : ''}${semitones} st`,
            (ch, sr) => pitchShiftChannels(ch, sr, semitones, { formant })),
        }, 'Pitch shift'),
      ),

      el('div', { class: 'mini-label', style: { marginTop: '10px' } }, 'Repair'),
      el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '6px' } },
        el('span', { class: 'mini-label' }, 'Noise reduce'), noiseSlider, noiseLabel,
        el('button', {
          class: 'btn sm',
          onclick: () => run(`Noise −${reductionDb} dB`, (ch, sr) => reduceNoiseChannels(ch, sr, { reductionDb })),
        }, 'Reduce noise'),
        el('button', { class: 'btn sm', onclick: () => run('Remove clicks', (ch) => removeClicksChannels(ch)) }, 'Remove clicks'),
        el('button', {
          class: 'btn sm',
          title: 'Cuts the silent gaps between phrases',
          onclick: () => run('Remove silence', (ch, sr) => removeSilenceChannels(ch, sr)),
        }, 'Remove silence'),
      ),

      el('div', { class: 'mini-label', style: { marginTop: '10px' } }, 'Pitch analysis (ARA-style structure)'),
      el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '6px' } },
        el('button', {
          class: 'btn sm',
          onclick: () => {
            const data = analyzeAra(entry.channels, entry.sampleRate);
            actions.setAraData(store, found.clip.id, data);
            toast(`Analyzed ${data.segments.length} voiced segments`);
            render();
          },
        }, 'Analyze pitch'),
        el('span', { class: 'readout dim' },
          ara ? `${ara.segments.length} segments · ${ara.frames} frames${ara.segments[0] ? ` · first ${ara.segments[0].hz} Hz` : ''}` : 'not analyzed yet'),
      ),

      el('div', { class: 'mini-label', style: { marginTop: '10px' } }, 'Take alignment'),
      el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '6px' } },
        el('span', { class: 'hint-text', style: { flex: '1' } },
          'Aligns this clip to the track\'s first clip (for doubled vocals) by cross-correlation.'),
        el('button', {
          class: 'btn sm',
          onclick: () => {
            const refClip = found.track.clips.find((c) => c.id !== found.clip.id && mediaRegistry.get(c.source));
            const refEntry = refClip ? mediaRegistry.get(refClip.source) : null;
            if (!refEntry) { toast('Put a reference take on the same track first'); return; }
            const align = alignTake(refEntry.channels, entry.channels, entry.sampleRate);
            if (Math.abs(align.lagSamples) < 2) { toast(`Already aligned (corr ${align.correlation.toFixed(2)})`); return; }
            run(`Align ${align.lagSamples > 0 ? '+' : ''}${align.lagSamples} samples`,
              (ch) => shiftChannels(ch, align.lagSamples));
          },
        }, 'Align to reference'),
      ),
    );
  };

  const dlg = openDialog({
    title: 'Vocal Tools',
    body,
    footer: [el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Close')],
    width: 'min(540px, 100%)',
  });
  render();
  const offProject = store.on('project', () => { if (dlg.root.isConnected) render(); });
  const offSelection = store.on('selection', () => { if (dlg.root.isConnected) render(); });
  const originalClose = dlg.close;
  dlg.close = () => {
    if (typeof offProject === 'function') offProject();
    if (typeof offSelection === 'function') offSelection();
    originalClose();
  };
  return dlg;
}
