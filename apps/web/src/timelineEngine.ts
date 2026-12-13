import { validateDslBatch, validateTimeline } from '@editgo/schema';

export type EasingKind = 'linear' | 'ease_in' | 'ease_out' | 'ease_in_out' | 'cubic_bezier';
export type MaskShape = 'none' | 'circle' | 'rect' | 'linear';
export type BlendMode = 'normal' | 'overlay' | 'multiply' | 'screen' | 'soft_light';
export type TransitionKind = 'dissolve' | 'whip_pan' | 'zoom' | 'glitch';
export type VideoEffectKind = 'none' | 'vhs' | 'shake' | 'chromatic' | 'bokeh_blur' | 'light_leak';
export type SpeedCurvePreset = 'normal' | 'montage' | 'hero' | 'bullet' | 'jump_cut' | 'flash_in';

export interface VideoEffectSpec {
  type: VideoEffectKind;
  intensity: number; // [0..1]
}

export interface AutoCutoutSpec {
  enabled: boolean;
  softness: number; // [0.02..0.4]
  outlineWidth: number; // [0..0.04]
  outlineColor: string;
}

export interface SpeedCurveNode {
  u: number; // [0..1] normalized clip progress
  speed: number; // [0.25..4.0]
}

export interface StickerSpec {
  emoji: string;
  label: string;
  size: number;
}
export type HslChannel =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'cyan'
  | 'blue'
  | 'purple'
  | 'magenta';

export const HSL_CHANNELS: readonly HslChannel[] = [
  'red',
  'orange',
  'yellow',
  'green',
  'cyan',
  'blue',
  'purple',
  'magenta',
] as const;

export interface HslChannelShift {
  hue: number; // [-0.5..0.5] mapped to [-30..+30 deg]
  sat: number; // [-1..1]
  lum: number; // [-1..1]
}

export type HslGradingMap = Record<HslChannel, HslChannelShift>;

export interface ChromaKeySpec {
  enabled: boolean;
  keyColor: [number, number, number]; // normalized RGB, default green [0.05, 0.72, 0.22]
  tolerance: number; // [0.02..0.6]
  spill: number;     // [0..1]
}

export interface KeyframeNode {
  timeUs: number;
  value: number;
  easing?: {
    type: EasingKind;
    cp1?: [number, number];
    cp2?: [number, number];
  };
}

export interface ColorGradeSpec {
  exposure: number;    // [-1..1]
  contrast: number;    // [0.5..1.5]
  temperature: number; // [-1..1]
  saturation: number;  // [0..2]
  vignette: number;    // [0..1]
}

export interface MaskSpec {
  shape: MaskShape;
  feather: number; // [0..0.5]
  invert: boolean;
}

export interface TextOverlaySpec {
  text: string;
  fontSize: number;
  color: string;
  strokeColor: string;
  pillBg: string;
}

export interface EffectSpec {
  type: 'lut' | 'color';
  id: string;
  intensity: number;
}

export interface TransitionSpec {
  id: string;
  betweenClipIds: [string, string];
  type: TransitionKind;
  durationUs: number;
}

export interface ClipSpec {
  id: string;
  assetId: string;
  startUs: number;
  durationUs: number;
  sourceInUs: number;
  sourceOutUs: number;
  speed: number;
  speedCurvePreset?: SpeedCurvePreset;
  speedCurve?: SpeedCurveNode[];
  freezePtsUs?: number;
  reverse?: boolean;
  blendMode?: BlendMode;
  colorGrade?: ColorGradeSpec;
  faceRetouch?: number; // [0..1]
  hsl?: Partial<HslGradingMap>;
  chromaKey?: ChromaKeySpec;
  autoCutout?: AutoCutoutSpec;
  videoEffect?: VideoEffectSpec;
  mask?: MaskSpec;
  textStyle?: TextOverlaySpec;
  stickerStyle?: StickerSpec;
  effects: EffectSpec[];
  keyframes: Record<string, KeyframeNode[]>;
}

export interface TrackSpec {
  id: string;
  kind: 'video' | 'overlay' | 'adjustment' | 'text' | 'sticker' | 'audio';
  isMagnetic: boolean;
  clips: ClipSpec[];
  transitions?: TransitionSpec[];
}

export interface AssetSpec {
  type: 'video' | 'audio' | 'image';
  sourceUri: string;
  proxyUri?: string;
  sha256: string;
  durationUs: number;
  width: number;
  height: number;
  rotationDeg: number;
  isVfr: boolean;
  colorTransfer: string;
}

