// Preferences / Options — Studio One's Options window structure with the five
// Studio One tabs: General, Locations, Audio Setup, External Devices and
// Advanced (Editing / Devices / Services). All values persist on this device.

import { el, openDialog, toast } from '../controls.js';
import { getPref, setPref } from '../prefs.js';

const TABS = [
  ['general', 'General'],
  ['locations', 'Locations'],
  ['audiosetup', 'Audio Setup'],
  ['external', 'External Devices'],
  ['advanced', 'Advanced'],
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

export function openPreferencesDialog({ store, app = null }) {
  let category = 'general';
  let locationTab = 'userdata';
  let advancedTab = 'editing';
  const body = el('div', { class: 'pref-window' });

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

  const tabBar = (tabs, active, onPick) => el('div', { class: 'pref-tabs' },
    ...tabs.map(([id, label]) => el('button', {
      class: `pref-tab${active === id ? ' active' : ''}`,
      onclick: () => onPick(id),
    }, label)));

  const renderGeneral = (panel) => {
    panel.append(
      el('div', { class: 'pref-title' }, 'General'),
      section('Startup',
        checkRow('Open last song on startup', getPref('openLastSong') !== false, (v) => setPref('openLastSong', v)),
        checkRow('Show start page when no song is open', getPref('showStartPage') !== false, (v) => setPref('showStartPage', v)),
        checkRow('Confirm before quitting', getPref('confirmQuit') === true, (v) => setPref('confirmQuit', v)),
      ),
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
      section('Appearance',
        selectRow('Color Scheme', [['studio-dark', 'Studio Dark'], ['dark', 'Dark'], ['light', 'Light']], getPref('colorScheme') || 'studio-dark', (v) => {
          setPref('colorScheme', v);
          applyColorScheme(v);
          store.emit('pref');
        }),
        checkRow('Colorize mixer channel strips', getPref('colorizeStrips') !== false, (v) => { setPref('colorizeStrips', v); store.emit('pref'); }, 'Strips follow each track colour'),
        checkRow('Show track icons on clips', getPref('showClipIcons') !== false, (v) => { setPref('showClipIcons', v); store.emit('pref'); }, 'Track instrument icons on timeline clips'),
        checkRow('Large tooltips / hints', getPref('showHints') !== false, (v) => setPref('showHints', v)),
      ),
      infoRow('Application', 'Tune Studio Pro · 0.2.0'),
      infoRow('Engine', app?.isNativeEngine ? 'Native C++ real-time engine' : 'WebAudio AudioWorklet engine'),
      el('div', { class: 'pref-hint-block' }, 'Preferences are stored on this device. Song-specific settings (tempo, time signature, metadata) live in Song → Song Setup.'),
    );
  };

  const renderLocations = (panel) => {
    const project = store.project;
    panel.append(el('div', { class: 'pref-title' }, 'Locations'));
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

  const renderAudioSetup = (panel) => {
    const project = store.project;
    const sampleRate = project.sampleRate || 44100;
    const blockSize = Number(getPref('deviceBlockSize')) || 256;
    const latencyMs = (blockSize / sampleRate) * 1000;
    panel.append(
      el('div', { class: 'pref-title' }, 'Audio Setup'),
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

  const renderExternal = (panel) => {
    const devices = Array.isArray(getPref('externalDevices')) ? getPref('externalDevices') : [];
    const addDevice = (kind) => {
      const next = [...devices, { id: `dev-${Date.now().toString(36)}`, kind, name: `New ${kind}` }];
      setPref('externalDevices', next);
      toast(`${kind} added`);
      render();
    };
    panel.append(
      el('div', { class: 'pref-title' }, 'External Devices'),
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

  const renderAdvanced = (panel) => {
    panel.append(
      el('div', { class: 'pref-title' }, 'Advanced'),
      tabBar([['editing', 'Editing'], ['devices', 'Devices'], ['services', 'Services']], advancedTab, (id) => {
        advancedTab = id; render();
      }),
    );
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
        section('Editing Defaults',
          selectRow('Default Snap', [['bar', 'Bar'], ['beat', 'Beat'], ['half', '1/2 Beat'], ['quarter', '1/4 Beat'], ['off', 'Off']],
            store.snap, (v) => { store.snap = v; store.emit('pref'); }),
          checkRow('Snap clip edges to grid', !!getPref('snapClipEdges'), (v) => setPref('snapClipEdges', v)),
          checkRow('Warn before deleting clips', getPref('confirmDeleteClips') === true, (v) => setPref('confirmDeleteClips', v)),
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

  const render = () => {
    body.replaceChildren();
    const sidebar = el('div', { class: 'pref-sidebar' });
    for (const [id, label] of TABS) {
      sidebar.append(el('button', {
        class: `pref-cat${category === id ? ' active' : ''}`,
        onclick: () => { category = id; render(); },
      }, label));
    }
    const panel = el('div', { class: 'pref-panel' });
    if (category === 'general') renderGeneral(panel);
    else if (category === 'locations') renderLocations(panel);
    else if (category === 'audiosetup') renderAudioSetup(panel);
    else if (category === 'external') renderExternal(panel);
    else renderAdvanced(panel);
    body.append(sidebar, panel);
  };

  const dlg = openDialog({
    title: 'Options',
    body,
    width: 'min(780px, 100%)',
    footer: [
      el('button', { class: 'btn', onclick: () => app?.openSongSetup?.() }, 'Song Setup…'),
      el('button', { class: 'btn active', onclick: () => dlg.close() }, 'OK'),
    ],
  });
  render();
  return dlg;
}

function applyColorScheme(scheme) {
  try {
    const root = document.documentElement;
    root.dataset.theme = scheme;
  } catch (error) { /* ignore */ }
}
