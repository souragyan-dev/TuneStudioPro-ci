// Preferences / Options — Studio One's window structure: five icon tabs
// (General, Locations, Audio Setup, External Devices, Advanced). General has
// its sub-tabs (General, Appearance, Keyboard Shortcuts, Network, Touch
// Input) and the Appearance page implements Studio One's real theme controls:
// Background hue shift / saturation / luminance / contrast, Arrangement
// luminance / contrast, Plug-Ins and Score colour modes and appearance presets.

import { el, openDialog, toast, promptDialog } from '../controls.js';
import { getPref, setPref } from '../prefs.js';
import {
  DEFAULT_APPEARANCE, SKINS, loadAppearance, saveAppearance, applyAppearance,
  appearancePresets, storeAppearancePreset,
} from '../theme.js';
import { openPopupMenu } from './popupmenu.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const TABS = [
  ['general', 'General'],
  ['locations', 'Locations'],
  ['audiosetup', 'Audio Setup'],
  ['external', 'External Devices'],
  ['advanced', 'Advanced'],
];

const GENERAL_SUBTABS = [
  ['general', 'General'],
  ['appearance', 'Appearance'],
  ['shortcuts', 'Keyboard Shortcuts'],
  ['network', 'Network'],
  ['touch', 'Touch Input'],
];

const DEFAULT_SERVICES = [
  ['audio', 'Audio Engine'],
  ['controlLink', 'Control Link'],
  ['vst', 'Plug-in Hosting (VST3 / AU)'],
  ['midi', 'MIDI Devices'],
  ['video', 'Video Playback'],
  ['cloud', 'Sharing & Cloud Services'],
];

const SCHEMES = [
  ['tune', 'Tune Studio (default)'],
  ['studio-one', 'Studio One'],
  ['logic', 'Logic Pro'],
  ['cubase', 'Cubase'],
  ['pro-tools', 'Pro Tools'],
  ['sonar', 'Sonar'],
  ['reaper', 'Reaper'],
];