export interface ReviewMarkerSpec {
  id: string;
  timeUs: number;
  author?: string;
  comment: string;
  resolved?: boolean;
  createdAt?: string;
}

export interface TimelineDoc {
  schemaVersion: '1.0.0';
  projectId: string;
  revision: number;
  title: string;
  canvas: {
    width: number;
    height: number;
    fps: number;
    colorSpace: string;
    background: { type: string; intensity: number };
  };
  assets: Record<string, AssetSpec>;
  tracks: TrackSpec[];
  beatMarkersUs?: number[];
  reviewMarkers?: ReviewMarkerSpec[];
}

export const DEFAULT_COLOR_GRADE: ColorGradeSpec = {
  exposure: 0,
  contrast: 1,
  temperature: 0,
  saturation: 1,
  vignette: 0,
};

export const DEFAULT_MASK: MaskSpec = {
  shape: 'none',
  feather: 0.08,
  invert: false,
};

export const DEFAULT_CHROMA_KEY: ChromaKeySpec = {
  enabled: false,
  keyColor: [0.05, 0.72, 0.22],
  tolerance: 0.24,
  spill: 0.5,
};

export const DEFAULT_AUTO_CUTOUT: AutoCutoutSpec = {
  enabled: false,
  softness: 0.14,
  outlineWidth: 0.014,
  outlineColor: '#fbbf24',
};

export const DEFAULT_VIDEO_EFFECT: VideoEffectSpec = {
  type: 'none',
  intensity: 0.65,
};

export const SPEED_CURVE_PRESETS: Record<SpeedCurvePreset, SpeedCurveNode[]> = {
  normal: [
    { u: 0, speed: 1 },
    { u: 0.2, speed: 1 },
    { u: 0.4, speed: 1 },
    { u: 0.6, speed: 1 },
    { u: 0.8, speed: 1 },
    { u: 1, speed: 1 },
  ],
  montage: [
    { u: 0, speed: 2.4 },
    { u: 0.2, speed: 1.8 },
    { u: 0.4, speed: 0.6 },
    { u: 0.6, speed: 0.6 },
    { u: 0.8, speed: 2.0 },
    { u: 1, speed: 2.6 },
  ],
  hero: [
    { u: 0, speed: 2.2 },
    { u: 0.25, speed: 2.2 },
    { u: 0.45, speed: 0.4 },
    { u: 0.65, speed: 0.4 },
    { u: 0.85, speed: 2.0 },
    { u: 1, speed: 2.0 },
  ],
  bullet: [
    { u: 0, speed: 3.0 },
    { u: 0.2, speed: 0.5 },
    { u: 0.45, speed: 0.35 },
    { u: 0.7, speed: 0.5 },
    { u: 0.85, speed: 2.4 },
    { u: 1, speed: 3.0 },
  ],
  jump_cut: [
    { u: 0, speed: 0.8 },
    { u: 0.2, speed: 2.8 },
    { u: 0.4, speed: 0.8 },
    { u: 0.6, speed: 2.8 },
    { u: 0.8, speed: 0.8 },
    { u: 1, speed: 2.2 },
  ],
  flash_in: [
    { u: 0, speed: 3.2 },
    { u: 0.2, speed: 1.8 },
    { u: 0.4, speed: 1.0 },
    { u: 0.6, speed: 1.0 },
    { u: 0.8, speed: 1.0 },
    { u: 1, speed: 1.0 },
  ],
};

export function createEmptyHsl(): HslGradingMap {
  return {
    red: { hue: 0, sat: 0, lum: 0 },
    orange: { hue: 0, sat: 0, lum: 0 },
    yellow: { hue: 0, sat: 0, lum: 0 },
    green: { hue: 0, sat: 0, lum: 0 },
    cyan: { hue: 0, sat: 0, lum: 0 },
    blue: { hue: 0, sat: 0, lum: 0 },
    purple: { hue: 0, sat: 0, lum: 0 },
    magenta: { hue: 0, sat: 0, lum: 0 },
  };
}

export interface EvaluatedVisualLayer {
  trackId: string;
  kind: 'video' | 'overlay';
  clip: ClipSpec;
  sourcePtsUs: number;
  lutId: string;
  lutIntensity: number;
  colorGrade: ColorGradeSpec;
  faceRetouch: number;
  hsl: HslGradingMap;
  chromaKey: ChromaKeySpec;
  autoCutout: AutoCutoutSpec;
  videoEffect: VideoEffectSpec;
  mask: MaskSpec;
  blendMode: BlendMode;
  scale: number;
  posX: number;
  posY: number;
  rotationDeg: number;
  opacity: number;
  transitionType?: TransitionKind;
  transitionProgress?: number; // [0..1]
}

