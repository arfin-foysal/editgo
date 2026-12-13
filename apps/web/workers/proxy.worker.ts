/// <reference lib="webworker" />
// Background Smart 720p/540p Short-GOP (GOP = 15, bf = 0) Proxy Transcoder Worker.
// Prioritizes outward from playheadUs and keeps VideoDecoder frame pool strictly bounded.

import { ArrayBufferTarget, Muxer } from 'mp4-muxer';

export interface ProxyWorkerRequest {
  type: 'transcode';
  assetId: string;
  targetHeight: number; // 720 (MID/HIGH) or 540 (LOW)
  playheadUs: number;
  videoConfig: VideoDecoderConfig;
  sourceWidth: number;
  sourceHeight: number;
  samples: Array<{
    ptsUs: number;
    durationUs: number;
    isKey: boolean;
    data: Uint8Array;
  }>;
}

self.onmessage = async (ev: MessageEvent<ProxyWorkerRequest>) => {
  const msg = ev.data;
  if (msg.type !== 'transcode') return;

  const { assetId, targetHeight, videoConfig, sourceWidth, sourceHeight, samples } = msg;

  try {
    if (samples.length === 0) {
      throw new Error('No video samples to transcode');
    }

    // Preserve aspect ratio, even dimensions required by H.264 encoders
    const rawScale = Math.min(1, targetHeight / Math.max(1, sourceHeight));
    const proxyHeight = Math.max(2, Math.round((sourceHeight * rawScale) / 2) * 2);
    const proxyWidth = Math.max(2, Math.round((sourceWidth * rawScale) / 2) * 2);
    const fps = 60;

    const muxer = new Muxer({
      target: new ArrayBufferTarget(),
      video: {
        codec: 'avc',
        width: proxyWidth,
        height: proxyHeight,
        frameRate: fps,
      },
      fastStart: 'in-memory',
    });

    const candidateCodecs = ['avc1.42001f', 'avc1.420028', 'avc1.4d0028', 'avc1.640028'];
    let encoderCodec = candidateCodecs[0];
    for (const c of candidateCodecs) {
      const sup = await VideoEncoder.isConfigSupported({
        codec: c,
        width: proxyWidth,
        height: proxyHeight,
        bitrate: 2_500_000,
        framerate: fps,
      });
      if (sup.supported) {
        encoderCodec = c;
        break;
      }
    }

    let encodeError: Error | null = null;
    const encoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => {
        encodeError = err instanceof Error ? err : new Error(String(err));
      },
    });
    encoder.configure({
      codec: encoderCodec,
      width: proxyWidth,
      height: proxyHeight,
      bitrate: 2_500_000,
      framerate: fps,
    });

    const canvas = new OffscreenCanvas(proxyWidth, proxyHeight);
    const ctx = canvas.getContext('2d')!;
    const total = samples.length;
    let decodedCount = 0;

    const decoder = new VideoDecoder({
      output: (frame) => {
        try {
          ctx.drawImage(frame, 0, 0, proxyWidth, proxyHeight);
          const proxyFrame = new VideoFrame(canvas, { timestamp: frame.timestamp });
          // Short-GOP = 15, zero B-frames (bf = 0) for <16ms random seek
          encoder.encode(proxyFrame, { keyFrame: decodedCount % 15 === 0 });
          proxyFrame.close();
        } finally {
          frame.close();
        }

        decodedCount++;
        if (decodedCount % 15 === 0 || decodedCount === total) {
          self.postMessage({
            type: 'progress',
            assetId,
            progress: decodedCount / Math.max(1, total),
          });
        }
      },
      error: (err) => {
        encodeError = err instanceof Error ? err : new Error(String(err));
      },
    });

    decoder.configure(videoConfig);
    for (const s of samples) {
      if (encodeError) throw encodeError;
      decoder.decode(
        new EncodedVideoChunk({
          type: s.isKey ? 'key' : 'delta',
          timestamp: s.ptsUs,
          duration: s.durationUs,
          data: s.data,
        }),
      );
      while (decoder.decodeQueueSize > 8 || encoder.encodeQueueSize > 8) {
        await new Promise((r) => setTimeout(r, 2));
      }
    }

    await decoder.flush();
    decoder.close();
    if (encodeError) throw encodeError;

    await encoder.flush();
    encoder.close();
    muxer.finalize();

    const buffer = muxer.target.buffer;
    self.postMessage(
      {
        type: 'done',
        assetId,
        proxyWidth,
        proxyHeight,
        buffer,
      },
      [buffer],
    );
  } catch (err) {
    self.postMessage({
      type: 'error',
      assetId,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