function prefIcon(kind) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'pref-ico');
  svg.setAttribute('aria-hidden', 'true');
  const add = (tag, attrs) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    svg.append(node);
    return node;
  };
  const ring = (cx, cy, r, width = 1.8) => add('circle', { cx, cy, r, fill: 'none', stroke: 'currentColor', 'stroke-width': width });
  const teeth = (cx, cy, r1, r2, count, width = 2.2) => {
    for (let i = 0; i < count; i += 1) {
      const a = (i * Math.PI * 2) / count;
      add('line', {
        x1: cx + Math.cos(a) * r1, y1: cy + Math.sin(a) * r1,
        x2: cx + Math.cos(a) * r2, y2: cy + Math.sin(a) * r2,
        stroke: 'currentColor', 'stroke-width': width, 'stroke-linecap': 'round',
      });
    }
  };
  if (kind === 'general') {
    ring(12, 12, 7.6);
    ring(12, 12, 3.4);
    teeth(12, 12, 7.8, 10.8, 8);
  } else if (kind === 'locations') {
    add('rect', { x: 3, y: 5, width: 18, height: 12, rx: 2.2, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8 });
    add('line', { x1: 3, y1: 14, x2: 21, y2: 14, stroke: 'currentColor', 'stroke-width': 1.6 });
    add('circle', { cx: 7, cy: 16.8, r: 1.1, fill: 'currentColor' });
    add('line', { x1: 3, y1: 20, x2: 21, y2: 20, stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round' });
  } else if (kind === 'audiosetup') {
    ring(12, 12, 9, 1.8);
    ring(12, 12, 4.4, 1.8);
    ring(12, 12, 1.4, 1.6);
    add('path', { d: 'M4.2 8.2 A9 9 0 0 1 9.4 3.7', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round' });
  } else if (kind === 'external') {
    ring(12, 12, 8.2, 1.8);
    add('line', { x1: 12, y1: 12, x2: 16.4, y2: 7.2, stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round' });
    add('circle', { cx: 12, cy: 12, r: 1.8, fill: 'currentColor' });
    for (let i = 0; i < 5; i += 1) {
      const a = -Math.PI / 2 + (i - 2) * 0.42;
      add('line', {
        x1: 12 + Math.cos(a) * 9.8, y1: 12 + Math.sin(a) * 9.8,
        x2: 12 + Math.cos(a) * 11, y2: 12 + Math.sin(a) * 11,
        stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round',
      });
    }
  } else {
    ring(8.5, 8.5, 4.4, 1.7);
    ring(8.5, 8.5, 1.8, 1.6);
    teeth(8.5, 8.5, 4.6, 6.7, 7, 1.8);
    ring(16.8, 16.4, 3.8, 1.7);
    ring(16.8, 16.4, 1.5, 1.5);
    teeth(16.8, 16.4, 4, 5.7, 7, 1.7);
  }
  return svg;
}

export function openPreferencesDialog({ store, app = null }) {
  let category = 'general';
  let generalTab = 'general';
  let locationTab = 'userdata';
  let advancedTab = 'editing';
  let snapshot = loadAppearance();
  let draft = { ...snapshot };
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
  const body = el('div', { class: 'pref-shell' });

  const checkRow = (label, checked, onChange, hint = '') => el('label', { class: 'pref-row' },
    el('input', { type: 'checkbox', checked: checked ? 'checked' : undefined, onchange: (e) => onChange(e.target.checked) }),
    el('span', { class: 'pref-name' }, label), hint ? el('span', { class: 'pref-hint' }, hint) : null);

  const infoRow = (label, value) => el('div', { class: 'pref-info' },
    el('span', { class: 'pref-info-label' }, label), el('span', { class: 'pref-info-value' }, value));

  const selectRow = (label, options, value, onChange) => {
    const select = el('select', { class: 'input ss-small', onchange: (e) => onChange(e.target.value) });
    for (const [val, text] of options) {
      select.append(el('option', { value: val, selected: val === value ? 'selected' : undefined }, text));
    }
    return el('label', { class: 'pref-row' }, el('span', { class: 'pref-name' }, label), select);
  };

  const section = (title, ...children) => el('div', { class: 'pref-section' },
    el('div', { class: 'pref-subtitle' }, title), ...children);

  const group = (title, ...children) => el('div', { class: 'pref-group' },
    title ? el('div', { class: 'pref-group-title' }, title) : null,
    el('div', { class: 'pref-group-body' }, ...children));

  const tabBar = (tabs, active, onPick, cls = 'pref-tabs') => el('div', { class: cls },
    ...tabs.map(([id, label]) => el('button', {
      class: `pref-tab${active === id ? ' active' : ''}`,
      onclick: () => onPick(id),
    }, label)));

  // ── General: General ────────────────────────────────────────────────────
  const renderGeneralStartup = (panel) => {
    panel.append(
      section('Startup',
        checkRow('Open last song on startup', getPref('openLastSong') !== false, (v) => setPref('openLastSong', v)),
        checkRow('Show start page when no song is open', getPref('showStartPage') !== false, (v) => setPref('showStartPage', v)),
        checkRow('Confirm before quitting', getPref('confirmQuit') === true, (v) => setPref('confirmQuit', v)),
      ),
      section('Song Defaults',
        selectRow('Default Snap', [['bar', 'Bar'], ['beat', 'Beat'], ['half', '1/2 Beat'], ['quarter', '1/4 Beat'], ['off', 'Off']],
          store.snap, (v) => { store.snap = v; store.emit('pref'); }),
        checkRow('Snap clip edges to grid', !!getPref('snapClipEdges'), (v) => setPref('snapClipEdges', v)),
        checkRow('Warn before deleting clips', getPref('confirmDeleteClips') === true, (v) => setPref('confirmDeleteClips', v)),
      ),
      infoRow('Application', 'Tune Studio Pro · 0.2.0'),
      infoRow('Engine', app?.isNativeEngine ? 'Native C++ real-time engine' : 'WebAudio AudioWorklet engine'),
      el('div', { class: 'pref-hint-block' }, 'Preferences are stored on this device. Song-specific settings (tempo, time signature, metadata) live in Song → Song Setup.'),
    );
  };

  // ── General: Appearance (Studio One Background/Arrangement/Plug-Ins/Score) ──
  const renderAppearance = (panel) => {
    const refresh = () => { applyAppearance(draft); };

    const sliderRow = (label, key, min, max, step, opts = {}) => {
      const unit = opts.unit || '';
      const numberInput = el('input', {
        type: 'number', min, max, step, value: String(Math.round(draft[key])),
        onchange: (e) => setValue(Number(e.target.value)),
      });
      const range = el('input', {
        class: `pref-slider${opts.hue ? ' hue' : ''}`, type: 'range', min, max, step,
        value: String(Math.round(draft[key])),
        oninput: (e) => setValue(Number(e.target.value)),
      });
      const setValue = (raw) => {
        const value = Math.min(max, Math.max(min, Number.isFinite(raw) ? raw : draft[key]));
        draft[key] = value;
        range.value = String(value);
        numberInput.value = String(Math.round(value));
        refresh();
      };
      range.addEventListener('dblclick', () => setValue(opts.neutral ?? 0));
      const numBox = el('span', { class: 'pref-num-wrap' }, numberInput, unit ? el('span', { class: 'pref-num-unit' }, unit) : null);
      return el('div', { class: 'pref-slider-row' },
        el('span', { class: 'pref-slider-label' }, label),
        range,
        numBox,
      );
    };

    const radioRow = (key, options) => el('div', { class: 'pref-radio-row' },
      ...options.map(([value, label]) => el('label', { class: 'pref-radio' },
        el('input', {
          type: 'radio', name: `appearance-${key}`, checked: draft[key] === value ? 'checked' : undefined,
          onchange: () => { draft[key] = value; refresh(); },
        }),
        el('span', {}, label))));

    const background = group('Background',
      sliderRow('Hue Shift', 'hue', 0, 360, 1, { hue: true, neutral: 22 }),
      sliderRow('Saturation', 'saturation', 0, 100, 1, { unit: '%', neutral: 70 }),
      sliderRow('Luminance', 'luminance', -100, 100, 1, { unit: '%', neutral: -37 }),
      sliderRow('Contrast', 'contrast', -100, 100, 1, { unit: '%', neutral: 0 }),
    );
    const arrangement = group('Arrangement',
      sliderRow('Luminance', 'arrangeLuminance', -100, 100, 1, { unit: '%', neutral: 0 }),
      sliderRow('Contrast', 'arrangeContrast', 0, 200, 1, { unit: '%', neutral: 100 }),
    );
    const plugins = group('Plug-Ins', radioRow('pluginMode', [['dark', 'Dark'], ['light', 'Light'], ['colored', 'Colored']]));
    const score = group('Score', radioRow('scoreMode', [['dark', 'Dark'], ['light', 'Light']]));
    const skin = group('Skin', radioRow('skin', SKINS));

    const storePresetBtn = el('button', {
      class: 'btn sm', onclick: () => {
        promptDialog('Store Preset', 'Preset name', '', (name) => {
          const stored = storeAppearancePreset(name, draft);
          toast(stored ? `Appearance preset stored: ${stored}` : 'Enter a preset name');
        });
      },
    }, 'Store Preset');
    const loadPresetBtn = el('button', {
      class: 'btn sm', onclick: () => {
        const presets = appearancePresets();
        const names = Object.keys(presets);
        openPopupMenu({
          anchor: loadPresetBtn,
          items: names.length
            ? names.map((name) => [name, () => {
              draft = applyAppearance({ ...DEFAULT_APPEARANCE, ...presets[name] });
              render();
              toast(`Appearance preset loaded: ${name}`);
            }])
            : [['No presets stored', () => {}]],
        });
      },
    }, 'Load Preset');
    const resetBtn = el('button', {
      class: 'btn sm', onclick: () => {
        draft = { ...DEFAULT_APPEARANCE };
        applyAppearance(draft);
        render();
        toast('Appearance reset to default');
      },
    }, 'Reset');

    panel.append(
      el('div', { class: 'pref-appearance-grid' },
        el('div', { class: 'pref-appearance-col' },
          background,
          el('div', { class: 'pref-hint-block' }, 'Hue Shift, Saturation, Luminance and Contrast re-theme the whole application. Double-click a slider to return it to its default value. Arrangement controls affect the timeline only. Skins change the surface style of the interface (Glass adds translucent glass panels and a glass sheen on tabs when you hover them).'),
        ),
        el('div', { class: 'pref-appearance-col' },
          skin,
          arrangement,
          plugins,
          score,
          el('div', { class: 'pref-preset-row' },
            el('div', { class: 'pref-preset-group' }, storePresetBtn, loadPresetBtn),
            resetBtn,
          ),
        ),
      ),
    );
  };

  // ── General: Keyboard Shortcuts ─────────────────────────────────────────
  const renderKeyboardShortcuts = (panel) => {
    panel.append(
      section('Keyboard Shortcuts',
        selectRow('Keyboard Mapping Scheme', SCHEMES, getPref('keyboardScheme') || 'tune', (v) => {
          setPref('keyboardScheme', v);
          store.emit('pref');
          toast(`Keyboard mapping scheme: ${SCHEMES.find((s) => s[0] === v)?.[1] || v}`);
        }),
        el('div', { class: 'pref-hint-block' }, 'Studio One keeps its Key Commands under General → Keyboard Shortcuts. Keyboard Mapping Scheme switches the whole key-command set (Studio One, Logic, Cubase, Pro Tools, Sonar, Reaper).'),
        el('div', { class: 'insp-row', style: { flexWrap: 'wrap' } },
          el('button', { class: 'btn sm active', onclick: () => app?.openShortcuts?.() }, 'Edit Key Commands & Macros…'),
        ),
      ),
    );
  };

  const renderNetwork = (panel) => {
    panel.append(
      section('Network',
        infoRow('Network audio', 'Dante / AES67'),
        checkRow('Enable network audio discovery', getPref('networkDiscovery') !== false, (v) => setPref('networkDiscovery', v)),
        checkRow('Advertise this machine on the network', !!getPref('networkAdvertise'), (v) => setPref('networkAdvertise', v)),
        el('div', { class: 'pref-hint-block' }, 'Network audio devices appear as audio interfaces for recording and playback over Dante or AES67. Channel routing is configured in Controllers & Network Audio.'),
        el('div', { class: 'insp-row', style: { flexWrap: 'wrap' } },
          el('button', { class: 'btn sm', onclick: () => app?.openControllers?.() }, 'Controllers & Network Audio…'),
        ),
      ),
    );
  };

  const renderTouch = (panel) => {
    panel.append(
      section('Touch Input',
        checkRow('Enable touch input', getPref('touchInput') !== false, (v) => setPref('touchInput', v)),
        checkRow('Show larger touch controls', !!getPref('touchLarge'), (v) => setPref('touchLarge', v)),
        checkRow('Touch scrolling in arrangement', getPref('touchScroll') !== false, (v) => setPref('touchScroll', v)),
        el('div', { class: 'pref-hint-block' }, 'Touch input lets you edit clips, faders and knobs directly on a touch screen or trackpad.'),
      ),
    );
  };

  // ── Locations ───────────────────────────────────────────────────────────
  const renderLocations = (panel) => {
    const project = store.project;
    panel.append(tabBar([
      ['userdata', 'User Data'],
      ['soundsets', 'Sound Sets'],
      ['instrumentlibrary', 'Instrument Library'],
      ['vst', 'VST Plug-ins'],
    ], locationTab, (id) => { locationTab = id; render(); }));

    if (locationTab === 'userdata') {
      panel.append(
        section('User Data',
          infoRow('User Data location', 'Tune Studio Pro / Songs, Projects, Presets'),
          infoRow('Default save location', 'User Data folder'),
          checkRow('Auto Save Songs and Projects', getPref('autoSave') !== false, (v) => setPref('autoSave', v), 'Every 20 seconds while modified'),
          infoRow('Session media entries', String((project.media || []).length)),
          el('div', { class: 'pref-hint-block' }, 'New Songs and Projects are saved to User Data by default. You can pick a different folder in any save dialog.'),
          el('div', { class: 'insp-row', style: { marginTop: '6px' } },
            el('button', { class: 'btn sm', onclick: () => app?.openProjectManager?.() }, 'Project Manager…'),
          ),
        ),
      );
    } else if (locationTab === 'soundsets') {
      panel.append(
        section('Sound Sets',
          infoRow('Installed sound sets', 'Tune Studio Core Sound Set'),
          el('div', { class: 'pref-hint-block' }, 'Preconfigured packages of loops and samples appear in the Browser’s Sound Sets folder.'),
        ),
      );
    } else if (locationTab === 'instrumentlibrary') {
      panel.append(
        section('Instrument Library',
          infoRow('Library', 'Instruments and SoundFonts'),
          el('div', { class: 'pref-hint-block' }, 'Add folders of SoundFonts and samples to the Instrument Library so the built-in sampler and synth can browse them as presets.'),
        ),
      );
    } else {
      panel.append(
        section('VST Plug-ins',
          infoRow('Scan locations', 'VST3 · AU — system plug-in folders'),
          el('div', { class: 'pref-hint-block' }, 'VST3 and AU plug-ins are found in their system folders automatically. Use Plug-in Manager to scan and enable them.'),
          el('div', { class: 'insp-row', style: { flexWrap: 'wrap' } },
            el('button', { class: 'btn sm active', onclick: () => app?.openPluginManager?.() }, 'Plug-in Manager…'),
            el('button', { class: 'btn sm', onclick: () => app?.scanPlugins?.() }, 'Scan Plug-ins'),
            el('button', { class: 'btn sm', onclick: () => toast('Plug-in blacklist reset — plug-ins will be scanned again on next start') }, 'Reset Blacklist'),
          ),
        ),
      );
    }
  };

  // ── Audio Setup ─────────────────────────────────────────────────────────
  const renderAudioSetup = (panel) => {
    const project = store.project;
    const sampleRate = project.sampleRate || 44100;
    const blockSize = Number(getPref('deviceBlockSize')) || 256;
    const latencyMs = (blockSize / sampleRate) * 1000;
    panel.append(
      section('Audio Device',
        infoRow('Audio Device', app?.isNativeEngine ? 'CoreAudio / WASAPI device' : 'Browser audio device'),
        el('div', { class: 'pref-hint-block' }, 'Select the audio interface for recording and playback. On the desktop app this opens the native device list and control panel.'),
        el('div', { class: 'insp-row', style: { flexWrap: 'wrap' } },
          el('button', { class: 'btn sm active', onclick: () => app?.openAudioSettings?.() }, 'Audio Device Settings…'),
          el('button', { class: 'btn sm', onclick: () => app?.openAudioSettings?.() }, 'Control Panel'),
        ),
      ),
      section('Audio Engine',
        el('label', { class: 'pref-row' },
          el('span', { class: 'pref-name' }, 'Device Block Size'),
          el('input', {
            type: 'range', min: '32', max: '2048', step: '32', value: String(blockSize),
            style: { flex: '1', marginLeft: 'auto' },
            oninput: (e) => { setPref('deviceBlockSize', Number(e.target.value)); render(); },
          }),
          el('span', { class: 'pref-info-value' }, `${blockSize} samples`),
        ),
        checkRow('Lock Internal Block Size to Device Block Size', getPref('lockInternalBlock') !== false,
          (v) => { setPref('lockInternalBlock', v); render(); }),
        selectRow('Internal Block Size', [['64', '64 samples'], ['128', '128 samples'], ['256', '256 samples'], ['512', '512 samples'], ['1024', '1024 samples']],
          String(getPref('internalBlockSize') || 256), (v) => setPref('internalBlockSize', Number(v))),
        selectRow('Process Precision', [['single', 'Single (32-bit)'], ['double', 'Double (64-bit)']],
          getPref('processPrecision') || 'double', (v) => setPref('processPrecision', v)),
        checkRow('Enable Multi-Processing', getPref('multiProcessing') !== false, (v) => setPref('multiProcessing', v)),
      ),
      section('Device Status',
        infoRow('Sample Rate', `${sampleRate} Hz`),
        infoRow('Bit Depth', getPref('processPrecision') === 'single' ? '32-bit float' : '64-bit float'),
        infoRow('Input Latency', `${latencyMs.toFixed(2)} ms (${blockSize} samples)`),
        infoRow('Output Latency', `${latencyMs.toFixed(2)} ms (${blockSize} samples)`),
      ),
      el('div', { class: 'insp-row', style: { flexWrap: 'wrap', marginTop: '6px' } },
        el('button', { class: 'btn sm', onclick: () => app?.openIOSetup?.() }, 'Audio I/O Setup…'),
        el('button', { class: 'btn sm', onclick: () => app?.openSongSetup?.() }, 'Song Setup…'),
      ),
    );
  };

  // ── External Devices ────────────────────────────────────────────────────
  const renderExternal = (panel) => {
    const devices = Array.isArray(getPref('externalDevices')) ? getPref('externalDevices') : [];
    const addDevice = (kind) => {
      const next = [...devices, { id: `dev-${Date.now().toString(36)}`, kind, name: `New ${kind}` }];
      setPref('externalDevices', next);
      toast(`${kind} added`);
      render();
    };
    panel.append(
      section('Devices',
        devices.length
          ? el('div', { class: 'pref-device-list' },
            ...devices.map((device) => el('div', { class: 'pref-info' },
              el('span', { class: 'pref-info-label' }, device.kind),
              el('span', { class: 'pref-info-value' }, device.name),
            )))
          : infoRow('Configured devices', 'None — add a keyboard, instrument or control surface'),
        el('div', { class: 'insp-row', style: { flexWrap: 'wrap' } },
          el('button', { class: 'btn sm active', onclick: () => addDevice('Keyboard') }, 'Add Keyboard'),
          el('button', { class: 'btn sm', onclick: () => addDevice('Instrument') }, 'Add Instrument'),
          el('button', { class: 'btn sm', onclick: () => addDevice('Control Surface') }, 'Add Control Surface'),
          el('button', { class: 'btn sm', onclick: () => addDevice('QWERTY Keyboard') }, 'Add QWERTY Keyboard'),
        ),
        el('div', { class: 'insp-row', style: { flexWrap: 'wrap' } },
          el('button', { class: 'btn sm', onclick: () => toast('MIDI devices reconnected') }, 'Reconnect'),
          el('button', { class: 'btn sm', onclick: () => app?.openControllers?.() }, 'Controllers & Network Audio…'),
        ),
        checkRow('Notify me if devices are unavailable when Tune Studio Pro starts', getPref('notifyDevices') !== false,
          (v) => setPref('notifyDevices', v)),
      ),
      section('External Instruments & Hardware',
        infoRow('Sync', 'MIDI Clock · MTC'),
        el('div', { class: 'pref-hint-block' }, 'External instruments and control surfaces (Mackie MCU, EuCon, OSC) are configured here and available in every Song.'),
      ),
    );
  };

  // ── Advanced (Editing / Devices / Services) ─────────────────────────────
  const renderAdvanced = (panel) => {
    panel.append(tabBar([['editing', 'Editing'], ['devices', 'Devices'], ['services', 'Services']], advancedTab, (id) => {
      advancedTab = id; render();
    }));
    if (advancedTab === 'editing') {
      panel.append(
        section('Tools',
          checkRow('Enable Crosshair Cursor for Tools', getPref('crosshairCursor') !== false, (v) => setPref('crosshairCursor', v)),
          checkRow('Disable Events Under Automation Envelopes', getPref('disableUnderAutomation') !== false, (v) => setPref('disableUnderAutomation', v)),
        ),
        section('Event Appearance',
          checkRow('Draw Events Translucent', !!getPref('drawTranslucent'), (v) => setPref('drawTranslucent', v)),
          checkRow('Don’t Show Event Names', !!getPref('hideEventNames'), (v) => setPref('hideEventNames', v), 'Remove name labels from events'),
          checkRow('Smooth Edges of Automation Envelopes', !!getPref('smoothEnvelopes'), (v) => setPref('smoothEnvelopes', v)),
        ),
      );
    } else if (advancedTab === 'devices') {
      panel.append(
        section('Audio Engine',
          checkRow('Stop Playback When Opening Options', getPref('stopOnOptions') !== false, (v) => setPref('stopOnOptions', v)),
          checkRow('Use Cache for Timestretched Audio Files', getPref('useTimeCache') !== false, (v) => setPref('useTimeCache', v)),
          checkRow('Record Tempo Information to Audio Files', !!getPref('recordTempoInfo'), (v) => setPref('recordTempoInfo', v)),
          checkRow('Use Non-Buffered Audio File Access', getPref('nonBufferedAccess') !== false, (v) => setPref('nonBufferedAccess', v)),
        ),
        section('Console',
          checkRow('Device Editor Follows Channel Selection', getPref('deviceEditorFollows') !== false, (v) => setPref('deviceEditorFollows', v)),
          checkRow('Audio Track Monitoring Follows Record', !!getPref('audioMonitorFollows'), (v) => setPref('audioMonitorFollows', v)),
          checkRow('Instrument Track Monitoring Follows Record', !!getPref('instrumentMonitorFollows'), (v) => setPref('instrumentMonitorFollows', v)),
        ),
      );
    } else {
      const enabled = getPref('services') || {};
      panel.append(
        section('Enable and Disable Services',
          ...DEFAULT_SERVICES.map(([id, label]) => checkRow(label, enabled[id] !== false, (v) => {
            setPref('services', { ...(getPref('services') || {}), [id]: v });
            render();
          }, enabled[id] === false ? 'Disabled — restart required' : 'Enabled')),
          el('div', { class: 'pref-hint-block' }, 'Services can be disabled for troubleshooting. A restart is required for changes to take effect.'),
        ),
        section('Reset',
          el('div', { class: 'insp-row', style: { flexWrap: 'wrap' } },
            el('button', { class: 'btn sm', onclick: () => { setPref('colorizeStrips', true); setPref('showClipIcons', true); store.emit('pref'); render(); toast('Appearance reset'); } }, 'Reset Appearance'),
            el('button', { class: 'btn sm', onclick: () => { store.record.countIn = false; store.record.monitor = false; store.record.punch = false; render(); toast('Recording defaults reset'); } }, 'Reset Recording'),
            el('button', { class: 'btn sm', onclick: () => { store.panels = { browser: true, inspector: true, editor: true }; app?.setView?.('arrange'); store.emit('view'); toast('Workspace reset'); } }, 'Reset Workspace'),
          ),
        ),
      );
    }
  };

  let dlg = null;

  const render = () => {
    body.replaceChildren();
    const top = el('div', { class: 'pref-top' });
    for (const [id, label] of TABS) {
      top.append(el('button', {
        class: `pref-top-tab${category === id ? ' active' : ''}`,
        onclick: () => { category = id; render(); },
      }, prefIcon(id), el('span', { class: 'pref-top-label' }, label)));
    }
    const panel = el('div', { class: 'pref-content' });
    if (category === 'general') {
      panel.append(tabBar(GENERAL_SUBTABS, generalTab, (id) => { generalTab = id; render(); }));
      const page = el('div', { class: 'pref-page' });
      if (generalTab === 'general') renderGeneralStartup(page);
      else if (generalTab === 'appearance') renderAppearance(page);
      else if (generalTab === 'shortcuts') renderKeyboardShortcuts(page);
      else if (generalTab === 'network') renderNetwork(page);
      else renderTouch(page);
      panel.append(page);
    } else if (category === 'locations') renderLocations(panel);
    else if (category === 'audiosetup') renderAudioSetup(panel);
    else if (category === 'external') renderExternal(panel);
    else renderAdvanced(panel);
    body.append(top, panel);
  };

  const applyNow = () => {
    snapshot = saveAppearance(draft);
    draft = { ...snapshot };
    applyAppearance(snapshot);
    toast('Preferences applied');
  };

  const footer = el('div', { class: 'pref-footer' },
    el('div', { class: 'pref-footer-group' },
      el('button', { class: 'btn active', onclick: () => {} }, 'Preferences'),
      el('button', { class: 'btn', onclick: () => { dlg.close(); app?.openSongSetup?.(); } }, 'Song Setup'),
    ),
    el('div', { class: 'pref-footer-group' },
      el('button', { class: 'btn', onclick: applyNow }, 'Apply'),
      el('button', { class: 'btn', onclick: () => { applyAppearance(snapshot); dlg.close(); } }, 'Cancel'),
      el('button', { class: 'btn active', onclick: () => { applyNow(); dlg.close(); } }, 'OK'),
    ),
  );

  dlg = openDialog({
    title: isMac ? 'Preferences' : 'Options',
    body,
    width: 'min(1080px, 94vw)',
    footer: [footer],
  });
  dlg.dialog.classList.add('pref-dialog');
  render();
  return dlg;
}
