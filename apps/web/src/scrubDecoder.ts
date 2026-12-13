import type { DemuxedMp4Track } from './mp4Demuxer';

// Persistent pooled VideoDecoder wrapper keyed per asset/track role.
// Supports Two-Stage Scrubbing (instant keyframe seek vs exact frame refine).
export class TrackScrubDecoder {
  private decoder: VideoDecoder | null = null;
  private configKey = '';
  private latestFrame: VideoFrame | null = null;
  private targetPtsUs = 0;

  configure(track: DemuxedMp4Track): void {
    const key = `${track.videoConfig.codec}:${track.width}x${track.height}:${track.samples.length}`;
    if (this.decoder && this.decoder.state !== 'closed' && this.configKey === key) {
      return;
    }
    this.dispose();
    this.configKey = key;
    this.decoder = new VideoDecoder({
      output: (frame) => {
        if (frame.timestamp >= this.targetPtsUs - 2000 || !this.latestFrame) {
          this.latestFrame?.close();
          this.latestFrame = frame;
        } else {
          frame.close();
        }
      },
      error: () => {
        // Ignore transient decode reset errors
      },
    });
    this.decoder.configure(track.videoConfig);
  }

  async decodeAt(
    track: DemuxedMp4Track,
    sourcePtsUs: number,
    keyframeOnly = false,
  ): Promise<VideoFrame | null> {
    if (track.samples.length === 0) return null;
    this.configure(track);
    const dec = this.decoder!;

    let targetIdx = 0;
    for (let i = 0; i < track.samples.length; i++) {
      if (track.samples[i].ptsUs <= sourcePtsUs) {
        targetIdx = i;
      } else {
        break;
      }
    }
    let keyIdx = targetIdx;
    while (keyIdx > 0 && !track.samples[keyIdx].isKey) {
      keyIdx--;
    }

    const endIdx = keyframeOnly ? keyIdx : targetIdx;
    this.latestFrame?.close();
    this.latestFrame = null;
    this.targetPtsUs = track.samples[endIdx].ptsUs;

    for (let i = keyIdx; i <= endIdx; i++) {
      const s = track.samples[i];
      dec.decode(
        new EncodedVideoChunk({
          type: s.isKey ? 'key' : 'delta',
          timestamp: s.ptsUs,
          duration: s.durationUs,
          data: s.data,
        }),
      );
    }
    await dec.flush();
    const out = this.latestFrame;
    this.latestFrame = null;
    return out;
  }

  dispose(): void {
    this.latestFrame?.close();
    this.latestFrame = null;
    if (this.decoder && this.decoder.state !== 'closed') {
      try {
        this.decoder.close();
      } catch {
        // Ignore
      }
    }
    this.decoder = null;
    this.configKey = '';
  }
}

// Active Decoder Pool keyed by assetId + role (main / overlay)
export class ScrubDecoderPool {
  private pool = new Map<string, TrackScrubDecoder>();

  get(key: string): TrackScrubDecoder {
    let dec = this.pool.get(key);
    if (!dec) {
      dec = new TrackScrubDecoder();
      this.pool.set(key, dec);
    }
    return dec;
  }

  disposeAll(): void {
    for (const dec of this.pool.values()) {
      dec.dispose();
    }
    this.pool.clear();
  }
}
