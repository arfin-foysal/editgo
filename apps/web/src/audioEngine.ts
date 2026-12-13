// Canonical 48kHz float32 stereo Master Audio Clock host using AudioWorklet.
export interface StereoPcm48k {
  left: Float32Array;
  right: Float32Array;
  sampleRate: 48000;
  durationUs: number;
}

export class MasterAudioEngine {
  private ctx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private loaded = false;
  private latestWorkletPtsUs = 0;
  private lastAnchorTimeSec = 0;
  private lastAnchorPtsUs = 0;
  private isPlaying = false;

  async init(): Promise<boolean> {
    if (this.ctx) return true;
    if (typeof AudioContext === 'undefined') return false;
    try {
      this.ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
      const workletUrl = new URL('../audio-worklets/mixer.worklet.js', import.meta.url);
      await this.ctx.audioWorklet.addModule(workletUrl);
      this.workletNode = new AudioWorkletNode(this.ctx, 'editgo-mixer-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      this.workletNode.port.onmessage = (ev) => {
        if (ev.data?.type === 'clock' && typeof ev.data.masterPtsUs === 'number') {
          this.latestWorkletPtsUs = ev.data.masterPtsUs;
        }
      };
      this.workletNode.connect(this.ctx.destination);
      return true;
    } catch {
      return false;
    }
  }

  loadPcm(pcm: StereoPcm48k): void {
    this.loaded = true;
    this.latestWorkletPtsUs = 0;
    this.lastAnchorPtsUs = 0;
    if (this.workletNode) {
      // Send copies so caller keeps PCM available for Worker export
      this.workletNode.port.postMessage({
        type: 'load',
        left: new Float32Array(pcm.left),
        right: new Float32Array(pcm.right),
      });
    }
  }

  async setPlaying(playing: boolean, currentPtsUs: number): Promise<void> {
    this.isPlaying = playing;
    if (!this.ctx || !this.workletNode) return;
    if (playing && this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    this.lastAnchorPtsUs = currentPtsUs;
    this.lastAnchorTimeSec = this.ctx.currentTime;
    this.workletNode.port.postMessage({ type: 'seek', ptsUs: currentPtsUs });
    this.workletNode.port.postMessage({ type: 'play', playing });
  }

  seek(ptsUs: number): void {
    this.latestWorkletPtsUs = ptsUs;
    this.lastAnchorPtsUs = ptsUs;
    if (this.ctx) {
      this.lastAnchorTimeSec = this.ctx.currentTime;
    }
    this.workletNode?.port.postMessage({ type: 'seek', ptsUs });
  }

  setGain(gain: number): void {
    this.workletNode?.port.postMessage({ type: 'gain', gain });
  }

  getMasterPtsUs(): number {
    if (!this.isPlaying || !this.ctx || !this.loaded) {
      return this.lastAnchorPtsUs;
    }
    if (this.latestWorkletPtsUs > 0) {
      return this.latestWorkletPtsUs;
    }
    const elapsedUs = Math.round((this.ctx.currentTime - this.lastAnchorTimeSec) * 1_000_000);
    return this.lastAnchorPtsUs + Math.max(0, elapsedUs);
  }

  destroy(): void {
    this.workletNode?.disconnect();
    this.workletNode = null;
    void this.ctx?.close();
    this.ctx = null;
  }
}

// Synthesizes a pleasant 48kHz stereo beat + chord loop matching video duration for Phase 0 audio sync
export function generateSynthetic48kAudio(durationUs: number): StereoPcm48k {
  const sampleRate = 48000;
  const totalSamples = Math.max(1, Math.round((durationUs * sampleRate) / 1_000_000));
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  const freqs = [220.0, 277.18, 329.63, 440.0]; // A major warm pad + 120 BPM pulse
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const beatPhase = (t * 2.0) % 1.0; // 120 BPM = 2 beats/sec
    const kickEnv = Math.exp(-beatPhase * 14.0);
    const kick = Math.sin(2 * Math.PI * (55 + 90 * kickEnv) * t) * kickEnv * 0.35;

    let padL = 0;
    let padR = 0;
    for (let f = 0; f < freqs.length; f++) {
      const s = Math.sin(2 * Math.PI * freqs[f] * t) * 0.08;
      padL += s * (f % 2 === 0 ? 1.0 : 0.7);
      padR += s * (f % 2 === 1 ? 1.0 : 0.7);
    }

    left[i] = kick + padL;
    right[i] = kick + padR;
  }

  return { left, right, sampleRate: 48000, durationUs };
}

export async function decodeAudioTo48kStereo(buffer: ArrayBuffer): Promise<StereoPcm48k | null> {
  if (typeof OfflineAudioContext === 'undefined') return null;
  try {
    const tmpCtx = new AudioContext();
    const decoded = await tmpCtx.decodeAudioData(buffer.slice(0));
    await tmpCtx.close();

    const length48k = Math.max(1, Math.round(decoded.duration * 48000));
    const offline = new OfflineAudioContext(2, length48k, 48000);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();

    return {
      left: rendered.getChannelData(0),
      right: rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : rendered.getChannelData(0),
      sampleRate: 48000,
      durationUs: Math.round(decoded.duration * 1_000_000),
    };
  } catch {
    return null;
  }
}

// Pre-computes normalized [0..1] peak amplitude buckets for O(1) timeline waveform drawing.
export function computeWaveformPeaks(pcm: StereoPcm48k, bucketCount = 120): number[] {
  const total = pcm.left.length;
  if (total === 0 || bucketCount <= 0) return [];
  const peaks = new Array<number>(bucketCount).fill(0);
  const step = Math.max(1, Math.floor(total / bucketCount));

  for (let b = 0; b < bucketCount; b++) {
    const start = b * step;
    const end = Math.min(total, start + step);
    let maxAmp = 0;
    // Stride inside large buckets to stay <1ms
    const innerStride = Math.max(1, Math.floor((end - start) / 16));
    for (let i = start; i < end; i += innerStride) {
      const a = Math.abs(pcm.left[i]);
      if (a > maxAmp) maxAmp = a;
    }
    peaks[b] = Math.min(1, maxAmp);
  }
  return peaks;
}
