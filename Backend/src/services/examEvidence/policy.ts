/**
 * Exam violation evidence - the rules in one place: the on/off switch, retention, size and rate limits, severity.
 * Exports: EVIDENCE_* limits (per attempt, per exam, size, cooldown, grace windows), EVIDENCE_REASON_CODES, EvidenceReason, isExamEvidenceEnabled, evidenceRetentionDays, evidenceSeverity.
 *
 * The feature is OFF unless EXAM_EVIDENCE_ENABLED=true, so it can ship dark and be switched on once the privacy notice is live.
 * The browser keeps its own copy of the cooldown and cap (Frontend src/components/exam/evidence) only to avoid useless
 * uploads; THESE are the limits that count - a script calling the API directly is held to them.
 */
import { ProctoringEventType } from '@prisma/client';

/** Largest stored picture. A 640 px webcam frame at quality ~60 is usually 20-50 KB; this leaves a wide margin. */
export const EVIDENCE_MAX_BYTES = 150 * 1024;
/** Longest edge of the stored picture - enough to recognise a face or a second person, too small to read a document. */
export const EVIDENCE_MAX_EDGE = 640;
/** Raw upload cap, checked while the request is received (before any decoding). The browser sends well under this. */
export const EVIDENCE_UPLOAD_LIMIT_BYTES = 400 * 1024;
/** One picture per violation type per this long: a student who stays out of frame does not produce a picture every second. */
export const EVIDENCE_COOLDOWN_MS = 20_000;
/** Pictures kept per exam attempt, however many violations happen. */
export const EVIDENCE_MAX_PER_ATTEMPT = 40;
/**
 * Pictures kept per exam (all attempts together). Anyone with the exam link can open new attempts, so the per-attempt cap alone
 * does not bound storage; a class of 100 students at the per-attempt cap is 4000, this leaves room for that and no more.
 * Checked without a lock across attempts, so a burst of parallel uploads can overshoot it slightly - it is a ceiling, not a count.
 */
export const EVIDENCE_MAX_PER_SESSION = 5000;
/**
 * Fair share once the exam-wide ceiling above is reached: an attempt that has fewer pictures than this still gets them. Without it,
 * someone with the exam link could open many attempts, fill the ceiling and make every real student's violation pictures be
 * refused (the exam-wide count says nothing about who filled it). Bounded by EVIDENCE_HARD_MAX_PER_SESSION.
 */
export const EVIDENCE_RESERVED_PER_ATTEMPT = 5;
/** Absolute ceiling per exam, fair share included: the storage bound however many attempts are opened. */
export const EVIDENCE_HARD_MAX_PER_SESSION = 10_000;
/** Extra time after the exam's own duration during which an unfinished attempt may still send pictures (slow network, late submit). */
export const EVIDENCE_GRACE_MS = 5 * 60 * 1000;
/** A picture may arrive this long AFTER the attempt was submitted: the violation that ends the exam (3rd strike) submits in the same tick. */
export const EVIDENCE_AFTER_SUBMIT_MS = 60 * 1000;
/** Rows handled per round by the delete/purge loop. */
export const EVIDENCE_PURGE_BATCH = 200;
/** Blob deletions in flight at once during a delete/purge round. */
export const EVIDENCE_DELETE_PARALLEL = 20;
/** How long a viewing link works. Short on purpose: the link is minted again on every click. */
export const EVIDENCE_LINK_MINUTES = 5;
/** A frame is attached to the violation row the browser logged this recently (the row and the frame arrive separately). */
export const EVIDENCE_EVENT_MATCH_MS = 60_000;

export const EVIDENCE_REASON_CODES = [
  'tab_hidden',
  'window_blur',
  'fullscreen_exit',
  'paste',
  'no_face',
  'multiple_faces',
  'face_off_center',
  'voice_level',
] as const;
export type EvidenceReason = (typeof EVIDENCE_REASON_CODES)[number];

const DEFAULT_RETENTION_DAYS = 30;

export function isExamEvidenceEnabled(): boolean {
  return process.env.EXAM_EVIDENCE_ENABLED === 'true';
}

/** Days a picture is kept after it was taken (default 30, from EXAM_EVIDENCE_RETENTION_DAYS, clamped to 1..365). */
export function evidenceRetentionDays(): number {
  const raw = Number(process.env.EXAM_EVIDENCE_RETENTION_DAYS);
  if (!Number.isFinite(raw) || raw < 1) return DEFAULT_RETENTION_DAYS;
  return Math.min(365, Math.floor(raw));
}

export type EvidenceSeverity = 'LOW' | 'MEDIUM' | 'HIGH';

/**
 * Decided on the server from the violation type, never taken from the browser.
 * HIGH = another person in frame. MEDIUM = leaving the exam or the camera (what the exam already counts as a strike, or a
 * missing face). LOW = signals that fire on normal behaviour in a classroom (looking down at paper, a voice nearby).
 */
export function evidenceSeverity(type: ProctoringEventType): EvidenceSeverity {
  switch (type) {
    case 'MULTIPLE_FACES':
      return 'HIGH';
    case 'LOOKING_AWAY':
    case 'BACKGROUND_VOICE':
      return 'LOW';
    default:
      return 'MEDIUM';
  }
}