export interface EvaluatedTextLayer {
  clipId: string;
  style: TextOverlaySpec;
  posX: number;
  posY: number;
  scale: number;
  opacity: number;
}

export interface EvaluatedStickerLayer {
  clipId: string;
  style: StickerSpec;
  posX: number;
  posY: number;
  scale: number;
  rotationDeg: number;
  opacity: number;
}

export interface EvaluatedRenderState {
  timelinePtsUs: number;
  visualLayers: EvaluatedVisualLayer[];
  textLayers: EvaluatedTextLayer[];
  stickerLayers: EvaluatedStickerLayer[];
  audioVolume: number;
  lutIntensity: number;
}

export type AspectPreset = '16:9' | '9:16' | '1:1' | '4:3';

export const ASPECT_DIMENSIONS: Record<AspectPreset, { width: number; height: number }> = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
  '4:3': { width: 1440, height: 1080 },
};

export function createInitialTimeline(): TimelineDoc {
  return {
    schemaVersion: '1.0.0',
    projectId: 'proj_phase2_pro',
    revision: 1,
    title: 'EditGo Pro Studio',
    canvas: {
      width: 1920,
      height: 1080,
      fps: 60,
      colorSpace: 'rec709',
      background: { type: 'solid', intensity: 0 },
    },
    assets: {},
    tracks: [
      { id: 'trk_main', kind: 'video', isMagnetic: true, clips: [], transitions: [] },
      { id: 'trk_pip1', kind: 'overlay', isMagnetic: false, clips: [] },
      { id: 'trk_adj1', kind: 'adjustment', isMagnetic: false, clips: [] },
      { id: 'trk_txt1', kind: 'text', isMagnetic: false, clips: [] },
      { id: 'trk_stk1', kind: 'sticker', isMagnetic: false, clips: [] },
      { id: 'trk_aud1', kind: 'audio', isMagnetic: false, clips: [] },
    ],
    beatMarkersUs: [],
    reviewMarkers: [],
  };
}

export function getTimelineDurationUs(doc: TimelineDoc): number {
  let maxEnd = 0;
  for (const track of doc.tracks) {
    for (const clip of track.clips) {
      const end = clip.startUs + clip.durationUs;
      if (end > maxEnd) maxEnd = end;
    }
  }
  return maxEnd;
}

// Cubic Bezier solver matching C++20 `engine/core/src/evaluator.cpp` 1:1
function sampleBezier1D(p1: number, p2: number, t: number): number {
  const inv = 1 - t;
  return 3 * inv * inv * t * p1 + 3 * inv * t * t * p2 + t * t * t;
}

function sampleBezierDeriv1D(p1: number, p2: number, t: number): number {
  const inv = 1 - t;
  return 3 * inv * inv * p1 + 6 * inv * t * (p2 - p1) + 3 * t * t * (1 - p2);
}

function solveCubicBezierY(x1: number, y1: number, x2: number, y2: number, u: number): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  let lo = 0;
  let hi = 1;
  let t = u;
  for (let i = 0; i < 8; i++) {
    const err = sampleBezier1D(x1, x2, t) - u;
    if (Math.abs(err) < 1e-6) break;
    if (err < 0) lo = t;
    else hi = t;
    const dx = sampleBezierDeriv1D(x1, x2, t);
    if (Math.abs(dx) > 1e-6) {
      const next = t - err / dx;
      if (next > lo && next < hi) {
        t = next;
        continue;
      }
    }
    t = 0.5 * (lo + hi);
  }
  return sampleBezier1D(y1, y2, t);
}

export function evaluateEasing(easing: KeyframeNode['easing'], u: number): number {
  const c = Math.max(0, Math.min(1, u));
  switch (easing?.type ?? 'linear') {
    case 'linear':
      return c;
    case 'ease_in':
      return solveCubicBezierY(0.42, 0, 1, 1, c);
    case 'ease_out':
      return solveCubicBezierY(0, 0, 0.58, 1, c);
    case 'ease_in_out':
      return solveCubicBezierY(0.42, 0, 0.58, 1, c);
    case 'cubic_bezier': {
      const [cp1x, cp1y] = easing?.cp1 ?? [0.25, 0.1];
      const [cp2x, cp2y] = easing?.cp2 ?? [0.25, 1.0];
      return solveCubicBezierY(
        Math.max(0, Math.min(1, cp1x)),
        cp1y,
        Math.max(0, Math.min(1, cp2x)),
        cp2y,
        c,
      );
    }
  }
}

