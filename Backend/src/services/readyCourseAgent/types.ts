/**
 * Ready-made course agent - shared types and the error the admin routes turn into an HTTP status.
 * Exports: ReadyCourseError, RagSourceState, BuildStatus, readSourceState, BUILD_STALE_MS, SELF_PACED_START.
 */

export class ReadyCourseError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
    this.name = 'ReadyCourseError';
  }
}

export type BuildStatus = 'BUILDING' | 'READY' | 'FAILED';

/** CourseAgentConfig.ragSourceState: what each knowledge document looked like when the course was last built or updated from it. */
export type RagSourceState = Record<string, { hash: string; title: string; mentorDocumentId: string }>;

export function readSourceState(value: unknown): RagSourceState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: RagSourceState = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    const e = v as { hash?: unknown; title?: unknown; mentorDocumentId?: unknown };
    if (typeof e?.hash === 'string' && typeof e.mentorDocumentId === 'string') out[key] = { hash: e.hash, title: typeof e.title === 'string' ? e.title : key, mentorDocumentId: e.mentorDocumentId };
  }
  return out;
}

/** A build that has said BUILDING this long died with the server (deploy, restart): the admin may start it again. */
export const BUILD_STALE_MS = 30 * 60_000;

// Every lesson date is in the past on purpose: a ready-made course is self-paced, no lesson is ever "not open yet"
// (same convention as services/aiBusinessEnglish/courseSetup.ts).
export const SELF_PACED_START = new Date('2025-01-01T00:00:00Z');
