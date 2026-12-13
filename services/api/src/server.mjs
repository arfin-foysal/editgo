import http from 'node:http';
import crypto from 'node:crypto';
import { validateTimeline } from '@editgo/schema';
import { compilePromptToDsl, runCloudAudioAiWorker } from '@editgo/gpu-workers';

const CREATOR_TEMPLATES = [
  {
    id: 'tpl_viral_reels',
    title: 'Viral Reels 9:16',
    aspect: '9:16',
    stylePreset: 'bold_yellow_karaoke',
    lutId: 'warm_cinema_01',
    lutIntensity: 0.8,
    videoEffect: 'light_leak',
    speedCurvePreset: 'montage',
    slots: [{ id: 'slot_main', label: 'Main Talking Head', minDurationUs: 2_000_000, isPlaceholder: true }],
    timelinePatch: {
      canvas: { width: 1080, height: 1920, fps: 60, colorSpace: 'rec709', background: { type: 'blur', intensity: 0.6 } },
    },
  },
  {
    id: 'tpl_cinematic_vlog',
    title: 'Cinematic Vlog 16:9',
    aspect: '16:9',
    stylePreset: 'warm_cinema_01',
    lutId: 'warm_cinema_01',
    lutIntensity: 0.9,
    videoEffect: 'none',
    speedCurvePreset: 'hero',
    slots: [{ id: 'slot_main', label: 'B-Roll / Main Clip', minDurationUs: 3_000_000, isPlaceholder: true }],
    timelinePatch: {
      canvas: { width: 1920, height: 1080, fps: 60, colorSpace: 'rec709', background: { type: 'solid', intensity: 0 } },
    },
  },
  {
    id: 'tpl_beat_montage',
    title: 'Beat-Sync Travel 9:16',
    aspect: '9:16',
    stylePreset: 'bold_yellow_karaoke',
    lutId: 'warm_cinema_01',
    lutIntensity: 0.75,
    videoEffect: 'chromatic',
    speedCurvePreset: 'bullet',
    slots: [{ id: 'slot_main', label: 'Travel Montage Clip', minDurationUs: 2_000_000, isPlaceholder: true }],
    timelinePatch: {
      canvas: { width: 1080, height: 1920, fps: 60, colorSpace: 'rec709', background: { type: 'blur', intensity: 0.5 } },
    },
  },
  {
    id: 'tpl_podcast_square',
    title: 'Podcast Split Clip 1:1',
    aspect: '1:1',
    stylePreset: 'bold_yellow_karaoke',
    lutId: 'warm_cinema_01',
    lutIntensity: 0.45,
    videoEffect: 'none',
    speedCurvePreset: 'normal',
    slots: [{ id: 'slot_main', label: 'Podcast Host / Guest', minDurationUs: 2_000_000, isPlaceholder: true }],
    timelinePatch: {
      canvas: { width: 1080, height: 1080, fps: 60, colorSpace: 'rec709', background: { type: 'solid', intensity: 0 } },
    },
  },
];

function jsonResponse(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Review-Passcode',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 10 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw Object.assign(new Error('Payload too large'), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  return JSON.parse(raw);
}