function evalKf(frames: KeyframeNode[] | undefined, localUs: number, fallback: number): number {
  if (!frames || frames.length === 0) return fallback;
  if (frames.length === 1 || localUs <= frames[0].timeUs) return frames[0].value;
  if (localUs >= frames[frames.length - 1].timeUs) return frames[frames.length - 1].value;
  for (let i = 1; i < frames.length; i++) {
    if (localUs <= frames[i].timeUs) {
      const a = frames[i - 1];
      const b = frames[i];
      const span = b.timeUs - a.timeUs;
      if (span <= 0) return b.value;
      const u = (localUs - a.timeUs) / span;
      return a.value + (b.value - a.value) * evaluateEasing(a.easing, u);
    }
  }
  return fallback;
}

export function getClipPropAt(
  clip: ClipSpec,
  prop: string,
  localUs: number,
  fallback: number,
): number {
  return evalKf(clip.keyframes[prop], localUs, fallback);
}

export function setClipScalarProp(
  clip: ClipSpec,
  prop: string,
  value: number,
  atLocalUs = 0,
  easingType: EasingKind = 'ease_in_out',
): void {
  const existing = clip.keyframes[prop];
  if (!existing || existing.length <= 1) {
    clip.keyframes[prop] = [{ timeUs: 0, value, easing: { type: easingType } }];
    return;
  }
  const idx = existing.findIndex((k) => Math.abs(k.timeUs - atLocalUs) < 20_000);
  if (idx >= 0) {
    existing[idx].value = value;
  } else {
    existing.push({ timeUs: Math.max(0, atLocalUs), value, easing: { type: easingType } });
    existing.sort((a, b) => a.timeUs - b.timeUs);
  }
}

export function toggleClipKeyframeAt(
  clip: ClipSpec,
  prop: string,
  atLocalUs: number,
  currentVal: number,
  easingType: EasingKind = 'ease_in_out',
): void {
  const list = clip.keyframes[prop] ?? [];
  const idx = list.findIndex((k) => Math.abs(k.timeUs - atLocalUs) < 25_000);
  if (idx >= 0) {
    list.splice(idx, 1);
  } else {
    list.push({ timeUs: Math.max(0, atLocalUs), value: currentVal, easing: { type: easingType } });
    list.sort((a, b) => a.timeUs - b.timeUs);
  }
  clip.keyframes[prop] = list;
}

export function repackMagneticTrack(track: TrackSpec): void {
  if (!track.isMagnetic) return;
  track.clips.sort((a, b) => a.startUs - b.startUs);
  let cursor = 0;
  for (const c of track.clips) {
    c.startUs = cursor;
    cursor += Math.max(1, c.durationUs);
  }
}

export function findClipInTimeline(
  doc: TimelineDoc,
  clipId: string,
): { track: TrackSpec; clip: ClipSpec; index: number } | null {
  for (const track of doc.tracks) {
    const index = track.clips.findIndex((c) => c.id === clipId);
    if (index !== -1) {
      return { track, clip: track.clips[index], index };
    }
  }
  return null;
}

function mergeHsl(partial?: Partial<HslGradingMap>): HslGradingMap {
  const base = createEmptyHsl();
  if (!partial) return base;
  for (const ch of HSL_CHANNELS) {
    if (partial[ch]) base[ch] = partial[ch]!;
  }
  return base;
}

function integrateSpeedCurveUs(clip: ClipSpec, localUs: number): number {
  const curve = clip.speedCurve;
  if (!curve || curve.length < 2 || clip.durationUs <= 0) {
    return Math.round(localUs * (clip.speed || 1));
  }
  const uTarget = Math.max(0, Math.min(1, localUs / clip.durationUs));
  let integralNorm = 0;
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1];
    const b = curve[i];
    if (uTarget <= a.u) break;
    const segEnd = Math.min(uTarget, b.u);
    const span = b.u - a.u;
    if (span <= 0) continue;
    const t = (segEnd - a.u) / span;
    const endSpeed = a.speed + (b.speed - a.speed) * t;
    integralNorm += 0.5 * (a.speed + endSpeed) * (segEnd - a.u);
  }
  return Math.round(integralNorm * clip.durationUs);
}

