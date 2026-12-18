/**
 * Where the homepage study-group onboarding sends each role, and how it reads a class code. Every target is an
 * existing page: the group tool (Course Mentor, pages/dashboard/tools/course-mentor) for teachers and parents, its
 * join-by-code flow for students, the Terms page, and the Aia page for self-learners (via utils/aiaHosts.aiaLink).
 * Pure functions, no Next or icon imports, so `node --test` can load this file (__tests__/links.test.ts).
 */

const MENTOR = '/dashboard/tools/course-mentor';
/** Teacher dashboard with the "new group" form already open (?new=1 is read by that page). */
export const CREATE_GROUP_HREF = `${MENTOR}?new=1`;
/** Student home: my groups, the join form (prefilled from ?code=) and the pass card. */
export const LEARN_HREF = `${MENTOR}/learn`;
export const TERMS_HREF = '/terms';

/** Same rule as the Backend (courseMentorAgent/enrollmentService.joinCourseByCode): trim, upper-case, letters and digits only. */
export function normalizeClassCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Join codes are 7 characters today; the join endpoint accepts 4-20, so the homepage does too. */
export function isPlausibleClassCode(raw: string): boolean {
  const code = normalizeClassCode(raw);
  return code.length >= 4 && code.length <= 20;
}

export const learnCourseHref = (courseId: string) => `${LEARN_HREF}/${encodeURIComponent(courseId)}`;
/** The student page with the code filled in; ProtectedRoute and the register wizard keep the query through sign-in. */
export const learnWithCodeHref = (raw: string) => `${LEARN_HREF}?code=${encodeURIComponent(normalizeClassCode(raw))}`;

// ---- What a signed-out visitor was doing, kept across a full-page sign-in ----
// AuthModal's onSuccess lives in memory: email / Google sign-in resumes through it, but Facebook / GitHub leave the
// page (OAuth redirect, back on "/"). So the intent is also kept in sessionStorage for a few minutes and the
// homepage reopens the dialog where the visitor left off (never navigates on its own: a stale entry stays harmless).
// Storage is passed in (null on the server / when blocked) so node --test can run it.
export type PendingIntent = { intent: 'create'; role: 'teacher' | 'parent' } | { intent: 'join'; code: string };
type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const PENDING_KEY = 'cdc-study-group-pending';
export const PENDING_TTL_MS = 10 * 60 * 1000;

export function savePendingIntent(pending: PendingIntent, storage: StorageLike | null, now = Date.now()): void {
  try { storage?.setItem(PENDING_KEY, JSON.stringify({ ...pending, at: now })); } catch { /* storage full or blocked: the in-memory path still works */ }
}

export function clearPendingIntent(storage: StorageLike | null): void {
  try { storage?.removeItem(PENDING_KEY); } catch { /* blocked storage */ }
}

/** The saved intent, read once (it is removed either way); null when absent, expired or not one we wrote. */
export function takePendingIntent(storage: StorageLike | null, now = Date.now()): PendingIntent | null {
  let raw: string | null = null;
  try { raw = storage?.getItem(PENDING_KEY) ?? null; } catch { return null; }
  if (!raw) return null;
  clearPendingIntent(storage);
  try {
    const saved = JSON.parse(raw) as { intent?: unknown; role?: unknown; code?: unknown; at?: unknown };
    if (typeof saved.at !== 'number' || now - saved.at > PENDING_TTL_MS) return null;
    if (saved.intent === 'create') return { intent: 'create', role: saved.role === 'parent' ? 'parent' : 'teacher' };
    if (saved.intent === 'join' && typeof saved.code === 'string' && isPlausibleClassCode(saved.code)) return { intent: 'join', code: normalizeClassCode(saved.code) };
  } catch { /* not JSON */ }
  return null;
}

/** Translation key (studyGroups:student.errors.*) for a failed join, from the API's error code / HTTP status. */
export function joinErrorKey(err: unknown): string {
  const response = (err as { response?: { status?: number; data?: { code?: string } } })?.response;
  switch (response?.data?.code) {
    case 'BAD_CODE': return 'student.errors.badCode';
    case 'COURSE_NOT_ACTIVE': return 'student.errors.notActive';
    case 'GROUP_FULL':
    case 'COHORT_FULL': return 'student.errors.full';
    default: return response?.status === 429 ? 'student.errors.tooMany' : 'student.errors.generic';
  }
}
