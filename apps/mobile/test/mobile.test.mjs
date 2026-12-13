import test from 'node:test';
import assert from 'node:assert/strict';
import { validateTimeline } from '@editgo/schema';
import {
  classifyDeviceTier,
  createPhase0MobilePocTimeline,
  resolveMobileLayoutMode,
  selectActiveDecoderClips,
} from '../src/engine/NativeTimelineEngine.ts';
import { computeStudioPaneLayout } from '../src/components/studioLayout.ts';
import { bootstrapMobilePoc } from '../src/bootstrap.ts';

test('Mobile Phase 0 PoC Timeline JSON validates strictly against @editgo/schema', () => {
  const doc = createPhase0MobilePocTimeline();
  assert.deepEqual(validateTimeline(doc, { strictBundleUris: true }), { ok: true });
  assert.equal(doc.tracks[0].clips.length, 2);
  assert.equal(doc.tracks[1].kind, 'overlay');
  assert.equal(doc.tracks[2].kind, 'audio');
});

test('Active Hardware Decoder Pool caps Android=3, iOS=4 and flags >3 dense stacks for pre-flatten', () => {
  const clips = [
    { clipId: 'c1', assetId: 'a1', startUs: 0, durationUs: 6_000_000 },
    { clipId: 'c2', assetId: 'a2', startUs: 0, durationUs: 6_000_000 },
    { clipId: 'c3', assetId: 'a3', startUs: 1_000_000, durationUs: 5_000_000 },
    { clipId: 'c4', assetId: 'a4', startUs: 2_000_000, durationUs: 4_000_000 },
    { clipId: 'c5_far', assetId: 'a5', startUs: 20_000_000, durationUs: 3_000_000 },
  ];

  const androidPool = selectActiveDecoderClips(clips, 3_000_000, 'android');
  assert.equal(androidPool.activeClips.length, 3);
  assert.equal(androidPool.requiresPreFlatten, true);
  assert.ok(androidPool.evictedClipIds.includes('c5_far'));

  const iosPool = selectActiveDecoderClips(clips, 3_000_000, 'ios');
  assert.equal(iosPool.activeClips.length, 4);
  assert.equal(iosPool.requiresPreFlatten, false);
});

test('Adaptive Tablet/iPad Landscape Studio vs Mobile Portrait layout & device tiering', () => {
  assert.equal(resolveMobileLayoutMode(390, 844), 'mobile_portrait');
  assert.equal(resolveMobileLayoutMode(1194, 834), 'tablet_landscape');

  const phone = computeStudioPaneLayout(390, 844);
  assert.equal(phone.jogWheelEnabled, true);
  assert.equal(phone.showRightInspector, false);

  const ipad = computeStudioPaneLayout(1194, 834);
  assert.equal(ipad.showLeftMediaBin, true);
  assert.equal(ipad.showRightInspector, true);

  assert.equal(classifyDeviceTier(4, 'android').previewHeight, 540);
  assert.equal(classifyDeviceTier(6, 'ios').previewHeight, 720);
  assert.equal(classifyDeviceTier(8, 'ios').previewHeight, 1080);

  const boot = bootstrapMobilePoc('android', 6, 390, 844);
  assert.equal(boot.schemaValid, true);
  assert.equal(boot.tier, 'MID');
  assert.equal(boot.maxDecoders, 3);
});