export function evaluateTimelineAt(doc: TimelineDoc, timelinePtsUs: number): EvaluatedRenderState {
  const pts = Math.max(0, Math.round(timelinePtsUs));
  let globalLutId = 'warm_cinema_01';
  let globalLutIntensity = 0;

  const adjTrack = doc.tracks.find((t) => t.kind === 'adjustment');
  if (adjTrack) {
    for (const clip of adjTrack.clips) {
      if (pts >= clip.startUs && pts < clip.startUs + clip.durationUs) {
        const lutFx = clip.effects.find((fx) => fx.type === 'lut');
        if (lutFx) {
          globalLutId = lutFx.id;
          globalLutIntensity = lutFx.intensity;
        }
      }
    }
  }

  const visualLayers: EvaluatedVisualLayer[] = [];
  const textLayers: EvaluatedTextLayer[] = [];
  const stickerLayers: EvaluatedStickerLayer[] = [];

  for (const track of doc.tracks) {
    if (track.kind === 'text') {
      for (const clip of track.clips) {
        if (pts >= clip.startUs && pts < clip.startUs + clip.durationUs && clip.textStyle) {
          const localUs = pts - clip.startUs;
          textLayers.push({
            clipId: clip.id,
            style: clip.textStyle,
            posX: evalKf(clip.keyframes.posX, localUs, 0.0),
            posY: evalKf(clip.keyframes.posY, localUs, -0.68),
            scale: evalKf(clip.keyframes.scale, localUs, 1.0),
            opacity: evalKf(clip.keyframes.opacity, localUs, 1.0),
          });
        }
      }
      continue;
    }

    if (track.kind === 'sticker') {
      for (const clip of track.clips) {
        if (pts >= clip.startUs && pts < clip.startUs + clip.durationUs && clip.stickerStyle) {
          const localUs = pts - clip.startUs;
          // Subtle CapCut-style pop-in bounce during first 180ms
          const pop = localUs < 180_000 ? 0.65 + 0.35 * Math.sin((localUs / 180_000) * Math.PI * 0.65) * 1.08 : 1.0;
          stickerLayers.push({
            clipId: clip.id,
            style: clip.stickerStyle,
            posX: evalKf(clip.keyframes.posX, localUs, 0.0),
            posY: evalKf(clip.keyframes.posY, localUs, 0.35),
            scale: evalKf(clip.keyframes.scale, localUs, 1.0) * pop,
            rotationDeg: evalKf(clip.keyframes.rotation, localUs, 0.0),
            opacity: evalKf(clip.keyframes.opacity, localUs, 1.0),
          });
        }
      }
      continue;
    }

    if (track.kind !== 'video' && track.kind !== 'overlay') continue;

    // Check active transitions centered at adjacent clip boundaries
    let activeTrn: { type: TransitionKind; progress: number; clipAId: string; clipBId: string } | null = null;
    for (const trn of track.transitions ?? []) {
      const clipA = track.clips.find((c) => c.id === trn.betweenClipIds[0]);
      const clipB = track.clips.find((c) => c.id === trn.betweenClipIds[1]);
      if (!clipA || !clipB || trn.durationUs <= 0) continue;
      // Clamp transition duration to half of shortest adjacent clip
      const clampedDurUs = Math.min(trn.durationUs, Math.floor(Math.min(clipA.durationUs, clipB.durationUs) * 0.8));
      const boundaryUs = clipA.startUs + clipA.durationUs;
      const startUs = boundaryUs - Math.floor(clampedDurUs / 2);
      const endUs = startUs + clampedDurUs;
      if (pts >= startUs && pts < endUs) {
        activeTrn = {
          type: trn.type,
          progress: (pts - startUs) / Math.max(1, clampedDurUs),
          clipAId: clipA.id,
          clipBId: clipB.id,
        };
        break;
      }
    }

    for (const clip of track.clips) {
      if (pts >= clip.startUs && pts < clip.startUs + clip.durationUs) {
        const localUs = pts - clip.startUs;
        const scaled = integrateSpeedCurveUs(clip, localUs);
        const sourcePtsUs =
          clip.freezePtsUs !== undefined
            ? clip.freezePtsUs
            : clip.reverse
              ? Math.max(clip.sourceInUs, clip.sourceOutUs - scaled)
              : Math.min(clip.sourceOutUs, clip.sourceInUs + scaled);
        const lutFx = clip.effects.find((fx) => fx.type === 'lut');
        const isPip = track.kind === 'overlay';
        const lutIntensity = Math.max(lutFx?.intensity ?? 0, globalLutIntensity);

        let trnType: TransitionKind | undefined;
        let trnProgress: number | undefined;
        let opacity = evalKf(clip.keyframes.opacity, localUs, 1.0);
        let scale = evalKf(clip.keyframes.scale, localUs, isPip ? 0.34 : 1.0);
        let posX = evalKf(clip.keyframes.posX, localUs, isPip ? 0.56 : 0.0);

        if (activeTrn && (clip.id === activeTrn.clipAId || clip.id === activeTrn.clipBId)) {
          trnType = activeTrn.type;
          trnProgress = activeTrn.progress;
          const isOutgoing = clip.id === activeTrn.clipAId;
          const p = activeTrn.progress;
          if (activeTrn.type === 'dissolve') {
            opacity *= isOutgoing ? 1 - p : p;
          } else if (activeTrn.type === 'whip_pan') {
            posX += isOutgoing ? -p * 1.8 : (1 - p) * 1.8;
          } else if (activeTrn.type === 'zoom') {
            scale *= isOutgoing ? 1 + p * 0.65 : 0.65 + p * 0.35;
            opacity *= isOutgoing ? 1 - p * 0.5 : 0.5 + p * 0.5;
          } else if (activeTrn.type === 'glitch') {
            posX += Math.sin(p * 36) * 0.04;
          }
        }

        visualLayers.push({
          trackId: track.id,
          kind: track.kind,
          clip,
          sourcePtsUs,
          lutId: lutFx?.id ?? globalLutId,
          lutIntensity,
          colorGrade: clip.colorGrade ?? DEFAULT_COLOR_GRADE,
          faceRetouch: clip.faceRetouch ?? 0,
          hsl: mergeHsl(clip.hsl),
          chromaKey: clip.chromaKey ?? DEFAULT_CHROMA_KEY,
          autoCutout: clip.autoCutout ?? DEFAULT_AUTO_CUTOUT,
          videoEffect: clip.videoEffect ?? DEFAULT_VIDEO_EFFECT,
          mask: clip.mask ?? DEFAULT_MASK,
          blendMode: clip.blendMode ?? 'normal',
          scale,
          posX,
          posY: evalKf(clip.keyframes.posY, localUs, isPip ? -0.52 : 0.0),
          rotationDeg: evalKf(clip.keyframes.rotation, localUs, 0.0),
          opacity,
          transitionType: trnType,
          transitionProgress: trnProgress,
        });
      }
    }
  }

  let audioVolume = 1.0;
  const audTrack = doc.tracks.find((t) => t.kind === 'audio');
  if (audTrack) {
    for (const clip of audTrack.clips) {
      if (pts >= clip.startUs && pts < clip.startUs + clip.durationUs) {
        audioVolume = evalKf(clip.keyframes.volume, pts - clip.startUs, 1.0);
        break;
      }
    }
  }

  const mainLut = visualLayers[0]?.lutIntensity ?? globalLutIntensity;
  return {
    timelinePtsUs: pts,
    visualLayers,
    textLayers,
    stickerLayers,
    audioVolume,
    lutIntensity: mainLut,
  };
}