export function createApiServer() {
  // In-memory store for Phase 3 dev/test (easy to back with Postgres/Redis later)
  const users = new Map(); // userId -> { id, email, provider, plan, credits }
  const tokens = new Map(); // token -> userId
  const projects = new Map(); // projectId -> { ownerId, projectId, revision, updatedAt, doc }
  const reviewLinks = new Map(); // reviewId -> { id, ownerId, projectId, title, durationUs, canvas, passcodeHash, expiresAtMs, expiresAt, markers }
  const aiJobs = new Map(); // jobId -> { id, ownerId, status, cost, result, error }
  const aiHashCache = new Map(); // `${taskType}:${audioSha256}:${language}` -> result
  const idempotencyLedger = new Map(); // `${ownerId}:${idempotencyKey}` -> jobId

  function getAuthUser(req) {
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!token) return null;
    const uid = tokens.get(token);
    return uid ? users.get(uid) ?? null : null;
  }

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Review-Passcode',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      });
      res.end();
      return;
    }

    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const path = url.pathname;

    try {
      // Health check
      if (req.method === 'GET' && path === '/v1/health') {
        jsonResponse(res, 200, { ok: true, service: 'editgo-api', phase: 4 });
        return;
      }

      // Auth: upgrade guest or sign in with Google / Apple / Email
      if (req.method === 'POST' && path === '/v1/auth/session') {
        const body = await readJsonBody(req);
        const email = String(body.email || 'creator@editgo.app').trim().toLowerCase();
        const provider = ['apple', 'google', 'email'].includes(body.provider) ? body.provider : 'email';
        const plan = body.plan === 'pro' ? 'pro' : 'free';

        let user = Array.from(users.values()).find((u) => u.email === email);
        if (!user) {
          user = {
            id: `usr_${crypto.randomBytes(6).toString('hex')}`,
            email,
            provider,
            plan,
            credits: plan === 'pro' ? 500 : 50,
          };
          users.set(user.id, user);
        }
        const token = `eg_${crypto.randomBytes(16).toString('hex')}`;
        tokens.set(token, user.id);
        jsonResponse(res, 200, { token, user });
        return;
      }

      // Entitlements
      if (req.method === 'GET' && path === '/v1/entitlements') {
        const user = getAuthUser(req);
        if (!user) return jsonResponse(res, 401, { error: 'Unauthorized' });
        jsonResponse(res, 200, {
          plan: user.plan,
          credits: user.credits,
          maxExportRes: user.plan === 'pro' ? '4k60' : '1080p60',
          offlineGraceDays: 7,
        });
        return;
      }

      // Mandatory App Store / Play Store Account & Cloud Data Deletion
      if (req.method === 'DELETE' && path === '/v1/account') {
        const user = getAuthUser(req);
        if (!user) return jsonResponse(res, 401, { error: 'Unauthorized' });
        for (const [pid, proj] of projects.entries()) {
          if (proj.ownerId === user.id) projects.delete(pid);
        }
        for (const [jid, job] of aiJobs.entries()) {
          if (job.ownerId === user.id) aiJobs.delete(jid);
        }
        for (const [rid, rev] of reviewLinks.entries()) {
          if (rev.ownerId === user.id) reviewLinks.delete(rid);
        }
        for (const [tok, uid] of tokens.entries()) {
          if (uid === user.id) tokens.delete(tok);
        }
        users.delete(user.id);
        jsonResponse(res, 200, { deleted: true });
        return;
      }

      // Templates marketplace
      if (req.method === 'GET' && path === '/v1/templates') {
        jsonResponse(res, 200, { templates: CREATOR_TEMPLATES });
        return;
      }

      // Project list
      if (req.method === 'GET' && path === '/v1/projects') {
        const user = getAuthUser(req);
        if (!user) return jsonResponse(res, 401, { error: 'Unauthorized' });
        const list = Array.from(projects.values())
          .filter((p) => p.ownerId === user.id)
          .map((p) => ({
            projectId: p.projectId,
            title: p.doc.title,
            revision: p.revision,
            updatedAt: p.updatedAt,
          }));
        jsonResponse(res, 200, { projects: list });
        return;
      }

      // Single project GET / PUT (with monotonic revision conflict guard)
      const projMatch = path.match(/^\/v1\/projects\/([a-zA-Z0-9_-]+)$/);
      if (projMatch) {
        const user = getAuthUser(req);
        if (!user) return jsonResponse(res, 401, { error: 'Unauthorized' });
        const projectId = projMatch[1];

        if (req.method === 'GET') {
          const record = projects.get(projectId);
          if (!record || record.ownerId !== user.id) {
            return jsonResponse(res, 404, { error: 'Project not found' });
          }
          jsonResponse(res, 200, {
            projectId: record.projectId,
            revision: record.revision,
            updatedAt: record.updatedAt,
            timeline: record.doc,
          });
          return;
        }

        if (req.method === 'PUT') {
          const body = await readJsonBody(req);
          const timeline = body.timeline;
          const expectedRevision = body.expectedRevision ?? 0;

          const check = validateTimeline(timeline, { strictBundleUris: true });
          if (!check.ok) {
            return jsonResponse(res, 400, { error: 'Invalid timeline schema', details: check.errors });
          }

          const existing = projects.get(projectId);
          if (existing) {
            if (existing.ownerId !== user.id) {
              return jsonResponse(res, 403, { error: 'Forbidden' });
            }
            if (expectedRevision !== existing.revision) {
              return jsonResponse(res, 409, {
                error: 'SYNC_CONFLICT',
                message: `Revision mismatch: server=${existing.revision}, expected=${expectedRevision}`,
                serverRevision: existing.revision,
                serverTimeline: existing.doc,
              });
            }
          }

          const nextRevision = existing ? existing.revision + 1 : Math.max(1, timeline.revision || 1);
          const storedDoc = { ...timeline, projectId, revision: nextRevision };
          const updatedAt = new Date().toISOString();
          projects.set(projectId, {
            ownerId: user.id,
            projectId,
            revision: nextRevision,
            updatedAt,
            doc: storedDoc,
          });
          jsonResponse(res, 200, {
            projectId,
            revision: nextRevision,
            updatedAt,
            timeline: storedDoc,
          });
          return;
        }
      }

      // .editgo bundle manifest sanitization check
      if (req.method === 'POST' && path === '/v1/bundles/validate') {
        const body = await readJsonBody(req);
        const check = validateTimeline(body.timeline, { strictBundleUris: true });
        if (!check.ok) {
          return jsonResponse(res, 400, { valid: false, errors: check.errors });
        }
        jsonResponse(res, 200, { valid: true });
        return;
      }

      // AI Copilot LLM -> Safe Command DSL
      if (req.method === 'POST' && path === '/v1/ai/copilot') {
        const user = getAuthUser(req);
        if (!user) return jsonResponse(res, 401, { error: 'Unauthorized' });
        const body = await readJsonBody(req);
        const batch = compilePromptToDsl(body.prompt, body.context);
        jsonResponse(res, 200, { batch });
        return;
      }

      // Cloud Audio AI Job (Whisper Captions / Demucs Stems) with SHA-256 Cache & Idempotent Credits
      if (req.method === 'POST' && path === '/v1/ai/jobs') {
        const user = getAuthUser(req);
        if (!user) return jsonResponse(res, 401, { error: 'Unauthorized' });
        const body = await readJsonBody(req);
        const taskType = String(body.taskType || 'whisper_captions');
        const language = String(body.language || 'en');
        const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64 : '';
        const audioSha256 =
          typeof body.audioSha256 === 'string' && body.audioSha256.length > 0
            ? body.audioSha256
            : crypto.createHash('sha256').update(audioBase64).digest('hex');

        const idemKey = String(body.idempotencyKey || '');
        if (idemKey && idempotencyLedger.has(`${user.id}:${idemKey}`)) {
          const existingId = idempotencyLedger.get(`${user.id}:${idemKey}`);
          const job = aiJobs.get(existingId);
          if (job) {
            return jsonResponse(res, 200, { job, creditsRemaining: user.credits });
          }
        }

        const cacheKey = `${taskType}:${audioSha256}:${language}`;
        if (aiHashCache.has(cacheKey)) {
          const jobId = `job_${crypto.randomBytes(6).toString('hex')}`;
          const job = {
            id: jobId,
            ownerId: user.id,
            taskType,
            status: 'completed',
            cacheHit: true,
            creditsCharged: 0,
            result: aiHashCache.get(cacheKey),
          };
          aiJobs.set(jobId, job);
          if (idemKey) idempotencyLedger.set(`${user.id}:${idemKey}`, jobId);
          return jsonResponse(res, 200, { job, creditsRemaining: user.credits });
        }

        const cost = taskType === 'demucs_stems' ? 5 : 2;
        if (user.credits < cost) {
          return jsonResponse(res, 402, { error: 'INSUFFICIENT_CREDITS', required: cost, credits: user.credits });
        }

        // Reserve credits before GPU worker execution
        user.credits -= cost;
        const jobId = `job_${crypto.randomBytes(6).toString('hex')}`;

        try {
          const result = await runCloudAudioAiWorker({
            taskType,
            language,
            simulateFailure: Boolean(body.simulateFailure),
          });
          // Purge temporary audio payload immediately after inference (never retained on server)
          aiHashCache.set(cacheKey, result);

          const job = {
            id: jobId,
            ownerId: user.id,
            taskType,
            status: 'completed',
            cacheHit: false,
            creditsCharged: cost,
            audioPurged: true,
            result,
          };
          aiJobs.set(jobId, job);
          if (idemKey) idempotencyLedger.set(`${user.id}:${idemKey}`, jobId);
          jsonResponse(res, 200, { job, creditsRemaining: user.credits });
        } catch (err) {
          // Auto-refund reserved credits on worker failure/timeout
          user.credits += cost;
          const job = {
            id: jobId,
            ownerId: user.id,
            taskType,
            status: 'failed_refunded',
            creditsCharged: 0,
            error: err instanceof Error ? err.message : String(err),
          };
          aiJobs.set(jobId, job);
          jsonResponse(res, 500, { job, creditsRemaining: user.credits });
        }
        return;
      }

      const jobMatch = path.match(/^\/v1\/ai\/jobs\/([a-zA-Z0-9_-]+)$/);
      if (req.method === 'GET' && jobMatch) {
        const user = getAuthUser(req);
        if (!user) return jsonResponse(res, 401, { error: 'Unauthorized' });
        const job = aiJobs.get(jobMatch[1]);
        if (!job || job.ownerId !== user.id) {
          return jsonResponse(res, 404, { error: 'Job not found' });
        }
        jsonResponse(res, 200, { job });
        return;
      }

      // Phase 4: Client Review Mode — Create shareable review link
      if (req.method === 'POST' && path === '/v1/reviews') {
        const user = getAuthUser(req);
        if (!user) return jsonResponse(res, 401, { error: 'Unauthorized' });
        const body = await readJsonBody(req);
        const projectId = String(body.projectId || '').trim();
        if (!projectId) {
          return jsonResponse(res, 400, { error: 'projectId is required' });
        }
        const expiresInHours = Math.max(1, Math.min(720, Number(body.expiresInHours || 72)));
        const expiresAtMs = Date.now() + expiresInHours * 3600 * 1000;
        const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
        const passcodeHash = passcode
          ? crypto.createHash('sha256').update(passcode).digest('hex')
          : null;
        const reviewId = `revlink_${crypto.randomBytes(6).toString('hex')}`;
        const markers = Array.isArray(body.markers) ? body.markers : [];
        const record = {
          id: reviewId,
          ownerId: user.id,
          projectId,
          title: String(body.title || 'Client Review Cut'),
          durationUs: Number.isSafeInteger(body.durationUs) ? Math.max(0, body.durationUs) : 0,
          canvas: body.canvas || { width: 1920, height: 1080, fps: 60 },
          passcodeHash,
          expiresAtMs,
          expiresAt: new Date(expiresAtMs).toISOString(),
          markers: markers.map((m) => ({ ...m })),
        };
        reviewLinks.set(reviewId, record);
        jsonResponse(res, 200, {
          reviewId,
          sharePath: `?review=${reviewId}`,
          expiresAt: record.expiresAt,
          hasPasscode: Boolean(passcodeHash),
          markers: record.markers,
        });
        return;
      }

      // Client Review Mode — Get or Post time-stamped markers
      const reviewMatch = path.match(/^\/v1\/reviews\/([a-zA-Z0-9_-]+)$/);
      const reviewMarkersMatch = path.match(/^\/v1\/reviews\/([a-zA-Z0-9_-]+)\/markers$/);
      const reviewResolveMatch = path.match(/^\/v1\/reviews\/([a-zA-Z0-9_-]+)\/markers\/([a-zA-Z0-9_-]+)$/);

      if (reviewMatch || reviewMarkersMatch) {
        const reviewId = (reviewMatch || reviewMarkersMatch)[1];
        const review = reviewLinks.get(reviewId);
        if (!review) {
          return jsonResponse(res, 404, { error: 'Review link not found' });
        }
        if (Date.now() > review.expiresAtMs) {
          return jsonResponse(res, 410, { error: 'REVIEW_EXPIRED' });
        }
        if (review.passcodeHash) {
          const supplied = String(
            req.headers['x-review-passcode'] || url.searchParams.get('passcode') || '',
          ).trim();
          const suppliedHash = supplied
            ? crypto.createHash('sha256').update(supplied).digest('hex')
            : '';
          if (suppliedHash !== review.passcodeHash) {
            return jsonResponse(res, 401, { error: 'PASSCODE_REQUIRED', hasPasscode: true });
          }
        }

        if (reviewMatch && req.method === 'GET') {
          jsonResponse(res, 200, {
            reviewId: review.id,
            projectId: review.projectId,
            title: review.title,
            durationUs: review.durationUs,
            canvas: review.canvas,
            expiresAt: review.expiresAt,
            hasPasscode: Boolean(review.passcodeHash),
            markers: review.markers,
          });
          return;
        }

        if (reviewMarkersMatch && req.method === 'POST') {
          const body = await readJsonBody(req);
          const timeUs = body.timeUs;
          const comment = String(body.comment || '').trim();
          const author = String(body.author || 'Client').trim() || 'Client';
          if (!Number.isSafeInteger(timeUs) || timeUs < 0) {
            return jsonResponse(res, 400, { error: 'timeUs must be a non-negative integer' });
          }
          if (!comment) {
            return jsonResponse(res, 400, { error: 'comment is required' });
          }
          const marker = {
            id: `rev_${crypto.randomBytes(5).toString('hex')}`,
            timeUs,
            author,
            comment,
            resolved: false,
            createdAt: new Date().toISOString(),
          };
          review.markers.push(marker);

          // Sync marker back into the stored cloud project if present
          const proj = projects.get(review.projectId);
          if (proj && proj.ownerId === review.ownerId) {
            const existingMarkers = Array.isArray(proj.doc.reviewMarkers) ? proj.doc.reviewMarkers : [];
            proj.doc = {
              ...proj.doc,
              reviewMarkers: [...existingMarkers, marker],
            };
          }

          jsonResponse(res, 200, { marker, markers: review.markers });
          return;
        }
      }

      if (reviewResolveMatch && req.method === 'PATCH') {
        const user = getAuthUser(req);
        if (!user) return jsonResponse(res, 401, { error: 'Unauthorized' });
        const [, reviewId, markerId] = reviewResolveMatch;
        const review = reviewLinks.get(reviewId);
        if (!review || review.ownerId !== user.id) {
          return jsonResponse(res, 404, { error: 'Review link not found' });
        }
        const marker = review.markers.find((m) => m.id === markerId);
        if (!marker) {
          return jsonResponse(res, 404, { error: 'Marker not found' });
        }
        const body = await readJsonBody(req);
        marker.resolved = Boolean(body.resolved);
        const proj = projects.get(review.projectId);
        if (proj && proj.ownerId === user.id && Array.isArray(proj.doc.reviewMarkers)) {
          proj.doc = {
            ...proj.doc,
            reviewMarkers: proj.doc.reviewMarkers.map((m) =>
              m.id === markerId ? { ...m, resolved: marker.resolved } : m,
            ),
          };
        }
        jsonResponse(res, 200, { marker, markers: review.markers });
        return;
      }

      jsonResponse(res, 404, { error: 'Not found' });
    } catch (err) {
      const status = (err && typeof err === 'object' && 'statusCode' in err && err.statusCode) || 400;
      jsonResponse(res, Number(status), {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  return server;
}
