// JSI / Native Engine Bridge & Phase 0 Mobile PoC Timeline Builder.
// Uses integer 64-bit microsecond timestamps matching engine/core & @editgo/schema.

export type DeviceTier = 'LOW' | 'MID' | 'HIGH' | 'ULTRA';
export type MobileLayoutMode = 'mobile_portrait' | 'tablet_landscape';

export interface JsiEvaluatedLayer {
  trackId: string;
  clipId: string;
  assetId: string;
  trackKind: number;
  sourcePtsUs: number;
  posX: number;
  posY: number;
  scale: number;
  rotationDeg: number;
  opacity: number;
  volume: number;
  primaryLutId: string;
  primaryLutIntensity: number;
}

export interface JsiEngineHost {
  loadJson(jsonStr: string, strictBundleUris?: boolean): boolean;
  applyDslJson(dslJsonStr: string): { ok: boolean; error?: string; revision: number };
  evaluateFrame(ptsUs: number): { timelinePtsUs: number; layers: JsiEvaluatedLayer[] };
  undo(): boolean;
  redo(): boolean;
  getRevision(): number;
  getDurationUs(): number;
  exportJson(pretty?: boolean): string;
}

export function classifyDeviceTier(ramGb: number, platform: 'android' | 'ios'): {
  tier: DeviceTier;
  previewHeight: number;
  maxDecoders: number;
} {
  const maxDecoders = platform === 'ios' ? 4 : 3;
  if (ramGb <= 4) return { tier: 'LOW', previewHeight: 540, maxDecoders: Math.min(2, maxDecoders) };
  if (ramGb <= 6) return { tier: 'MID', previewHeight: 720, maxDecoders };
  if (ramGb <= 10) return { tier: 'HIGH', previewHeight: 1080, maxDecoders };
  return { tier: 'ULTRA', previewHeight: 2160, maxDecoders: platform === 'ios' ? 4 : 4 };
}

export function resolveMobileLayoutMode(widthPx: number, heightPx: number): MobileLayoutMode {
  return widthPx >= 900 && widthPx > heightPx ? 'tablet_landscape' : 'mobile_portrait';
}

export interface DecoderWindowClip {
  clipId: string;
  assetId: string;
  startUs: number;
  durationUs: number;
}

/**
 * Pure TypeScript reference model of the Mobile Active Hardware Decoder Pool.
 * Mirrors apps/mobile/android/.../DecoderPool.kt and iOS EditGoMetalRenderer.
 */
export function selectActiveDecoderClips(
  clips: DecoderWindowClip[],
  playheadUs: number,
  platform: 'android' | 'ios',
): {
  activeClips: DecoderWindowClip[];
  evictedClipIds: string[];
  requiresPreFlatten: boolean;
} {
  const cap = platform === 'ios' ? 4 : 3;
  const winStart = playheadUs - 1_500_000;
  const winEnd = playheadUs + 3_000_000;

  const overlappingAtPlayhead = clips.filter(
    (c) => playheadUs >= c.startUs && playheadUs < c.startUs + c.durationUs,
  );
  const inWindow = clips.filter(
    (c) => c.startUs + c.durationUs >= winStart && c.startUs <= winEnd,
  );

  // Prioritize clips nearest the playhead
  const sorted = [...inWindow].sort(
    (a, b) =>
      Math.abs(a.startUs + a.durationUs * 0.5 - playheadUs) -
      Math.abs(b.startUs + b.durationUs * 0.5 - playheadUs),
  );

  const activeClips = sorted.slice(0, cap);
  const activeSet = new Set(activeClips.map((c) => c.clipId));
  const evictedClipIds = clips.filter((c) => !activeSet.has(c.clipId)).map((c) => c.clipId);

  return {
    activeClips,
    evictedClipIds,
    requiresPreFlatten: overlappingAtPlayhead.length > cap,
  };
}

/**
 * Builds the canonical Phase 0 Mobile PoC Timeline JSON:
 * 2x 4K VFR clips + 1x PIP overlay + 1x AAC music track + Warm Cinema LUT.
 */