export class WebTimelineSession {
  private current: TimelineDoc;
  private undoStack: TimelineDoc[] = [];
  private redoStack: TimelineDoc[] = [];
  private gestureBaseline: TimelineDoc | null = null;

  constructor(initial: TimelineDoc = createInitialTimeline()) {
    this.current = structuredClone(initial);
  }

  snapshot(): TimelineDoc {
    return this.current;
  }

  replaceTimeline(doc: TimelineDoc): void {
    this.current = structuredClone(doc);
    if (!this.current.tracks.some((t) => t.kind === 'text')) {
      const audIdx = this.current.tracks.findIndex((t) => t.kind === 'audio');
      const txtTrack: TrackSpec = { id: 'trk_txt1', kind: 'text', isMagnetic: false, clips: [] };
      if (audIdx >= 0) this.current.tracks.splice(audIdx, 0, txtTrack);
      else this.current.tracks.push(txtTrack);
    }
    if (!this.current.tracks.some((t) => t.kind === 'sticker')) {
      const audIdx = this.current.tracks.findIndex((t) => t.kind === 'audio');
      const stkTrack: TrackSpec = { id: 'trk_stk1', kind: 'sticker', isMagnetic: false, clips: [] };
      if (audIdx >= 0) this.current.tracks.splice(audIdx, 0, stkTrack);
      else this.current.tracks.push(stkTrack);
    }
    this.undoStack = [];
    this.redoStack = [];
    this.gestureBaseline = null;
  }

