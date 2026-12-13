import { createFile, DataStream, Endianness, type Movie, type Sample, type Track } from 'mp4box';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';

export interface DemuxedMp4Track {
  videoConfig: VideoDecoderConfig;
  width: number;
  height: number;
  durationUs: number;
  isVfr: boolean;
  samples: Array<{
    ptsUs: number;
    durationUs: number;
    isKey: boolean;
    data: Uint8Array;
  }>;
}

function extractVideoDescription(mp4File: ReturnType<typeof createFile>, trackId: number): Uint8Array | undefined {
  const trak = mp4File.moov?.traks?.find((t) => t.tkhd?.track_id === trackId);
  const entries = trak?.mdia?.minf?.stbl?.stsd?.entries ?? [];
  for (const entry of entries) {
    const box = (entry as unknown as { avcC?: unknown; hvcC?: unknown; vpcC?: unknown; av1C?: unknown }).avcC ??
      (entry as unknown as { hvcC?: unknown }).hvcC ??
      (entry as unknown as { vpcC?: unknown }).vpcC ??
      (entry as unknown as { av1C?: unknown }).av1C;
    if (box && typeof (box as { write: (s: DataStream) => void }).write === 'function') {
      const stream = new DataStream(undefined, 0, Endianness.BIG_ENDIAN);
      (box as { write: (s: DataStream) => void }).write(stream);
      return new Uint8Array(stream.buffer, 8);
    }
  }
  return undefined;
}

export async function demuxMp4(buffer: ArrayBuffer): Promise<DemuxedMp4Track> {
  return new Promise((resolve, reject) => {
    const mp4File = createFile();
    let videoTrack: Track | null = null;
    let videoConfig: VideoDecoderConfig | null = null;
    const collected: DemuxedMp4Track['samples'] = [];

    mp4File.onError = (_mod, msg) => reject(new Error(`MP4Box error: ${msg}`));

    mp4File.onReady = (info: Movie) => {
      videoTrack = info.videoTracks[0] ?? null;
      if (!videoTrack) {
        reject(new Error('No video track found in MP4 file'));
        return;
      }

      const description = extractVideoDescription(mp4File, videoTrack.id);
      videoConfig = {
        codec: videoTrack.codec,
        codedWidth: videoTrack.video?.width ?? 1920,
        codedHeight: videoTrack.video?.height ?? 1080,
        ...(description ? { description } : {}),
      };

      mp4File.setExtractionOptions(videoTrack.id, undefined, {
        nbSamples: Math.max(1, videoTrack.nb_samples || 10000),
      });
      mp4File.start();
    };

    mp4File.onSamples = (id: number, _user: unknown, samples: Sample[]) => {
      if (!videoTrack || id !== videoTrack.id) return;
      for (const s of samples) {
        if (!s.data) continue;
        const ptsUs = Math.round((s.cts * 1_000_000) / s.timescale);
        const durationUs = Math.round((s.duration * 1_000_000) / s.timescale);
        collected.push({
          ptsUs,
          durationUs,
          isKey: s.is_sync,
          data: new Uint8Array(s.data),
        });
      }
    };

    const mp4Buffer = buffer.slice(0) as ArrayBuffer & { fileStart: number };
    mp4Buffer.fileStart = 0;
    mp4File.appendBuffer(mp4Buffer, true);
    mp4File.flush();

    const foundTrack = videoTrack as Track | null;
    const foundConfig = videoConfig as VideoDecoderConfig | null;
    if (!foundTrack || !foundConfig || collected.length === 0) {
      reject(new Error('MP4 demux produced no video samples'));
      return;
    }

    // Detect VFR via frame duration variance > 5%
    const durs = collected.map((s) => s.durationUs).filter((d) => d > 0);
    const minDur = Math.min(...durs);
    const maxDur = Math.max(...durs);
    const isVfr = minDur > 0 && (maxDur - minDur) / minDur > 0.05;

    const last = collected[collected.length - 1];
    const durationUs = Math.max(
      Math.round((foundTrack.duration * 1_000_000) / foundTrack.timescale),
      last.ptsUs + last.durationUs,
    );

    resolve({
      videoConfig: foundConfig,
      width: foundTrack.video?.width ?? 1920,
      height: foundTrack.video?.height ?? 1080,
      durationUs,
      isVfr,
      samples: collected,
    });
  });
}

