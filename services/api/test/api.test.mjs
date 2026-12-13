import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiServer } from '../src/server.mjs';
import { EditGoCloudClient } from '@editgo/ai-client';

function startTestServer() {
  const server = createApiServer();
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function sampleTimeline(revision = 1) {
  return {
    schemaVersion: '1.0.0',
    projectId: 'proj_sync_test',
    revision,
    title: 'Sync Test',
    canvas: { width: 1080, height: 1920, fps: 60 },
    assets: {
      asset_01: {
        type: 'video',
        sourceUri: 'media/clip_01.mp4',
        durationUs: 5_000_000,
      },
    },
    tracks: [{ id: 'trk_main', kind: 'video', isMagnetic: true, clips: [] }],
  };
}

test('Cloud Sync enforces monotonic revision 409 conflict guard', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const client = new EditGoCloudClient(baseUrl);
    const auth = await client.signIn('editor@editgo.app', 'google', 'pro');
    assert.equal(auth.ok, true);

    const first = await client.syncProject('proj_sync_test', sampleTimeline(1), 0);
    assert.equal(first.status, 200);
    assert.equal(first.data.revision, 1);

    const second = await client.syncProject('proj_sync_test', sampleTimeline(2), 1);
    assert.equal(second.status, 200);
    assert.equal(second.data.revision, 2);

    // Stale expectedRevision (1 instead of 2) triggers 409 Conflict
    const conflict = await client.syncProject('proj_sync_test', sampleTimeline(2), 1);
    assert.equal(conflict.status, 409);
    assert.equal(conflict.data.error, 'SYNC_CONFLICT');
    assert.equal(conflict.data.serverRevision, 2);
  } finally {
    server.close();
  }
});

test('AI Jobs handle idempotency, SHA-256 cache hits, and auto-refund on failure', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const client = new EditGoCloudClient(baseUrl);
    const auth = await client.signIn('ai@editgo.app', 'apple', 'pro');
    assert.equal(auth.data.user.credits, 500);

    const pcmL = new Float32Array(48000).fill(0.1);
    const pcmR = new Float32Array(48000).fill(0.1);

    // First Whisper job charges 2 credits
    const j1 = await client.submitAudioAiJob({
      taskType: 'whisper_captions',
      language: 'bn',
      left48k: pcmL,
      right48k: pcmR,
      idempotencyKey: 'key_1',
    });
    assert.equal(j1.status, 200);
    assert.equal(j1.data.job.creditsCharged, 2);
    assert.equal(j1.data.creditsRemaining, 498);

    // Same audio hash (different idempotency key) hits SHA-256 cache at 0 credits
    const j2 = await client.submitAudioAiJob({
      taskType: 'whisper_captions',
      language: 'bn',
      left48k: pcmL,
      right48k: pcmR,
      idempotencyKey: 'key_2',
    });
    assert.equal(j2.status, 200);
    assert.equal(j2.data.job.cacheHit, true);
    assert.equal(j2.data.job.creditsCharged, 0);
    assert.equal(j2.data.creditsRemaining, 498);

    // Simulated worker failure auto-refunds reserved credits
    const failRes = await client.request('/v1/ai/jobs', {
      method: 'POST',
      body: JSON.stringify({
        taskType: 'demucs_stems',
        audioBase64: 'unique_fail_payload',
        idempotencyKey: 'key_fail',
        simulateFailure: true,
      }),
    });
    assert.equal(failRes.status, 500);
    assert.equal(failRes.data.job.status, 'failed_refunded');
    assert.equal(failRes.data.creditsRemaining, 498);
  } finally {
    server.close();
  }
});

test('AI Copilot returns validated Safe Command DSL & bundles reject traversal', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const client = new EditGoCloudClient(baseUrl);
    await client.signIn('copilot@editgo.app', 'email', 'free');

    const cop = await client.requestCopilotDsl(
      'Remove pauses, apply warm cinema color, and add bn captions',
      { mainTrackId: 'trk_main', selectedClipId: 'clip_1', playheadUs: 500_000 },
    );
    assert.equal(cop.status, 200);
    assert.equal(cop.data.batch.commands.length, 3);
    assert.equal(cop.data.batch.commands[0].op, 'detect_and_trim_silence');
    assert.equal(cop.data.batch.commands[2].language, 'bn');

    // Bundle validation rejects ../ path traversal
    const badTl = sampleTimeline(1);
    badTl.assets.asset_01.sourceUri = '../../etc/passwd';
    const badBundle = await client.request('/v1/bundles/validate', {
      method: 'POST',
      body: JSON.stringify({ timeline: badTl }),
    });
    assert.equal(badBundle.status, 400);
    assert.equal(badBundle.data.valid, false);

    // Mandatory account & cloud data deletion
    const del = await client.deleteAccount();
    assert.equal(del.status, 200);
    assert.equal(del.data.deleted, true);

    // Token invalidated after account deletion
    const ent = await client.getEntitlements();
    assert.equal(ent.status, 401);
  } finally {
    server.close();
  }
});

test('Client Review Mode supports passcode guard, time-stamped markers, and project sync', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const editor = new EditGoCloudClient(baseUrl);
    await editor.signIn('director@editgo.app', 'google', 'pro');
    await editor.syncProject('proj_sync_test', sampleTimeline(1), 0);

    const created = await editor.createReviewLink({
      projectId: 'proj_sync_test',
      title: 'Cut v1',
      durationUs: 5_000_000,
      canvas: { width: 1080, height: 1920, fps: 60 },
      passcode: '4242',
      expiresInHours: 48,
    });
    assert.equal(created.status, 200);
    assert.equal(created.data.hasPasscode, true);
    const reviewId = created.data.reviewId;

    const guest = new EditGoCloudClient(baseUrl);
    const blocked = await guest.getReviewLink(reviewId);
    assert.equal(blocked.status, 401);
    assert.equal(blocked.data.error, 'PASSCODE_REQUIRED');

    const unlocked = await guest.getReviewLink(reviewId, '4242');
    assert.equal(unlocked.status, 200);
    assert.equal(unlocked.data.title, 'Cut v1');

    const posted = await guest.addReviewMarker(
      reviewId,
      { timeUs: 1_250_000, author: 'Client Maya', comment: 'Boost dialogue here' },
      '4242',
    );
    assert.equal(posted.status, 200);
    assert.equal(posted.data.markers.length, 1);
    const markerId = posted.data.marker.id;

    // Editor fetches project and sees synced review marker
    const fetched = await editor.fetchProject('proj_sync_test');
    assert.equal(fetched.status, 200);
    assert.equal(fetched.data.timeline.reviewMarkers.length, 1);
    assert.equal(fetched.data.timeline.reviewMarkers[0].comment, 'Boost dialogue here');

    // Editor marks comment resolved
    const resolved = await editor.resolveReviewMarker(reviewId, markerId, true);
    assert.equal(resolved.status, 200);
    assert.equal(resolved.data.marker.resolved, true);
  } finally {
    server.close();
  }
});
