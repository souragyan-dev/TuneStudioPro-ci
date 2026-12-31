// Realtime audio engine: AudioContext + AudioWorklet transport, metering,
// input monitoring and recording.

import { ticksToSamples, samplesToTicks } from '../store.js';
import { mediaRegistry } from '../media.js';

export class AudioEngine {
  constructor(store) {
    this.store = store;
    this.ctx = null;
    this.node = null;
    this.ready = false;
    this.playing = false;
    this.paused = false;
    this.position = 0;
    this.playStart = 0;
    this.lastReport = null;
    this.lastReportAt = 0;
    this.sentSources = new Set();
    this.preview = null;
    this.recording = false;
    this.recorder = null;
    this.mediaStream = null;
    this.monitorGain = null;
    this.recordChunks = [];
    this.recordStartFrame = null;
    this.recordTransportStart = 0;
    this.meters = {
      masterPeakL: 0, masterPeakR: 0, trackPeaks: [], truePeak: 0,
      lufsM: -Infinity, lufsS: -Infinity, lufsI: -Infinity, cpu: 0,
    };
    store.on('project', () => this.pushProject());
  }

  async init() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) throw new Error('Web Audio is not available in this browser');
    const project = this.store.project;
    try {
      this.ctx = new Ctx({ sampleRate: project.sampleRate, latencyHint: 'interactive' });
    } catch (error) {
      this.ctx = new Ctx({ latencyHint: 'interactive' });
    }
    if (!this.ctx.audioWorklet) throw new Error('AudioWorklet is not supported on this device');
    await this.ctx.audioWorklet.addModule(new URL('./worklet.js', import.meta.url));
    this.node = new AudioWorkletNode(this.ctx, 'tune-mixer', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    this.node.connect(this.ctx.destination);
    try {
      this.splitter = this.ctx.createChannelSplitter(2);
      this.analyserL = this.ctx.createAnalyser();
      this.analyserR = this.ctx.createAnalyser();
      this.analyserL.fftSize = 2048;
      this.analyserR.fftSize = 2048;
      this.analyserL.smoothingTimeConstant = 0.8;
      this.analyserR.smoothingTimeConstant = 0.8;
      this.node.connect(this.splitter);
      this.splitter.connect(this.analyserL, 0);
      this.splitter.connect(this.analyserR, 1);
    } catch (error) { /* analysis taps are optional */ }
    this.node.port.onmessage = (event) => this.onMessage(event.data);
    this.ready = true;
    this.pushProject();
  }

  async ensure() {
    if (!this.ready) await this.init();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
  }

  loopSamples() {
    const project = this.store.project;
    const { bpm, sampleRate } = { bpm: project.tempo.bpm, sampleRate: this.ctx?.sampleRate || project.sampleRate };
    const loop = project.loop;
    return {
      enabled: !!loop.enabled,
      start: ticksToSamples(loop.startTicks, bpm, sampleRate),
      end: ticksToSamples(loop.endTicks, bpm, sampleRate),
    };
  }

  /** Instant parameter change while a fader/knob is being dragged (no undo step). */
  liveTrack(trackId, patch) {
    if (!this.ready) return;
    this.node.port.postMessage({ type: 'live', trackId, patch });
  }

  /** Live instrument note (on-screen keyboard / MIDI controller). */
  noteOn(trackId, pitch, velocity = 0.8) {
    if (!this.ready) return;
    this.node.port.postMessage({ type: 'noteOn', trackId, pitch, velocity });
  }

  noteOff(trackId, pitch) {
    if (!this.ready) return;
    this.node.port.postMessage({ type: 'noteOff', trackId, pitch });
  }

  /** Live master volume while dragging (no undo step). */
  liveMaster(volumeDb) {
    if (!this.ready) return;
    this.liveProject = this.liveProject || {};
    this.node.port.postMessage({ type: 'project', project: { ...this.store.project, master: { ...this.store.project.master, volumeDb } }, loop: this.loopSamples() });
  }

  pushProject() {
    if (!this.ready) return;
    const project = this.store.project;
    for (const track of project.tracks) {
      for (const clip of track.clips) {
        if (!clip.source || this.sentSources.has(clip.source)) continue;
        const entry = mediaRegistry.get(clip.source);
        if (!entry) continue;
        this.sentSources.add(clip.source);
        if (entry.sampleRate !== this.ctx.sampleRate) continue; // rate handled at import time
        const copies = entry.channels.map((c) => c.slice());
        this.node.port.postMessage({ type: 'source', id: clip.source, channels: copies }, copies.map((c) => c.buffer));
      }
    }
    this.node.port.postMessage({ type: 'project', project, loop: this.loopSamples() });
  }

  onMessage(msg) {
    switch (msg.type) {
      case 'meters': {
        this.meters = { ...msg };
        this.position = msg.position;
        if (msg.frame != null) {
          this.lastReport = { position: msg.position, frame: msg.frame };
          this.lastReportAt = performance.now();
        }
        if (msg.playing !== this.playing) this.playing = msg.playing;
        const transport = this.store.transport;
        transport.playing = this.playing;
        transport.positionSample = this.position;
        this.store.cpu = msg.cpu || 0;
        this.store.emit('meters', this.meters);
        break;
      }
      case 'transport':
        this.position = msg.position;
        this.playing = msg.playing;
        this.store.transport.playing = msg.playing;
        this.store.transport.positionSample = this.position;
        this.store.emit('transport');
        break;
      default:
        break;
    }
  }

  /** Playhead for drawing: last reported position plus elapsed time while playing. */
  positionEstimate(now) {
    if (!this.playing || !this.ctx) return this.position;
    const elapsed = Math.max(0, (now - this.lastReportAt) / 1000);
    return this.position + Math.min(0.25, elapsed) * this.ctx.sampleRate;
  }

  async play(fromSample) {
    await this.ensure();
    this.stopPreview();
    if (typeof fromSample === 'number') this.position = Math.max(0, Math.round(fromSample));
    this.playStart = this.position;
    this.node.port.postMessage({ type: 'play', position: this.position });
    this.playing = true;
    this.paused = false;
    this.store.transport.playing = true;
    this.store.emit('transport');
  }

  pause() {
    if (!this.ready) return;
    this.node.port.postMessage({ type: 'pause' });
    this.playing = false;
    this.paused = true;
    this.store.transport.playing = false;
    this.store.emit('transport');
  }

  stop() {
    if (!this.ready) {
      this.position = 0;
      return;
    }
    this.node.port.postMessage({ type: 'stop', position: this.playStart });
    this.playing = false;
    this.paused = false;
    this.position = this.playStart;
    this.store.transport.playing = false;
    this.store.transport.positionSample = this.position;
    this.store.emit('transport');
  }

  async seek(sample) {
    this.position = Math.max(0, Math.round(sample));
    if (this.ready) this.node.port.postMessage({ type: 'seek', position: this.position });
    this.store.transport.positionSample = this.position;
    this.store.emit('transport');
  }

  async seekTicks(ticks) {
    const project = this.store.project;
    await this.seek(ticksToSamples(ticks, project.tempo.bpm, project.sampleRate));
  }

  /** Short preview of a library sound (browser). */
  async previewSource(id) {
    await this.ensure();
    if (this.preview && this.preview.id === id) {
      this.stopPreview();
      return;
    }
    this.stopPreview();
    const entry = mediaRegistry.get(id);
    if (!entry) return;
    const buffer = this.ctx.createBuffer(entry.channels.length, entry.channels[0].length, entry.sampleRate);
    entry.channels.forEach((ch, i) => buffer.copyToChannel(ch, i));
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = this.recording ? 0 : 0.9;
    source.connect(gain);
    gain.connect(this.ctx.destination);
    source.start();
    this.preview = { id, source, gain };
    source.onended = () => { if (this.preview && this.preview.source === source) this.preview = null; this.store.emit('preview', null); };
    this.store.emit('preview', id);
  }

  stopPreview() {
    if (!this.preview) return;
    try { this.preview.source.stop(); } catch (error) { /* already stopped */ }
    this.preview = null;
    this.store.emit('preview', null);
  }

  click(accent = false) {
    if (!this.ready) return;
    const when = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.frequency.value = accent ? 1600 : 1000;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(accent ? 0.4 : 0.25, when + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(when);
    osc.stop(when + 0.06);
  }

  async startRecording({ channels = 1, monitor = false } = {}) {
    await this.ensure();
    this.stopPreview();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Audio input is not available in this browser');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: channels, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this.mediaStream = stream;
    const source = this.ctx.createMediaStreamSource(stream);
    const recorder = new AudioWorkletNode(this.ctx, 'tune-recorder', {
      numberOfInputs: 1,
      numberOfOutputs: 0,
      channelCount: channels,
      channelCountMode: 'explicit',
    });
    source.connect(recorder);
    const silent = this.ctx.createGain();
    silent.gain.value = 0;
    recorder.connect(silent);
    silent.connect(this.ctx.destination);
    this.recordSilentGain = silent;
    this.recordChunks = [];
    this.recordStartFrame = null;
    this.recordTransportStart = this.position;
    this.recorder = recorder;

    recorder.port.onmessage = (event) => {
      const msg = event.data;
      if (msg.type === 'chunk') {
        this.recordChunks.push(msg.channels);
      } else if (msg.type === 'started') {
        this.recordStartFrame = msg.frame;
        if (this.lastReport && this.lastReport.frame != null) {
          this.recordTransportStart = Math.max(0, this.lastReport.position + (msg.frame - this.lastReport.frame));
        }
      } else if (msg.type === 'done') {
        this.finishRecording();
      }
    };
    recorder.port.postMessage({ type: 'start', channels });

    if (monitor) {
      this.monitorGain = this.ctx.createGain();
      this.monitorGain.gain.value = 1;
      source.connect(this.monitorGain);
      this.monitorGain.connect(this.ctx.destination);
    }
    this.recording = true;
    this.store.emit('recording', true);
  }

  stopRecording() {
    if (this.recorder) this.recorder.port.postMessage({ type: 'stop' });
  }

  finishRecording() {
    const chunks = this.recordChunks;
    this.recordChunks = [];
    const channelCount = chunks.length ? chunks[0].length : 0;
    const total = chunks.reduce((sum, chunk) => sum + chunk[0].length, 0);
    const startSample = this.recordTransportStart;
    this.cleanupRecording();
    if (!total || !channelCount) {
      this.store.emit('recorded', null);
      return;
    }
    const channels = [];
    for (let c = 0; c < channelCount; c++) channels.push(new Float32Array(total));
    let offset = 0;
    for (const chunk of chunks) {
      for (let c = 0; c < channelCount; c++) channels[c].set(chunk[c], offset);
      offset += chunk[0].length;
    }
    this.store.emit('recorded', { channels, sampleRate: this.ctx.sampleRate, startSample });
  }

  cleanupRecording() {
    this.recording = false;
    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) track.stop();
    }
    this.mediaStream = null;
    try { this.monitorGain?.disconnect(); } catch (error) { /* ignore */ }
    this.monitorGain = null;
    try { this.recorder?.disconnect(); } catch (error) { /* ignore */ }
    try { this.recordSilentGain?.disconnect(); } catch (error) { /* ignore */ }
    this.recorder = null;
    this.store.emit('recording', false);
  }
}

export { samplesToTicks };
