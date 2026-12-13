export interface CloudUser {
  id: string;
  email: string;
  provider: string;
  plan: 'free' | 'pro';
  credits: number;
}

export interface CloudResponse<T = Record<string, unknown>> {
  status: number;
  ok: boolean;
  data: T;
}

export function sha256BytesHex(bytes: Uint8Array): Promise<string>;
export function packAudioOnlyPayload(
  left48k: Float32Array,
  right48k?: Float32Array,
): { base64: string; bytes: Uint8Array };

export class EditGoCloudClient {
  constructor(baseUrl?: string);
  setToken(token: string | null): void;
  signIn(
    email: string,
    provider?: 'apple' | 'google' | 'email',
    plan?: 'free' | 'pro',
  ): Promise<CloudResponse<{ token: string; user: CloudUser }>>;
  getEntitlements(): Promise<
    CloudResponse<{ plan: 'free' | 'pro'; credits: number; maxExportRes: string; offlineGraceDays: number }>
  >;
  deleteAccount(): Promise<CloudResponse<{ deleted: boolean }>>;
  listTemplates(): Promise<CloudResponse<{ templates: Array<Record<string, unknown>> }>>;
  listProjects(): Promise<
    CloudResponse<{ projects: Array<{ projectId: string; title: string; revision: number; updatedAt: string }> }>
  >;
  fetchProject(projectId: string): Promise<
    CloudResponse<{ projectId: string; revision: number; updatedAt: string; timeline: unknown }>
  >;
  syncProject(
    projectId: string,
    timeline: unknown,
    expectedRevision: number,
  ): Promise<
    CloudResponse<{
      projectId?: string;
      revision?: number;
      timeline?: unknown;
      error?: string;
      serverRevision?: number;
      serverTimeline?: unknown;
    }>
  >;
  requestCopilotDsl(
    prompt: string,
    context?: Record<string, unknown>,
  ): Promise<
    CloudResponse<{
      batch: { transactionId: string; summary: string; commands: Array<Record<string, unknown>> };
    }>
  >;
  submitAudioAiJob(params: {
    taskType: 'whisper_captions' | 'demucs_stems';
    language?: string;
    left48k: Float32Array;
    right48k?: Float32Array;
    idempotencyKey?: string;
  }): Promise<
    CloudResponse<{
      job: { id: string; status: string; cacheHit: boolean; creditsCharged: number; result?: unknown };
      creditsRemaining: number;
    }>
  >;
}
