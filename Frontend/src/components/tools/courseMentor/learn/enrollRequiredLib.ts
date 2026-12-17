// Pure helpers of EnrollRequiredCard: reading the server's NOT_ENROLLED refusal and where its button leads.
// Backend: services/courseAgent/progressBridge.ts (403 + the catalog courseId of an AI-led course: no enrollment / pass / trial)
// and services/courseMentorAgent/enrollmentService.ts assertEnrolled (404, no courseId: never joined this mentor course).

const COURSE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** NOT_ENROLLED -> { courseId } (null = no catalog course to point at); any other error -> null. */
export function notEnrolledCourse(err: unknown): { courseId: string | null } | null {
  const data = (err as { response?: { data?: { code?: unknown; courseId?: unknown } } } | null)?.response?.data;
  if (data?.code !== 'NOT_ENROLLED') return null;
  return { courseId: typeof data.courseId === 'string' && COURSE_ID_RE.test(data.courseId) ? data.courseId : null };
}

/** The catalog course page (to enroll there) or, without one, the learner's course list (to join with a class code). */
export function enrollHref(courseId: string | null): string {
  return courseId ? `/courses/${encodeURIComponent(courseId)}` : '/dashboard/tools/course-mentor/learn';
}
