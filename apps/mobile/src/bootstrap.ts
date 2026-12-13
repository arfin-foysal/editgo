import { validateTimeline } from '@editgo/schema';
import {
  classifyDeviceTier,
  createPhase0MobilePocTimeline,
  getJsiEngineHost,
  selectActiveDecoderClips,
} from './engine/NativeTimelineEngine.ts';
import { computeStudioPaneLayout } from './components/studioLayout.ts';

export interface MobileBootstrapReport {
  schemaValid: boolean;
  jsiAttached: boolean;
  tier: string;
  previewHeight: number;
  maxDecoders: number;
  layoutMode: string;
  activeDecoderSlotsAt5s: number;
}

/**
 * Initializes the EditGo Mobile Phase 0 PoC engine session via JSI and validates
 * the canonical timeline before handing off to Android GLES / iOS Metal renderers.
 */
export function bootstrapMobilePoc(
  platform: 'android' | 'ios',
  ramGb: number,
  screenWidthPx: number,
  screenHeightPx: number,
): MobileBootstrapReport {
  const timeline = createPhase0MobilePocTimeline();
  const check = validateTimeline(timeline, { strictBundleUris: true });
  const tierInfo = classifyDeviceTier(ramGb, platform);
  const layout = computeStudioPaneLayout(screenWidthPx, screenHeightPx);

  const jsi = getJsiEngineHost();
  if (jsi && check.ok) {
    jsi.loadJson(JSON.stringify(timeline), true);
  }

  const allVisualClips = timeline.tracks
    .filter((t) => t.kind === 'video' || t.kind === 'overlay')
    .flatMap((t) =>
      t.clips.map((c) => ({
        clipId: c.id,
        assetId: c.assetId,
        startUs: c.startUs,
        durationUs: c.durationUs,
      })),
    );

  const pool = selectActiveDecoderClips(allVisualClips, 5_000_000, platform);

  return {
    schemaValid: check.ok,
    jsiAttached: Boolean(jsi),
    tier: tierInfo.tier,
    previewHeight: tierInfo.previewHeight,
    maxDecoders: tierInfo.maxDecoders,
    layoutMode: layout.mode,
    activeDecoderSlotsAt5s: pool.activeClips.length,
  };
}