  undoCount(): number {
    return this.undoStack.length;
  }

  redoCount(): number {
    return this.redoStack.length;
  }

  applyEdit(mutator: (draft: TimelineDoc) => void): { ok: boolean; errors?: string[] } {
    const draft = structuredClone(this.current);
    mutator(draft);
    draft.revision = this.current.revision + 1;
    const check = validateTimeline(draft);
    if (!check.ok) {
      return { ok: false, errors: check.errors };
    }
    this.undoStack.push(this.current);
    this.redoStack = [];
    this.current = draft;
    return { ok: true };
  }

  beginGesture(): void {
    if (!this.gestureBaseline) {
      this.gestureBaseline = this.current;
    }
  }

  updateGesturePreview(mutator: (draft: TimelineDoc) => void): void {
    const draft = structuredClone(this.current);
    mutator(draft);
    this.current = draft;
  }

  commitGesture(): void {
    if (!this.gestureBaseline) return;
    const committed = structuredClone(this.current);
    committed.revision = this.gestureBaseline.revision + 1;
    this.undoStack.push(this.gestureBaseline);
    this.redoStack = [];
    this.current = committed;
    this.gestureBaseline = null;
  }

  undo(): boolean {
    if (this.undoStack.length === 0) return false;
    this.redoStack.push(this.current);
    this.current = this.undoStack.pop()!;
    return true;
  }

  redo(): boolean {
    if (this.redoStack.length === 0) return false;
    this.undoStack.push(this.current);
    this.current = this.redoStack.pop()!;
    return true;
  }

  splitClipAt(clipId: string, splitAtUs: number): { ok: boolean; newClipId?: string; error?: string } {
    let createdId: string | undefined;
    let errMsg: string | undefined;

    const res = this.applyEdit((draft) => {
      const found = findClipInTimeline(draft, clipId);
      if (!found) {
        errMsg = 'Clip not found';
        return;
      }
      const { track, clip, index } = found;
      const clipEndUs = clip.startUs + clip.durationUs;
      if (splitAtUs <= clip.startUs + 50_000 || splitAtUs >= clipEndUs - 50_000) {
        errMsg = 'Playhead must be at least 50ms inside clip bounds to split';
        return;
      }

      const leftDurUs = splitAtUs - clip.startUs;
      const rightDurUs = clipEndUs - splitAtUs;
      const speed = clip.speed || 1;
      const deltaSrcUs = Math.round(leftDurUs * speed);

      const rightClip: ClipSpec = structuredClone(clip);
      createdId = `${clip.id}_p${Date.now() % 10000}`;
      rightClip.id = createdId;
      rightClip.startUs = splitAtUs;
      rightClip.durationUs = rightDurUs;

      if (!clip.reverse) {
        rightClip.sourceInUs = clip.sourceInUs + deltaSrcUs;
        clip.sourceOutUs = rightClip.sourceInUs;
      } else {
        rightClip.sourceOutUs = Math.max(clip.sourceInUs, clip.sourceOutUs - deltaSrcUs);
        clip.sourceInUs = rightClip.sourceOutUs;
      }
      clip.durationUs = leftDurUs;

      for (const [prop, frames] of Object.entries(clip.keyframes)) {
        clip.keyframes[prop] = frames.filter((k) => k.timeUs <= leftDurUs);
      }
      for (const [prop, frames] of Object.entries(rightClip.keyframes)) {
        rightClip.keyframes[prop] = frames
          .filter((k) => k.timeUs >= leftDurUs)
          .map((k) => ({ ...k, timeUs: k.timeUs - leftDurUs }));
      }

      track.clips.splice(index + 1, 0, rightClip);
    });

    if (errMsg) {
      this.undo();
      this.redoStack = [];
      return { ok: false, error: errMsg };
    }
    if (!res.ok) return { ok: false, error: res.errors?.join('; ') };
    return { ok: true, newClipId: createdId };
  }

