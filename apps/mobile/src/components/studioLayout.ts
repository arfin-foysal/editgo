import {
  resolveMobileLayoutMode,
  type DeviceTier,
  type JsiEvaluatedLayer,
  type MobileLayoutMode,
} from '../engine/NativeTimelineEngine.ts';

export interface MobileStudioState {
  layoutMode: MobileLayoutMode;
  deviceTier: DeviceTier;
  previewHeight: number;
  maxDecoders: number;
  playheadUs: number;
  durationUs: number;
  revision: number;
  activeLayers: JsiEvaluatedLayer[];
  safeZoneEnabled: boolean;
  isPlaying: boolean;
}

export interface StudioPaneLayout {
  mode: MobileLayoutMode;
  showLeftMediaBin: boolean;
  showRightInspector: boolean;
  timelineDockHeightPx: number;
  jogWheelEnabled: boolean;
}

/**
 * Computes pane visibility for Portrait Phone vs Tablet/iPad Landscape Studio (PRD §2.2).
 */
export function computeStudioPaneLayout(widthPx: number, heightPx: number): StudioPaneLayout {
  const mode = resolveMobileLayoutMode(widthPx, heightPx);
  if (mode === 'tablet_landscape') {
    return {
      mode,
      showLeftMediaBin: true,
      showRightInspector: true,
      timelineDockHeightPx: 220,
      jogWheelEnabled: false,
    };
  }
  return {
    mode,
    showLeftMediaBin: false,
    showRightInspector: false,
    timelineDockHeightPx: 240,
    jogWheelEnabled: true,
  };
}

