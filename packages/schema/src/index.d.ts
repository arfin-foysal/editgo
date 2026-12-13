export interface ReviewMarker {
  id: string;
  timeUs: number;
  author?: string;
  comment: string;
  resolved?: boolean;
  createdAt?: string;
}

export const TRACK_KINDS: readonly string[];
export const ASSET_TYPES: readonly string[];
export const EASING_TYPES: readonly string[];
export const ANIMATABLE_PROPERTIES: readonly string[];
export const DSL_OPS: readonly string[];

export function isSafeBundleUri(uri: string): boolean;

export function validateTimeline(
  timeline: unknown,
  options?: { strictBundleUris?: boolean },
): { ok: true } | { ok: false; errors: string[] };

export function validateDslBatch(
  payload: unknown,
): { ok: true } | { ok: false; errors: string[] };
