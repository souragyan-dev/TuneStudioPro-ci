// Native audio engine: the interface in the desktop app (macOS / Windows) talks
// to the C++ core through the JUCE host bridge instead of WebAudio.
//
// Same public surface as AudioEngine (ui/js/audio/engine.js), so the rest of the
// interface does not know which engine is driving it. The C++ side owns the audio
// device (CoreAudio / WASAPI / ASIO), renders the project with the C++ core and
// plays it back with sample accuracy. Microphone recording and metronome clicks
// still use a WebAudio context (created lazily) because they need the browser's
// capture API, which works in the embedded WebView.

import { mediaRegistry } from '../media.js';
import { float32ToBase64 } from '../host.js';
import { AudioEngine } from './engine.js';

export class NativeEngine {
  constructor(store, host) {
    this.store = store;
    this.host = host;
    this.ready = true;
    this.playing = false;
    this.position = 0;
    this.playStart = 0;
    this.lastReportAt = 0;
    this.sentSources = new Set();
    this.recorder = null;
    this.meters = {
      masterPeakL: 0, masterPeakR: 0, trackPeaks: [], truePeak: 0, cpu: 0,
      lufsM: -Infinity, lufsS: -Infinity, lufsI: -Infinity,
    };
    host.onMessage((message) => this.onMessage(message));
    store.on('project', () => this.pushProject());
  }

  async init() {}

  async ensure() {}

  onMessage(message) {
    if (message.type === 'meters') {
      this.meters = { ...this.meters, ...message };
      this.position = typeof message.position === 'number' ? message.position : this.position;
      this.lastReportAt = performance.now();
      if (!!message.playing !== this.playing) this.playing = !!message.playing;
      const transport = this.store.transport;
      transport.playing = this.playing;
      transport.positionSample = this.position;
      this.store.cpu = 0;
      this.store.emit('meters', this.meters);
    } else if (message.type === 'transport') {
      this.position = typeof message.position === 'number' ? message.position : this.position;
      this.playing = !!message.playing;
      const transport = this.store.transport;
      transport.playing = this.playing;
      transport.positionSample = this.position;
      this.store.emit('transport');
    }
  }

  positionEstimate(now) {
    if (!this.playing) return this.position;
    const elapsed = Math.max(0, (now - this.lastReportAt) / 1000);
    return this.position + Math.min(0.25, elapsed) * this.store.project.sampleRate;
  }

  pushProject() {
    const project = this.store.project;
    for (const track of project.tracks) {
      for (const clip of track.clips) {
        if (!clip.source || this.sentSources.has(clip.source)) continue;
        const entry = mediaRegistry.get(clip.source);
        if (!entry || entry.sampleRate !== project.sampleRate) continue;
        this.sentSources.add(clip.source);
        this.host.send('source', { id: clip.source, channels: entry.channels.map((c) => float32ToBase64(c)) });
      }
    }
    this.host.send('project', { json: JSON.stringify(project) });
  }

  async play(fromSample) {
    if (typeof fromSample === 'number') this.position = Math.max(0, Math.round(fromSample));
    this.playStart = this.position;
    this.host.send('play', { position: this.position });
    this.playing = true;
    this.store.transport.playing = true;
    this.store.emit('transport');
  }

  pause() {
    this.host.send('pause', {});
    this.playing = false;
    this.store.transport.playing = false;
    this.store.emit('transport');
  }

  stop() {
    const back = this.playStart || 0;
    this.host.send('stop', { position: back });
    this.playing = false;
    this.position = back;
    this.store.transport.playing = false;
    this.store.transport.positionSample = back;
    this.store.emit('transport');
  }

  async seek(sample) {
    this.position = Math.max(0, Math.round(sample));
    this.host.send('seek', { position: this.position });
    this.store.transport.positionSample = this.position;
    this.store.emit('transport');
  }

  async seekTicks(ticks) {
    const project = this.store.project;
    const sample = Math.round((ticks * project.sampleRate * 60) / (project.tempo.bpm * 960));
    await this.seek(sample);
  }

  liveTrack(trackId, patch) {
    this.host.send('live', { trackId, patch });
  }

  liveMaster(volumeDb) {
    this.host.send('liveMaster', { volumeDb });
  }

  noteOn(trackId, pitch, velocity = 0.8) {
    this.host.send('noteOn', { trackId, pitch, velocity });
  }

  noteOff(trackId, pitch) {
    this.host.send('noteOff', { trackId, pitch });
  }

  async previewSource(id) {
    this.host.send('preview', { id });
  }

  stopPreview() {}

  click(accent = false) {
    this.host.send('click', { accent });
  }

  async startRecording(options = {}) {
    // The native host records the audio device input (juce::AudioFormatWriter, 24-bit WAV)
    // and sends the take back as "recordedTake".
    this.host.recordStart({ channels: options.channels || 1, monitor: !!options.monitor });
    this.store.emit('recording', true);
  }

  stopRecording() {
    this.host.recordStop();
  }
}
