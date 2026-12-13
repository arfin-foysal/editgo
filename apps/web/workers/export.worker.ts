/// <reference lib="webworker" />
// Dedicated Phase 1 Multi-Clip MP4 Export Worker (no requestAnimationFrame).
// Evaluates timeline microsecond timestamps across split/trimmed/speed-adjusted clips
// on Base + PIP Overlay + Adjustment LUT tracks and muxes 48kHz stereo audio.

import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import {
  createGpuCompositor,
  type CustomLutUpload,
  type LayerRenderInput,
} from '../src/gpuRenderer';
import {
  evaluateTimelineAt,
  getTimelineDurationUs,
  type TimelineDoc,
} from '../src/timelineEngine';

export interface ExportTrackPayload {
  videoConfig: VideoDecoderConfig;
  samples: Array<{
    ptsUs: number;
    durationUs: number;
    isKey: boolean;
    data: Uint8Array;
  }>;
}

export interface ExportWorkerRequest {
  type: 'export';
  timeline: TimelineDoc;
  assets: Record<string, ExportTrackPayload>;
  audioPcm?: {
    left: Float32Array;
    right: Float32Array;
    sampleRate: 48000;
  } | null;
  customLut?: CustomLutUpload | null;
  exportWidth: number;
  exportHeight: number;
  exportFps: number;
}

// Per-asset sequential-aware frame decoder for export.
// Advances sequentially when sourcePtsUs moves forward smoothly, or seeks from nearest keyframe on jumps/cuts.
class ExportAssetDecoder {
  private decoder: VideoDecoder;
  private track: ExportTrackPayload;
  private nextSampleIdx = 0;
  private flushed = false;
  private currentFrame: VideoFrame | null = null;
  private currentSampleIdx = -1;
  private decodedBuffer: VideoFrame[] = [];
  private waiters: Array<() => void> = [];
  private error: Error | null = null;

  constructor(track: ExportTrackPayload) {
    this.track = track;
    this.decoder = new VideoDecoder({
      output: (frame) => {
        this.decodedBuffer.push(frame);
        this.notify();
      },
      error: (err) => {
        this.error = err instanceof Error ? err : new Error(String(err));
        this.notify();
      },
    });
    this.decoder.configure(track.videoConfig);
  }

  private notify(): void {
    const ws = this.waiters.splice(0, this.waiters.length);
    for (const w of ws) w();
  }

  private findSampleIndex(sourcePtsUs: number): number {
    const samples = this.track.samples;
    if (samples.length === 0) return -1;
    let lo = 0;
    let hi = samples.length - 1;
    let ans = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (samples[mid].ptsUs <= sourcePtsUs) {
        ans = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return ans;
  }

  private pumpThrough(targetIdx: number): void {
    // Feed up to 4 samples past targetIdx so hardware/SW decoders emit frames without flushing mid-GOP.
    const pumpLimit = Math.min(this.track.samples.length, targetIdx + 4);
    while (this.nextSampleIdx < pumpLimit) {
      const s = this.track.samples[this.nextSampleIdx++];
      this.decoder.decode(
        new EncodedVideoChunk({
          type: s.isKey ? 'key' : 'delta',
          timestamp: s.ptsUs,
          duration: s.durationUs,
          data: s.data,
        }),
      );
    }
    if (this.nextSampleIdx >= this.track.samples.length && !this.flushed) {
      this.flushed = true;
      void this.decoder.flush().then(() => this.notify());
    }
  }

  async frameAtPts(sourcePtsUs: number): Promise<VideoFrame | null> {
    if (this.error) throw this.error;
    const targetIdx = this.findSampleIndex(sourcePtsUs);
    if (targetIdx < 0) return null;

    if (targetIdx === this.currentSampleIdx && this.currentFrame) {
      return this.currentFrame.clone();
    }

    // If target jumped backwards or skipped far ahead, reset and seek from nearest keyframe
    if (targetIdx < this.currentSampleIdx || targetIdx > this.nextSampleIdx + 12) {
      let keyIdx = targetIdx;
      while (keyIdx > 0 && !this.track.samples[keyIdx].isKey) {
        keyIdx--;
      }
      this.decoder.reset();
      this.decoder.configure(this.track.videoConfig);
      for (const f of this.decodedBuffer) f.close();
      this.decodedBuffer.length = 0;
      this.currentFrame?.close();
      this.currentFrame = null;
      this.currentSampleIdx = -1;
      this.nextSampleIdx = keyIdx;
      this.flushed = false;
    }

    const targetPts = this.track.samples[targetIdx].ptsUs;

    while (true) {
      if (this.error) throw this.error;

      while (this.decodedBuffer.length > 0) {
        const f = this.decodedBuffer.shift()!;
        this.currentFrame?.close();
        this.currentFrame = f;
        if (f.timestamp >= targetPts - 2000) {
          this.currentSampleIdx = targetIdx;
          return f.clone();
        }
      }

      if (this.flushed && this.decoder.decodeQueueSize === 0 && this.decodedBuffer.length === 0) {
        break;
      }

      this.pumpThrough(targetIdx);
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
      });
    }

