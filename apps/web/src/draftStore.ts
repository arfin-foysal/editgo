import type { TimelineDoc } from './timelineEngine';

const DRAFT_STORAGE_KEY = 'editgo.phase1.draft.v1';

export function saveDraftToStorage(doc: TimelineDoc): void {
  try {
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(doc));
  } catch {
    // Ignore quota errors in private browsing
  }
}

export function loadDraftFromStorage(): TimelineDoc | null {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TimelineDoc;
    if (parsed && parsed.schemaVersion === '1.0.0' && Array.isArray(parsed.tracks)) {
      return parsed;
    }
  } catch {
    // Ignore malformed draft
  }
  return null;
}

export function clearDraftFromStorage(): void {
  try {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