// Generates a real short-GOP (GOP=15, bf=0) 1280x720 60fps 3-second H.264 MP4 via WebCodecs
// so Phase 0 scrubbing/WebGPU LUT/Worker export can be tested immediately without external files.
export async function generateSyntheticTestMp4(): Promise<Blob> {
  const width = 1280;
  const height = 720;
  const fps = 60;
  const totalFrames = fps * 3; // 3.0s

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width, height, frameRate: fps },
    fastStart: 'in-memory',
  });

  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      throw err;
    },
  });

  const candidateCodecs = ['avc1.420028', 'avc1.4d0028', 'avc1.640028'];
  let chosenCodec = candidateCodecs[0];
  for (const c of candidateCodecs) {
    const sup = await VideoEncoder.isConfigSupported({
      codec: c,
      width,
      height,
      bitrate: 4_000_000,
      framerate: fps,
    });
    if (sup.supported) {
      chosenCodec = c;
      break;
    }
  }

  encoder.configure({
    codec: chosenCodec,
    width,
    height,
    bitrate: 4_000_000,
    framerate: fps,
  });

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d')!;

  for (let i = 0; i < totalFrames; i++) {
    const t = i / fps;
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, `hsl(${(t * 90) % 360}, 70%, 35%)`);
    grad.addColorStop(1, `hsl(${(t * 90 + 140) % 360}, 75%, 22%)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Moving subject orb + timecode bar to visually verify 60fps smoothness & LUT grading
    const cx = width * 0.5 + Math.cos(t * 2.4) * 320;
    const cy = height * 0.5 + Math.sin(t * 3.1) * 140;
    ctx.fillStyle = '#f6d365';
    ctx.beginPath();
    ctx.arc(cx, cy, 82, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(10, 14, 24, 0.72)';
    ctx.fillRect(48, 48, 420, 92);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px monospace';
    ctx.fillText(`EDITGO 60FPS  ${t.toFixed(2)}s`, 72, 106);

    const timestampUs = Math.round((i * 1_000_000) / fps);
    const frame = new VideoFrame(canvas, { timestamp: timestampUs });
    encoder.encode(frame, { keyFrame: i % 15 === 0 }); // Short-GOP = 15, bf = 0
    frame.close();
  }

  await encoder.flush();
  encoder.close();
  muxer.finalize();

  return new Blob([muxer.target.buffer], { type: 'video/mp4' });
}

// Generates a secondary PIP overlay clip (short-GOP 640x360 60fps H.264) for multi-track Phase 0 testing.
export async function generateSyntheticPipMp4(): Promise<Blob> {
  const width = 640;
  const height = 360;
  const fps = 60;
  const totalFrames = fps * 3;

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width, height, frameRate: fps },
    fastStart: 'in-memory',
  });

  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      throw err;
    },
  });

  const candidateCodecs = ['avc1.42001f', 'avc1.4d001f', 'avc1.64001f'];
  let chosenCodec = candidateCodecs[0];
  for (const c of candidateCodecs) {
    const sup = await VideoEncoder.isConfigSupported({
      codec: c,
      width,
      height,
      bitrate: 1_500_000,
      framerate: fps,
    });
    if (sup.supported) {
      chosenCodec = c;
      break;
    }
  }

  encoder.configure({
    codec: chosenCodec,
    width,
    height,
    bitrate: 1_500_000,
    framerate: fps,
  });

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d')!;

  for (let i = 0; i < totalFrames; i++) {
    const t = i / fps;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, width - 8, height - 8);

    // Animated waveform bars simulating PIP facecam/reactive overlay
    for (let b = 0; b < 12; b++) {
      const h = 40 + Math.abs(Math.sin(t * 5 + b * 0.7)) * 160;
      ctx.fillStyle = b % 2 === 0 ? '#38bdf8' : '#818cf8';
      ctx.fillRect(60 + b * 44, height * 0.5 - h * 0.5, 28, h);
    }

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 26px monospace';
    ctx.fillText(`PIP CAM  ${t.toFixed(2)}s`, 24, 44);

    const timestampUs = Math.round((i * 1_000_000) / fps);
    const frame = new VideoFrame(canvas, { timestamp: timestampUs });
    encoder.encode(frame, { keyFrame: i % 15 === 0 });
    frame.close();
  }

  await encoder.flush();
  encoder.close();
  muxer.finalize();
  return new Blob([muxer.target.buffer], { type: 'video/mp4' });
}
