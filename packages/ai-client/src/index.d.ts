export interface ReviewMarkerDto {
  id: string;
  timeUs: number;
  author: string;
  comment: string;
  resolved: boolean;
  createdAt: string;
}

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
  createReviewLink(params: {
    projectId: string;
    title: string;
    durationUs: number;
    canvas: Record<string, unknown>;
    passcode?: string;
    expiresInHours?: number;
    markers?: Array<Partial<ReviewMarkerDto> | Record<string, unknown>>;
  }): Promise<
    CloudResponse<{
      reviewId: string;
      sharePath: string;
      expiresAt: string;
      hasPasscode: boolean;
      markers: ReviewMarkerDto[];
    }>
  >;
  getReviewLink(
    reviewId: string,
    passcode?: string,
  ): Promise<
    CloudResponse<{
      reviewId: string;
      projectId: string;
      title: string;
      durationUs: number;
      canvas: { width: number; height: number; fps: number };
      expiresAt: string;
      hasPasscode: boolean;
      markers: ReviewMarkerDto[];
      error?: string;
    }>
  >;
  addReviewMarker(
    reviewId: string,
    marker: { timeUs: number; author: string; comment: string },
    passcode?: string,
  ): Promise<CloudResponse<{ marker: ReviewMarkerDto; markers: ReviewMarkerDto[] }>>;
  resolveReviewMarker(
    reviewId: string,
    markerId: string,
    resolved: boolean,
  ): Promise<CloudResponse<{ marker: ReviewMarkerDto; markers: ReviewMarkerDto[] }>>;
}
