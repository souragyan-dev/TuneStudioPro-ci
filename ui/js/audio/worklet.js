// AudioWorklet processors: realtime mixer transport and input recorder.
// Loaded once with audioWorklet.addModule('worklet.js').

import { Mixer } from './mixer.js';
import { LufsMeter, TruePeak } from './lufs.js';

class TuneMixerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.mixer = new Mixer(sampleRate);
    this.lufs = new LufsMeter(sampleRate);
    this.truePeakMotor = new TruePeak(sampleRate);
    this.playing = false;
    this.position = 0;
    this.loop = { enabled: false, start: 0, end: 0 };
    this.meterCountdown = 0;
    this.cpuAccum = 0;
    this.cpuBlocks = 0;
    this.cpuValue = 0;
    this.port.onmessage = (event) => this.handle(event.data);
  }

  handle(msg) {
    switch (msg.type) {
      case 'source':
        this.mixer.setSource(msg.id, msg.channels);
        break;
      case 'project':
        this.mixer.setProject(msg.project, sampleRate);
        if (msg.loop) this.loop = msg.loop;
        break;
      case 'loop':
        this.loop = msg.loop;
        break;
      case 'play':
        if (typeof msg.position === 'number') this.position = msg.position;
        this.playing = true;
        this.lufs.reset();
        this.truePeakMotor.reset();
        this.mixer.clearLiveNotes();
        break;
      case 'pause':
        this.playing = false;
        this.mixer.clearLiveNotes();
        this.postTransport();
        break;
      case 'stop':
        this.playing = false;
        if (typeof msg.position === 'number') this.position = msg.position;
        this.mixer.clearLiveNotes();
        this.postTransport();
        this.postMeters();
        break;
      case 'seek':
        if (typeof msg.position === 'number') this.position = msg.position;
        this.mixer.clearLiveNotes();
        this.postTransport();
        break;
      case 'resetMeters':
        this.lufs.reset();
        this.truePeakMotor.reset();
        this.mixer.trackPeaks.fill(0);
        this.mixer.masterPeakL = 0;
        this.mixer.masterPeakR = 0;
        break;
      case 'live':
        this.mixer.setLive(msg.trackId, msg.patch);
        break;
      case 'noteOn':
        this.mixer.noteOn(msg.trackId, msg.pitch, msg.velocity, this.position);
        break;
      case 'noteOff':
        this.mixer.noteOff(msg.trackId, msg.pitch, this.position);
        break;
      case 'clearNotes':
        this.mixer.clearLiveNotes();
        break;
      case 'sourceChunk':
        this.mixer.setSource(msg.id, msg.channels);
        break;
      default:
        break;
    }
  }

  postTransport() {
    this.port.postMessage({ type: 'transport', position: this.position, playing: this.playing });
  }

  postMeters() {
    const trackPeaks = Array.from(this.mixer.trackPeaks);
    this.mixer.trackPeaks.fill(0);
    const masterPeakL = this.mixer.masterPeakL;
    const masterPeakR = this.mixer.masterPeakR;
    this.mixer.masterPeakL = 0;
    this.mixer.masterPeakR = 0;
    this.port.postMessage({
      type: 'meters',
      trackPeaks,
      masterPeakL,
      masterPeakR,
      truePeak: this.truePeakMotor.consumeMax(),
      lufsM: this.lufs.momentary(),
      lufsS: this.lufs.shortTerm(),
      lufsI: this.lufs.integrated(),
      cpu: this.cpuValue,
      position: this.position,
      frame: currentFrame,
      playing: this.playing,
    });
  }

  process(inputs, outputs) {
    const out = outputs[0];
    const outL = out[0];
    const outR = out[1] || out[0];
    const frames = outL.length;

    if (!this.playing) {
      outL.fill(0);
      if (outR !== outL) outR.fill(0);
      this.meterCountdown -= frames;
      if (this.meterCountdown <= 0) {
        this.meterCountdown = sampleRate / 20;
        this.postMeters();
      }
      return true;
    }

    const wallStart = (typeof performance !== 'undefined' && performance.now) ? performance.now() : 0;

    let remaining = frames;
    let offset = 0;
    let guard = 0;
    while (remaining > 0 && guard++ < 8) {
      let chunk = remaining;
      const loopValid = this.loop.enabled && this.loop.end > this.loop.start;
      if (loopValid && this.position + chunk > this.loop.end) {
        chunk = this.loop.end - this.position;
      }
      if (chunk > 0) {
        this.mixer.processBlock(
          this.position,
          chunk,
          outL.subarray(offset, offset + chunk),
          outR.subarray(offset, offset + chunk),
        );
        this.position += chunk;
        offset += chunk;
        remaining -= chunk;
      }
      if (loopValid && this.position >= this.loop.end) {
        this.position = this.loop.start;
        if (chunk <= 0 && remaining > 0) continue;
      }
      if (chunk <= 0 && !loopValid) break;
    }

    this.lufs.processBlock(outL, outR, frames);
    this.truePeakMotor.process(outL, outR, frames);

    if (wallStart > 0) {
      const dt = performance.now() - wallStart;
      this.cpuAccum += dt;
      this.cpuBlocks += 1;
      if (this.cpuBlocks >= 100) {
        const budget = (this.cpuBlocks * frames * 1000) / sampleRate;
        this.cpuValue = Math.min(999, Math.round((this.cpuAccum / budget) * 100));
        this.cpuAccum = 0;
        this.cpuBlocks = 0;
      }
    }

    this.meterCountdown -= frames;
    if (this.meterCountdown <= 0) {
      this.meterCountdown = sampleRate / 20; // ~20 reports per second
      this.postMeters();
    }
    return true;
  }
}

class TuneRecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.recording = false;
    this.channels = 1;
    this.chunkFrames = 4096;
    this.buffers = [];
    this.fill = 0;
    this.port.onmessage = (event) => {
      if (event.data.type === 'start') {
        this.channels = Math.max(1, Math.min(2, event.data.channels || 1));
        this.chunkFrames = 4096;
        this.buffers = [];
        for (let c = 0; c < this.channels; c++) this.buffers.push(new Float32Array(this.chunkFrames));
        this.fill = 0;
        this.recording = true;
        this.port.postMessage({ type: 'started', frame: currentFrame });
      } else if (event.data.type === 'stop') {
        if (this.recording) this.flush();
        this.recording = false;
        this.port.postMessage({ type: 'done' });
      }
    };
  }

  flush() {
    if (this.fill <= 0) return;
    const channels = this.buffers.map((b) => b.slice(0, this.fill));
    this.port.postMessage({ type: 'chunk', channels }, channels.map((c) => c.buffer));
    this.fill = 0;
  }

  process(inputs) {
    if (!this.recording) return true;
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const frames = input[0].length;
    for (let i = 0; i < frames; i++) {
      for (let c = 0; c < this.channels; c++) {
        const src = input[Math.min(c, input.length - 1)];
        this.buffers[c][this.fill] = src ? src[i] : 0;
      }
      this.fill++;
      if (this.fill >= this.chunkFrames) this.flush();
    }
    return true;
  }
}

registerProcessor('tune-mixer', TuneMixerProcessor);
registerProcessor('tune-recorder', TuneRecorderProcessor);