  deleteClip(clipId: string, ripple = true): boolean {
    const res = this.applyEdit((draft) => {
      const found = findClipInTimeline(draft, clipId);
      if (!found) return;
      const { track, index } = found;
      track.clips.splice(index, 1);
      if (track.transitions) {
        track.transitions = track.transitions.filter(
          (t) => t.betweenClipIds[0] !== clipId && t.betweenClipIds[1] !== clipId,
        );
      }
      if (ripple && track.isMagnetic) {
        repackMagneticTrack(track);
      }
    });
    return res.ok;
  }

  duplicateClip(clipId: string): { ok: boolean; newClipId?: string } {
    let createdId: string | undefined;
    const res = this.applyEdit((draft) => {
      const found = findClipInTimeline(draft, clipId);
      if (!found) return;
      const { track, clip, index } = found;
      const copy = structuredClone(clip);
      createdId = `${clip.id}_dup${Date.now() % 10000}`;
      copy.id = createdId;
      copy.startUs = clip.startUs + clip.durationUs;
      track.clips.splice(index + 1, 0, copy);
      if (track.isMagnetic) repackMagneticTrack(track);
    });
    return res.ok ? { ok: true, newClipId: createdId } : { ok: false };
  }

  executeDslBatch(batch: {
    transactionId: string;
    summary: string;
    commands: Array<Record<string, unknown>>;
  }): { ok: boolean; error?: string } {
    const validation = validateDslBatch(batch);
    if (!validation.ok) {
      return { ok: false, error: validation.errors.join('; ') };
    }

    const res = this.applyEdit((draft) => {
      for (const cmd of batch.commands) {
        if (cmd.op === 'apply_lut') {
          const clipId = String(cmd.clipId);
          const lutId = String(cmd.lutId || 'warm_cinema_01');
          const intensity = Math.max(0, Math.min(1, Number(cmd.intensity ?? 0.75)));
          for (const tr of draft.tracks) {
            const clip = tr.clips.find((c) => c.id === clipId);
            if (clip) {
              const existing = clip.effects.find((fx) => fx.type === 'lut');
              if (existing) {
                existing.id = lutId;
                existing.intensity = intensity;
              } else {
                clip.effects.push({ type: 'lut', id: lutId, intensity });
              }
            }
          }
        } else if (cmd.op === 'set_clip_speed') {
          const found = findClipInTimeline(draft, String(cmd.clipId));
          if (found) {
            found.clip.speed = Math.max(0.1, Math.min(100, Number(cmd.speed ?? 1)));
          }
        } else if (cmd.op === 'split_clip') {
          const found = findClipInTimeline(draft, String(cmd.clipId));
          const splitAt = Number(cmd.splitAtUs);
          if (found && splitAt > found.clip.startUs && splitAt < found.clip.startUs + found.clip.durationUs) {
            const leftDur = splitAt - found.clip.startUs;
            const rightDur = found.clip.durationUs - leftDur;
            const right = structuredClone(found.clip);
            right.id = String(cmd.newClipId || `${found.clip.id}_p2`);
            right.startUs = splitAt;
            right.durationUs = rightDur;
            right.sourceInUs = found.clip.sourceInUs + Math.round(leftDur * (found.clip.speed || 1));
            found.clip.sourceOutUs = right.sourceInUs;
            found.clip.durationUs = leftDur;
            found.track.clips.splice(found.index + 1, 0, right);
          }
        } else if (cmd.op === 'add_adjustment_layer') {
          const startUs = Math.max(0, Math.round(Number(cmd.startUs ?? 0)));
          const durUs =
            cmd.durationUs === 'timeline_end'
              ? Math.max(0, getTimelineDurationUs(draft) - startUs)
              : Math.max(0, Math.round(Number(cmd.durationUs ?? 0)));
          if (durUs > 0) {
            let adj = draft.tracks.find((t) => t.kind === 'adjustment');
            if (!adj) {
              adj = { id: 'trk_adj1', kind: 'adjustment', isMagnetic: false, clips: [] };
              draft.tracks.push(adj);
            }
            adj.clips = [
              {
                id: 'adj_1',
                assetId: '',
                startUs,
                durationUs: durUs,
                sourceInUs: 0,
                sourceOutUs: durUs,
                speed: 1,
                effects: [
                  {
                    type: 'lut',
                    id: String(cmd.lutId || 'warm_cinema_01'),
                    intensity: Math.max(0, Math.min(1, Number(cmd.intensity ?? 0.75))),
                  },
                ],
                keyframes: {},
              },
            ];
          }
        }
      }
    });

    return res.ok ? { ok: true } : { ok: false, error: res.errors?.join('; ') };
  }
}
