/**
 * Learning access - "may this user learn this course right now, and on what basis?" (funnel: free trial and paid passes).
 * Exports: LearningAccessKind, CourseAccess, LearningPlan, resolveCourseAccess, resolveLearningPlan, accessIncludesCertification.
 *
 * One decision for the whole course area (curriculum, progress, assignments, discussion, exam, certificate, AI course tutor):
 *   ENROLLMENT     - a normal CourseEnrollment (purchase or admin grant): permanent, certification included;
 *   PASS_MONTHLY   - the 30-day pass: every course, the AI mentor and certification;
 *   PASS_PAYG      - the 7-day pay-as-you-go pass: ONE chosen course + the AI mentor, no certification;
 *   TRIAL          - the free 7-day trial (one per account, LearningTrial.userId is unique): the course chosen at activation + the text AI mentor
 *                    with the small daily limits of services/learning/learningTrialService.ts, no certification.
 * Passes and the trial never create a CourseEnrollment, so a later purchase cannot collide with them, and nothing the learner did
 * (lesson progress, mentor sessions, assignments) is deleted when the access ends: it is simply not reachable until they buy again.
 * Admin-team access is decided by the callers (they already look at User.adminRole).
 */
import { prisma } from '../../lib/prisma';

export type LearningAccessKind = 'ENROLLMENT' | 'PASS_MONTHLY' | 'PASS_PAYG' | 'TRIAL' | 'NONE';

export interface CourseAccess {
  allowed: boolean;
  kind: LearningAccessKind;
  /** When this basis ends (null = permanent or no access). */
  endsAt: Date | null;
}

export type LearningPlan = 'PASS' | 'TRIAL' | 'NONE';

export async function resolveCourseAccess(userId: string, courseId: string, now = new Date()): Promise<CourseAccess> {
  const enrollment = await prisma.courseEnrollment.findUnique({ where: { userId_courseId: { userId, courseId } }, select: { id: true } });
  if (enrollment) return { allowed: true, kind: 'ENROLLMENT', endsAt: null };

  const pass = await prisma.learningPass.findFirst({
    // No startsAt condition on purpose: a pass is active from the moment it is created, and startsAt is stamped by the database clock (rounded to the
    // millisecond, possibly a little ahead of this server's clock), so comparing it with Date.now() could hide a pass that was just paid for.
    where: { userId, endsAt: { gt: now }, OR: [{ kind: 'MONTHLY_30_DAY' }, { kind: 'PAYG_7_DAY', courseId }] },
    orderBy: { endsAt: 'desc' },
    select: { kind: true, endsAt: true },
  });
  if (pass) return { allowed: true, kind: pass.kind === 'MONTHLY_30_DAY' ? 'PASS_MONTHLY' : 'PASS_PAYG', endsAt: pass.endsAt };

  const trial = await prisma.learningTrial.findUnique({ where: { userId }, select: { courseId: true, endsAt: true } });
  if (trial && trial.endsAt > now && trial.courseId === courseId) return { allowed: true, kind: 'TRIAL', endsAt: trial.endsAt };

  return { allowed: false, kind: 'NONE', endsAt: null };
}

/** Which plan decides the AI mentor limits of a learner: a paid pass beats the trial. */
export async function resolveLearningPlan(userId: string, now = new Date()): Promise<LearningPlan> {
  const pass = await prisma.learningPass.findFirst({ where: { userId, endsAt: { gt: now } }, select: { id: true } });
  if (pass) return 'PASS';
  const trial = await prisma.learningTrial.findUnique({ where: { userId }, select: { endsAt: true } });
  return trial && trial.endsAt > now ? 'TRIAL' : 'NONE';
}

/** Exams and certificates are part of a purchase or the monthly pass, not of the trial or the 7-day pass. */
export function accessIncludesCertification(kind: LearningAccessKind): boolean {
  return kind === 'ENROLLMENT' || kind === 'PASS_MONTHLY';
}