    return this.currentFrame ? this.currentFrame.clone() : null;
  }

  close(): void {
    this.currentFrame?.close();
    this.currentFrame = null;
    for (const f of this.decodedBuffer) f.close();
    this.decodedBuffer.length = 0;
    try {
      this.decoder.close();
    } catch {
      // Ignore
    }
  }
}

self.onmessage = async (ev: MessageEvent<ExportWorkerRequest>) => {
  const msg = ev.data;
  if (msg.type !== 'export') return;

  const { timeline, assets, audioPcm, customLut, exportWidth, exportHeight, exportFps } = msg;
  const assetDecoders = new Map<string, ExportAssetDecoder>();

  try {
    const durationUs = getTimelineDurationUs(timeline);
    if (durationUs <= 0) {
      throw new Error('Timeline has zero duration');
    }

    const offscreen = new OffscreenCanvas(exportWidth, exportHeight);
    const compositor = await createGpuCompositor(offscreen);
    if (customLut) {
      compositor.setCustomLut(customLut);
    }

    let audioCodecChoice: { webCodec: string; muxerCodec: 'aac' | 'opus' } | null = null;
    if (audioPcm && typeof AudioEncoder !== 'undefined') {
      for (const candidate of [
        { webCodec: 'mp4a.40.2', muxerCodec: 'aac' as const },
        { webCodec: 'opus', muxerCodec: 'opus' as const },
      ]) {
        try {
          const sup = await AudioEncoder.isConfigSupported({
            codec: candidate.webCodec,
            numberOfChannels: 2,
            sampleRate: 48000,
            bitrate: 192_000,
          });
          if (sup.supported) {
            audioCodecChoice = candidate;
            break;
          }
        } catch {
          // Try next
        }
      }
    }

    const muxer = new Muxer({
      target: new ArrayBufferTarget(),
      video: {
        codec: 'avc',
        width: exportWidth,
        height: exportHeight,
        frameRate: exportFps,
      },
      ...(audioCodecChoice
        ? {
            audio: {
              codec: audioCodecChoice.muxerCodec,
              numberOfChannels: 2,
              sampleRate: 48000,
            },
          }
        : {}),
      fastStart: 'in-memory',
    });

    const candidateCodecs = ['avc1.64002a', 'avc1.4d002a', 'avc1.42002a', 'avc1.42001f'];
    let encoderCodec = candidateCodecs[0];
    for (const c of candidateCodecs) {
      const sup = await VideoEncoder.isConfigSupported({
        codec: c,
        width: exportWidth,
        height: exportHeight,
        bitrate: 10_000_000,
        framerate: exportFps,
      });
      if (sup.supported) {
        encoderCodec = c;
        break;
      }
    }

    let encodeError: Error | null = null;
    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => {
        encodeError = err instanceof Error ? err : new Error(String(err));
      },
    });
    videoEncoder.configure({
      codec: encoderCodec,
      width: exportWidth,
      height: exportHeight,
      bitrate: 10_000_000,
      framerate: exportFps,
    });

    const frameStepUs = Math.round(1_000_000 / exportFps);
    const totalFrames = Math.max(1, Math.floor(durationUs / frameStepUs));

    for (let idx = 0; idx < totalFrames; idx++) {
      if (encodeError) throw encodeError;
      const ptsUs = idx * frameStepUs;
      const evalState = evaluateTimelineAt(timeline, ptsUs);

      const layers: LayerRenderInput[] = [];
      for (const layerEval of evalState.visualLayers) {
        const assetTrack = assets[layerEval.clip.assetId];
        if (!assetTrack) continue;

        const key = `${layerEval.trackId}:${layerEval.clip.assetId}`;
        let dec = assetDecoders.get(key);
        if (!dec) {
          dec = new ExportAssetDecoder(assetTrack);
          assetDecoders.set(key, dec);
        }
        const frame = await dec.frameAtPts(layerEval.sourcePtsUs);
        if (frame) {
          layers.push({
            frame,
            lutIntensity: layerEval.lutIntensity,
            colorGrade: layerEval.colorGrade,
            faceRetouch: layerEval.faceRetouch,
            hsl: layerEval.hsl,
            chromaKey: layerEval.chromaKey,
            autoCutout: layerEval.autoCutout,
            videoEffect: layerEval.videoEffect,
            mask: layerEval.mask,
            blendMode: layerEval.blendMode,
            glitchStrength: layerEval.transitionType === 'glitch' ? 1.0 : 0.0,
            timeSec: ptsUs / 1_000_000,
            scale: layerEval.scale,
            posX: layerEval.posX,
            posY: layerEval.posY,
            rotationDeg: layerEval.rotationDeg,
            opacity: layerEval.opacity,
          });
        }
      }

      compositor.renderLayers(layers, evalState.textLayers, evalState.stickerLayers, ptsUs / 1_000_000);

      const outFrame = new VideoFrame(offscreen, { timestamp: ptsUs });
      videoEncoder.encode(outFrame, { keyFrame: idx % 30 === 0 });
      outFrame.close();

      while (videoEncoder.encodeQueueSize > 12) {
        await new Promise((r) => setTimeout(r, 1));
      }

      if ((idx + 1) % 10 === 0 || idx + 1 === totalFrames) {
        self.postMessage({
          type: 'progress',
          progress: (idx + 1) / totalFrames,
          backend: compositor.backend,
        });
      }
    }

    for (const dec of assetDecoders.values()) dec.close();
    assetDecoders.clear();

    if (encodeError) throw encodeError;
    await videoEncoder.flush();
    videoEncoder.close();

    if (audioPcm && audioCodecChoice) {
      const audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (err) => {
          encodeError = err instanceof Error ? err : new Error(String(err));
        },
      });
      audioEncoder.configure({
        codec: audioCodecChoice.webCodec,
        numberOfChannels: 2,
        sampleRate: 48000,
        bitrate: 192_000,
      });

      const targetSamples = Math.min(
        audioPcm.left.length,
        Math.round((durationUs * 48000) / 1_000_000),
      );
      const chunkSamples = 1024;
      const ceiling = 0.89125; // -1.0 dBTP True-Peak limit
      for (let offset = 0; offset < targetSamples; offset += chunkSamples) {
        const count = Math.min(chunkSamples, targetSamples - offset);
        const timestampUs = Math.round((offset * 1_000_000) / 48000);
        const gain = evaluateTimelineAt(timeline, timestampUs).audioVolume;
        const planar = new Float32Array(count * 2);
        for (let i = 0; i < count; i++) {
          planar[i] = Math.max(-ceiling, Math.min(ceiling, audioPcm.left[offset + i] * gain));
          planar[count + i] = Math.max(-ceiling, Math.min(ceiling, audioPcm.right[offset + i] * gain));
        }
        const ad = new AudioData({
          format: 'f32-planar',
          sampleRate: 48000,
          numberOfFrames: count,
          numberOfChannels: 2,
          timestamp: timestampUs,
          data: planar,
        });
        audioEncoder.encode(ad);
        ad.close();
      }
      await audioEncoder.flush();
      audioEncoder.close();
      if (encodeError) throw encodeError;
    }

    compositor.destroy();
    muxer.finalize();

    const buffer = muxer.target.buffer;
    self.postMessage(
      {
        type: 'done',
        buffer,
        backend: compositor.backend,
        audioCodec: audioCodecChoice?.muxerCodec ?? 'none',
      },
      [buffer],
    );
  } catch (err) {
    for (const dec of assetDecoders.values()) dec.close();
    self.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
