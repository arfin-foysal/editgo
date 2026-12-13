import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSafeBundleUri,
  validateDslBatch,
  validateTimeline,
} from '../src/index.mjs';

test('validateTimeline accepts valid Canonical Timeline JSON', () => {
  const doc = {
    schemaVersion: '1.0.0',
    projectId: 'proj_01J',
    revision: 1,
    title: 'Travel Vlog Reel',
    canvas: { width: 1080, height: 1920, fps: 60 },
    assets: {
      asset_01: {
        type: 'video',
        sourceUri: 'media/clip_01.mp4',
        proxyUri: 'proxies/clip_01_720p.mp4',
        durationUs: 15400000,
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
            assetId: 'asset_01',
            startUs: 0,
            durationUs: 5000000,
            sourceInUs: 1000000,
            sourceOutUs: 6000000,
            keyframes: {
              opacity: [],
            },
          },
        ],
      },
    ],
  };

  assert.deepEqual(validateTimeline(doc), { ok: true });
});

test('isSafeBundleUri blocks path traversal and absolute paths', () => {
  assert.equal(isSafeBundleUri('media/clip.mp4'), true);
  assert.equal(isSafeBundleUri('../clip.mp4'), false);
  assert.equal(isSafeBundleUri('/abs/clip.mp4'), false);
  assert.equal(isSafeBundleUri('C:\\clip.mp4'), false);
  assert.equal(isSafeBundleUri('file:///tmp/clip.mp4'), false);
});

test('validateTimeline rejects floating-point microsecond timestamps', () => {
  const invalid = {
    schemaVersion: '1.0.0',
    projectId: 'proj_bad',
    revision: 1,
    canvas: { width: 1080, height: 1920, fps: 60 },
    assets: {},
    tracks: [
      {
        id: 'trk_main',
        kind: 'video',
        clips: [
          {
            id: 'clip_01',
            assetId: 'asset_01',
            startUs: 1.5,
            durationUs: 5000000,
            sourceInUs: 0,
            sourceOutUs: 5000000,
          },
        ],
      },
    ],
  };

  const res = validateTimeline(invalid);
  assert.equal(res.ok, false);
  assert.match(res.errors[0], /startUs/);
});

test('validateDslBatch validates AI Copilot command payload', () => {
  const batch = {
    transactionId: 'tx_9821',
    summary: 'Trim silence & add LUT',
    commands: [
      { op: 'detect_and_trim_silence', trackId: 'trk_main' },
      { op: 'add_adjustment_layer', startUs: 0, durationUs: 'timeline_end', lutId: 'warm_cinema_01' },
      { op: 'generate_captions', sourceTrackId: 'trk_main', language: 'en' },
    ],
  };
  assert.deepEqual(validateDslBatch(batch), { ok: true });
});
