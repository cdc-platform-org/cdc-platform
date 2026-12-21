/**
 * Course generation from knowledge sources - the syllabus previews of the last hour, in memory.
 * Exports: rememberPreview, findPreviewByKey, getPreview, claimPreviewForBuild, releasePreviewClaim, runOnce, clearPreviews, PREVIEW_TTL_MS.
 *
 * Why in memory: a preview is an admin's repeat-click cache ("Generate Syllabus (Preview)" -> "Build Full Course" a minute later,
 * or the same preview clicked twice), not a shared artifact. The durable result is the built course itself (sections, lessons and
 * Lesson.generatedContent.ragDraft). A restart only means the admin generates the preview again. Same posture as the lesson
 * generation queue (learning/lessonGenerationJobs.ts). A cross-restart cache would need a table (a migration: owner decision).
 */
import type { SyllabusDraft } from './types';

export const PREVIEW_TTL_MS = 60 * 60_000;
const MAX_PREVIEWS = 100;

interface StoredPreview {
  key: string;
  draft: SyllabusDraft;
  storedAt: number;
  builtAt: number | null;
}

const previews = new Map<string, StoredPreview>();
const inFlight = new Map<string, Promise<SyllabusDraft>>();

const fresh = (p: StoredPreview) => Date.now() - p.storedAt < PREVIEW_TTL_MS;

function prune(): void {
  for (const [id, p] of previews) if (!fresh(p)) previews.delete(id);
  while (previews.size > MAX_PREVIEWS) previews.delete(previews.keys().next().value as string);
}

export function rememberPreview(key: string, draft: SyllabusDraft): void {
  prune();
  previews.set(draft.previewId, { key, draft, storedAt: Date.now(), builtAt: null });
}

/** A fresh, not yet built preview made from exactly the same input (same cache key), or null. */
export function findPreviewByKey(key: string): SyllabusDraft | null {
  for (const p of previews.values()) if (p.key === key && fresh(p) && p.builtAt === null) return p.draft;
  return null;
}

export function getPreview(previewId: string): SyllabusDraft | null {
  const p = previews.get(previewId);
  return p && fresh(p) ? p.draft : null;
}

/** Marks a preview as being built. false = unknown, expired or already built (a double click never builds twice). */
export function claimPreviewForBuild(previewId: string): boolean {
  const p = previews.get(previewId);
  if (!p || !fresh(p) || p.builtAt !== null) return false;
  p.builtAt = Date.now();
  return true;
}

/** A build that failed gives its preview back, so the admin can retry it. */
export function releasePreviewClaim(previewId: string): void {
  const p = previews.get(previewId);
  if (p) p.builtAt = null;
}

/** One generation per cache key at a time: a second click while the first is running waits for the same result. */
export function runOnce(key: string, run: () => Promise<SyllabusDraft>): Promise<SyllabusDraft> {
  const running = inFlight.get(key);
  if (running) return running;
  const started = run().finally(() => inFlight.delete(key));
  inFlight.set(key, started);
  return started;
}

/** Tests only. */
export function clearPreviews(): void {
  previews.clear();
  inFlight.clear();
}