export function createPhase0MobilePocTimeline() {
  return {
    schemaVersion: '1.0.0',
    projectId: 'proj_mobile_phase0_poc',
    revision: 1,
    title: 'Mobile Phase 0 PoC (2x VFR + PIP + AAC + LUT)',
    canvas: {
      width: 1080,
      height: 1920,
      fps: 60,
      colorSpace: 'rec709',
      background: { type: 'blur', intensity: 0.6 },
    },
    assets: {
      asset_vfr1: {
        type: 'video',
        sourceUri: 'media/vfr_cam_01.mp4',
        proxyUri: 'proxies/vfr_cam_01_720p.mp4',
        sha256: 'phase0_vfr_01',
        durationUs: 5_000_000,
        width: 3840,
        height: 2160,
        rotationDeg: 90,
        isVfr: true,
        colorTransfer: 'rec709',
      },
      asset_vfr2: {
        type: 'video',
        sourceUri: 'media/vfr_cam_02.mp4',
        proxyUri: 'proxies/vfr_cam_02_720p.mp4',
        sha256: 'phase0_vfr_02',
        durationUs: 5_000_000,
        width: 3840,
        height: 2160,
        rotationDeg: 0,
        isVfr: true,
        colorTransfer: 'rec709',
      },
      asset_pip1: {
        type: 'video',
        sourceUri: 'media/pip_overlay.mp4',
        proxyUri: 'proxies/pip_overlay_720p.mp4',
        sha256: 'phase0_pip_01',
        durationUs: 6_000_000,
        width: 1080,
        height: 1920,
        rotationDeg: 0,
        isVfr: false,
        colorTransfer: 'rec709',
      },
      asset_aac1: {
        type: 'audio',
        sourceUri: 'audio/music_bed.m4a',
        sha256: 'phase0_aac_01',
        durationUs: 10_000_000,
      },
    },
    tracks: [
      {
        id: 'trk_main',
        kind: 'video',
        isMagnetic: true,
        clips: [
          {
            id: 'clip_01',
            assetId: 'asset_vfr1',
            startUs: 0,
            durationUs: 5_000_000,
            sourceInUs: 0,
            sourceOutUs: 5_000_000,
            effects: [{ type: 'lut', id: 'warm_cinema_01', intensity: 0.75 }],
            keyframes: {},
          },
          {
            id: 'clip_02',
            assetId: 'asset_vfr2',
            startUs: 5_000_000,
            durationUs: 5_000_000,
            sourceInUs: 0,
            sourceOutUs: 5_000_000,
            effects: [{ type: 'lut', id: 'warm_cinema_01', intensity: 0.75 }],
            keyframes: {},
          },
        ],
      },
      {
        id: 'trk_pip1',
        kind: 'overlay',
        isMagnetic: false,
        clips: [
          {
            id: 'pip_01',
            assetId: 'asset_pip1',
            startUs: 1_500_000,
            durationUs: 6_000_000,
            sourceInUs: 0,
            sourceOutUs: 6_000_000,
            effects: [],
            keyframes: {
              scale: [{ timeUs: 0, value: 0.35 }],
              posX: [{ timeUs: 0, value: 0.55 }],
              posY: [{ timeUs: 0, value: -0.5 }],
            },
          },
        ],
      },
      {
        id: 'trk_aud1',
        kind: 'audio',
        isMagnetic: false,
        clips: [
          {
            id: 'aud_01',
            assetId: 'asset_aac1',
            startUs: 0,
            durationUs: 10_000_000,
            sourceInUs: 0,
            sourceOutUs: 10_000_000,
            effects: [],
            keyframes: {},
          },
        ],
      },
    ],
    reviewMarkers: [],
  };
}

export function getJsiEngineHost(): JsiEngineHost | null {
  const g = globalThis as unknown as { __EditGoEngine?: JsiEngineHost };
  return g.__EditGoEngine ?? null;
}

