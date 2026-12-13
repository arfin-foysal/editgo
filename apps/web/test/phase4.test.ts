import test from 'node:test';
import assert from 'node:assert/strict';
import { computeColorMatchGrade } from '../src/colorMatch.ts';
import {
  alignMulticamAngles,
  buildMulticamActiveSpeakerClips,
  buildMulticamSplitScreenLayout,
  findAudioSyncOffsetUs,
  generateMulticamAnglePcm,
} from '../src/multicamSync.ts';

test('computeColorMatchGrade moves dark cool target toward bright warm reference', () => {
  const darkCool = {
    meanLuma: 0.25,
    stdLuma: 0.10,
    meanR: 0.20,
    meanG: 0.25,
    meanB: 0.34,
    warmth: -0.14,
    satSpread: 0.14,
    sampleCount: 576,
  };
  const brightWarm = {
    meanLuma: 0.52,
    stdLuma: 0.16,
    meanR: 0.62,
    meanG: 0.50,
    meanB: 0.38,
    warmth: 0.24,
    satSpread: 0.24,
    sampleCount: 576,
  };

  const grade = computeColorMatchGrade(darkCool, brightWarm);
  assert.ok(grade.exposure > 0.3, `Expected positive exposure, got ${grade.exposure}`);
  assert.ok(grade.contrast > 1.1, `Expected higher contrast, got ${grade.contrast}`);
  assert.ok(grade.temperature > 0.3, `Expected warm temperature shift, got ${grade.temperature}`);
  assert.ok(grade.saturation > 1.1, `Expected higher saturation, got ${grade.saturation}`);
});

test('Multi-Cam Audio Sync detects 180ms offset via 48kHz cross-correlation and builds layouts', () => {
  const angleA = generateMulticamAnglePcm(3_000_000, 'a', 0);
  const angleB = generateMulticamAnglePcm(3_000_000, 'b', 180_000);

  const sync = findAudioSyncOffsetUs(angleA, angleB);
  // angleB is shifted +180ms forward in source time, so ref[t - 180ms] aligns with target[t]
  assert.ok(
    Math.abs(Math.abs(sync.offsetUs) - 180_000) <= 5_000,
    `Expected ~180ms offset within 5ms, got ${sync.offsetUs}us`,
  );
  assert.ok(sync.confidence > 0.6, `Expected high sync confidence, got ${sync.confidence}`);

  const angles = [
    { assetId: 'cam_a', label: 'Cam A', durationUs: 3_000_000, pcm: angleA },
    { assetId: 'cam_b', label: 'Cam B', durationUs: 3_000_000, pcm: angleB },
  ];
  const matches = alignMulticamAngles(angles);
  assert.equal(matches.length, 2);

  const split = buildMulticamSplitScreenLayout(angles, matches);
  assert.equal(split.mainClips.length, 1);
  assert.equal(split.overlayClips.length, 1);
  assert.equal(split.mainClips[0].keyframes.posX[0].value, -0.5);
  assert.equal(split.overlayClips[0].keyframes.posX[0].value, 0.5);

  const active = buildMulticamActiveSpeakerClips(angles, matches, 750_000);
  assert.ok(active.length >= 2, `Expected speaker switching cuts, got ${active.length}`);
});

