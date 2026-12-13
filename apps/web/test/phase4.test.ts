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
import { mixSfxIntoMasterPcm, synthesizeSfx48k } from '../src/sfxLibrary.ts';
import {
  createInitialTimeline,
  evaluateTimelineAt,
  SPEED_CURVE_PRESETS,
} from '../src/timelineEngine.ts';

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

test('CapCut SFX mixer limits peaks to -1.0 dBTP & Speed Ramp / Freeze / Sticker evaluate cleanly', () => {
  const whoosh = synthesizeSfx48k('sfx_whoosh');
  assert.equal(whoosh.sampleRate, 48000);
  assert.ok(whoosh.durationUs >= 400_000);

  const mixed = mixSfxIntoMasterPcm(whoosh, whoosh, 0, 1.0);
  let peak = 0;
  for (let i = 0; i < mixed.left.length; i++) {
    peak = Math.max(peak, Math.abs(mixed.left[i]));
  }
  assert.ok(peak <= 0.892, `True-Peak Limiter exceeded -1.0 dBTP: ${peak}`);

  const doc = createInitialTimeline();
  doc.tracks[0].clips.push({
    id: 'clip_ramp',
    assetId: 'a1',
    startUs: 0,
    durationUs: 2_000_000,
    sourceInUs: 0,
    sourceOutUs: 4_000_000,
    speed: 1,
    speedCurvePreset: 'montage',
    speedCurve: SPEED_CURVE_PRESETS.montage,
    effects: [],
    keyframes: {},
  });
  doc.tracks[0].clips.push({
    id: 'clip_freeze',
    assetId: 'a1',
    startUs: 2_000_000,
    durationUs: 1_500_000,
    sourceInUs: 1_234_567,
    sourceOutUs: 2_734_567,
    freezePtsUs: 1_234_567,
    speed: 1,
    effects: [],
    keyframes: {},
  });
  const stkTrk = doc.tracks.find((t) => t.kind === 'sticker')!;
  stkTrk.clips.push({
    id: 'stk_1',
    assetId: '',
    startUs: 500_000,
    durationUs: 1_000_000,
    sourceInUs: 0,
    sourceOutUs: 1_000_000,
    speed: 1,
    stickerStyle: { emoji: '🔥', label: 'TRENDING', size: 120 },
    effects: [],
    keyframes: {},
  });

  const evalMid = evaluateTimelineAt(doc, 1_000_000);
  assert.equal(evalMid.stickerLayers.length, 1);
  assert.equal(evalMid.stickerLayers[0].style.emoji, '🔥');
  assert.ok(evalMid.visualLayers[0].sourcePtsUs > 1_000_000); // Montage starts fast

  const evalFreeze = evaluateTimelineAt(doc, 2_800_000);
  assert.equal(evalFreeze.visualLayers[0].sourcePtsUs, 1_234_567);
});

