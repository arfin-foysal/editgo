/**
 * @editgo/ai-client — Shared Cloud Sync, Auth, Audio-only AI Uploader & Copilot Client.
 */

export async function sha256BytesHex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Downsamples 48kHz stereo PCM to lightweight 16kHz mono Int16 WAV payload
 * (reduces cloud upload bandwidth by ~85-90% compared to raw video upload).
 */
export function packAudioOnlyPayload(left48k, right48k) {
  const step = 3; // 48kHz -> 16kHz
  const outLen = Math.floor(left48k.length / step);
  const pcm16 = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const idx = i * step;
    const mono = 0.5 * (left48k[idx] + (right48k ? right48k[idx] : left48k[idx]));
    pcm16[i] = Math.max(-32768, Math.min(32767, Math.round(mono * 32767)));
  }
  const u8 = new Uint8Array(pcm16.buffer);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) {
    bin += String.fromCharCode(...u8.subarray(i, i + chunk));
  }
  return { base64: btoa(bin), bytes: u8 };
}

export class EditGoCloudClient {
  constructor(baseUrl = '') {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.token = null;
  }

  setToken(token) {
    this.token = token;
  }

  async request(path, options = {}) {
    const headers = {
      'Content-Type': 'application/json',
      ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      ...(options.headers || {}),
    };
    const res = await fetch(`${this.baseUrl}${path}`, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, data };
  }

  async signIn(email, provider = 'email', plan = 'pro') {
    const r = await this.request('/v1/auth/session', {
      method: 'POST',
      body: JSON.stringify({ email, provider, plan }),
    });
    if (r.ok && r.data?.token) {
      this.token = r.data.token;
    }
    return r;
  }

  async getEntitlements() {
    return this.request('/v1/entitlements', { method: 'GET' });
  }

  async deleteAccount() {
    const r = await this.request('/v1/account', { method: 'DELETE' });
    if (r.ok) this.token = null;
    return r;
  }

  async listTemplates() {
    return this.request('/v1/templates', { method: 'GET' });
  }

  async listProjects() {
    return this.request('/v1/projects', { method: 'GET' });
  }

  async fetchProject(projectId) {
    return this.request(`/v1/projects/${encodeURIComponent(projectId)}`, { method: 'GET' });
  }

  async syncProject(projectId, timeline, expectedRevision) {
    return this.request(`/v1/projects/${encodeURIComponent(projectId)}`, {
      method: 'PUT',
      body: JSON.stringify({ timeline, expectedRevision }),
    });
  }

  async requestCopilotDsl(prompt, context) {
    return this.request('/v1/ai/copilot', {
      method: 'POST',
      body: JSON.stringify({ prompt, context }),
    });
  }

  async submitAudioAiJob({ taskType, language = 'en', left48k, right48k, idempotencyKey }) {
    const { base64, bytes } = packAudioOnlyPayload(left48k, right48k);
    const audioSha256 = await sha256BytesHex(bytes);
    return this.request('/v1/ai/jobs', {
      method: 'POST',
      body: JSON.stringify({
        taskType,
        language,
        audioBase64: base64,
        audioSha256,
        idempotencyKey: idempotencyKey || `${taskType}_${audioSha256.slice(0, 12)}_${Date.now()}`,
      }),
    });
  }

  async createReviewLink({ projectId, title, durationUs, canvas, passcode, expiresInHours = 72, markers = [] }) {
    return this.request('/v1/reviews', {
      method: 'POST',
      body: JSON.stringify({ projectId, title, durationUs, canvas, passcode, expiresInHours, markers }),
    });
  }

  async getReviewLink(reviewId, passcode = '') {
    return this.request(`/v1/reviews/${encodeURIComponent(reviewId)}`, {
      method: 'GET',
      headers: passcode ? { 'X-Review-Passcode': passcode } : {},
    });
  }

  async addReviewMarker(reviewId, { timeUs, author, comment }, passcode = '') {
    return this.request(`/v1/reviews/${encodeURIComponent(reviewId)}/markers`, {
      method: 'POST',
      headers: passcode ? { 'X-Review-Passcode': passcode } : {},
      body: JSON.stringify({ timeUs, author, comment }),
    });
  }

  async resolveReviewMarker(reviewId, markerId, resolved) {
    return this.request(
      `/v1/reviews/${encodeURIComponent(reviewId)}/markers/${encodeURIComponent(markerId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ resolved }),
      },
    );
  }
}
