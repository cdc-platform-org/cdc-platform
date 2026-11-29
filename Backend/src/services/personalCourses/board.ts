/**
 * Personal courses - reading: the learner's board (Focus now / Active / Backlog), one course with its syllabus, Aia's advice for a new goal.
 * Exports: CourseCard, getBoard, getCourseDetail, adviseNewCourse, countsOf, currentFocus, toDateOnly, ownedCourse, publicPlan.
 *
 * Every query carries the caller's userId: a course of someone else is a plain 404 (never 403), so ids reveal nothing.
 * Whether a course can be learned right now is DERIVED here from the learner's plan (plan.ts) - nothing is stored, so a pass that
 * ends only makes courses read-only syllabi until access returns.
 */
import { Prisma, PersonalCourse } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import type { Screening } from '../../schemas/personalCourseSchemas';
import { PersonalPlan, PersonalTier, resolvePersonalPlan, upgradeOffers } from './plan';
import { Counts, LockReason, adviseSlot, allowedPriorities, daysUntil, lockReasonOf, nextStepOf } from './priority';
import { LIMITS, PersonalCourseError } from './types';

export const toDateOnly = (s: string | null | undefined): Date | null => (s ? new Date(`${s}T00:00:00.000Z`) : null);
const dateString = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

export const publicPlan = (plan: PersonalPlan) => ({ tier: plan.tier, basis: plan.basis, endsAt: plan.endsAt?.toISOString() ?? null });

export interface CourseCard {
  id: string;
  title: string;
  goal: string;
  priority: PersonalCourse['priority'];
  recommendedPriority: PersonalCourse['recommendedPriority'];
  priorityReason: string | null;
  status: PersonalCourse['status'];
  language: string;
  grounded: boolean;
  progressPercent: number;
  deadlineAt: string | null;
  daysLeft: number | null;
  lessonCount: number;
  completedLessons: number;
  /** Why it cannot be learned right now (null = it can). */
  lockReason: LockReason | null;
  canLearn: boolean;
  createdAt: string;
  lastActivityAt: string;
}

// The global client or the one of a running transaction (the course lists are re-counted under the learner's lock).
type Db = Pick<Prisma.TransactionClient, 'personalCourse'>;

/** Open (ACTIVE status) courses per priority; `excludeId` leaves out the course that is being changed. */
export async function countsOf(userId: string, excludeId?: string, db: Db = prisma): Promise<Counts> {
  const rows = await db.personalCourse.groupBy({ by: ['priority'], where: { userId, status: 'ACTIVE', ...(excludeId ? { id: { not: excludeId } } : {}) }, _count: { _all: true } });
  const of = (p: string) => rows.find((r) => r.priority === p)?._count._all ?? 0;
  const counts = { focus: of('FOCUS_NOW'), active: of('ACTIVE'), backlog: of('BACKLOG') };
  return { ...counts, open: counts.focus + counts.active + counts.backlog };
}

export async function currentFocus(userId: string, excludeId?: string, db: Db = prisma): Promise<{ id: string; title: string } | null> {
  return db.personalCourse.findFirst({ where: { userId, status: 'ACTIVE', priority: 'FOCUS_NOW', ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true, title: true } });
}

/** The caller's own course; anything else is a 404. */
export async function ownedCourse(userId: string, courseId: string): Promise<PersonalCourse> {
  const course = await prisma.personalCourse.findFirst({ where: { id: courseId, userId } });
  if (!course) throw new PersonalCourseError(404, 'No such course.', 'NOT_FOUND');
  return course;
}

async function lessonStats(courseIds: string[]): Promise<Map<string, { total: number; done: number }>> {
  const map = new Map<string, { total: number; done: number }>();
  if (courseIds.length === 0) return map;
  const [all, done] = await Promise.all([
    prisma.personalCourseLesson.groupBy({ by: ['courseId'], where: { courseId: { in: courseIds } }, _count: { _all: true } }),
    prisma.personalCourseLesson.groupBy({ by: ['courseId'], where: { courseId: { in: courseIds }, completedAt: { not: null } }, _count: { _all: true } }),
  ]);
  for (const r of all) map.set(r.courseId, { total: r._count._all, done: 0 });
  for (const r of done) map.set(r.courseId, { total: map.get(r.courseId)?.total ?? 0, done: r._count._all });
  return map;
}

function toCard(row: PersonalCourse, stats: { total: number; done: number } | undefined, tier: PersonalTier, now: Date): CourseCard {
  const lockReason = lockReasonOf(row, tier);
  return {
    id: row.id,
    title: row.title,
    goal: row.goal,
    priority: row.priority,
    recommendedPriority: row.recommendedPriority,
    priorityReason: row.priorityReason,
    status: row.status,
    language: row.language,
    grounded: row.grounded,
    progressPercent: row.progressPercent,
    deadlineAt: dateString(row.deadlineAt),
    daysLeft: daysUntil(row.deadlineAt, now),
    lessonCount: stats?.total ?? 0,
    completedLessons: stats?.done ?? 0,
    lockReason,
    canLearn: lockReason === null,
    createdAt: row.createdAt.toISOString(),
    lastActivityAt: row.lastActivityAt.toISOString(),
  };
}

const GROUP_ORDER: Record<string, number> = { FOCUS_NOW: 0, ACTIVE: 1, BACKLOG: 2 };

export async function getBoard(userId: string, now = new Date()) {
  const [plan, rows] = await Promise.all([
    resolvePersonalPlan(userId, now),
    prisma.personalCourse.findMany({ where: { userId, status: { not: 'ARCHIVED' } }, orderBy: { createdAt: 'asc' } }),
  ]);
  const stats = await lessonStats(rows.map((r) => r.id));
  const cards = rows
    .map((r) => toCard(r, stats.get(r.id), plan.tier, now))
    // Focus first, then parallel, then ideas; finished courses last.
    .sort((a, b) => (a.status === 'COMPLETED' ? 3 : GROUP_ORDER[a.priority]) - (b.status === 'COMPLETED' ? 3 : GROUP_ORDER[b.priority]));

  const open = cards.filter((c) => c.status === 'ACTIVE');
  const focus = open.find((c) => c.priority === 'FOCUS_NOW') ?? null;

  // Aia's daily proposal: the next lesson of the focus course, with the pace that meets its deadline.
  let nextStep = null;
  if (focus?.canLearn) {
    const lessons = await prisma.personalCourseLesson.findMany({ where: { courseId: focus.id }, orderBy: { orderIndex: 'asc' }, select: { id: true, title: true, completedAt: true, module: { select: { title: true } } } });
    const step = nextStepOf(lessons.map((l) => ({ id: l.id, title: l.title, moduleTitle: l.module.title, completedAt: l.completedAt })), toDateOnly(focus.deadlineAt), now);
    nextStep = step ? { courseId: focus.id, courseTitle: focus.title, ...step } : null;
  }

  // Nothing in focus and an idea waiting: Aia offers to start the most pressing one (never starts it by itself).
  let suggestion = null;
  if (!focus && plan.tier !== 'NONE') {
    const idea = open
      .filter((c) => c.priority === 'BACKLOG')
      .sort((a, b) => (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity) || a.createdAt.localeCompare(b.createdAt))[0];
    if (idea) suggestion = { courseId: idea.id, title: idea.title, daysLeft: idea.daysLeft };
  }

  const counts = { focus: open.filter((c) => c.priority === 'FOCUS_NOW').length, active: open.filter((c) => c.priority === 'ACTIVE').length, backlog: open.filter((c) => c.priority === 'BACKLOG').length };
  return {
    plan: publicPlan(plan),
    offers: upgradeOffers(),
    courses: cards,
    nextStep,
    suggestion,
    counts,
    limits: { activeParallel: LIMITS.activeParallel, backlog: plan.tier === 'MONTHLY' ? LIMITS.backlogMonthly : LIMITS.backlogSingle, totalOpen: LIMITS.totalOpen },
    canCreate: allowedPriorities(plan.tier, { ...counts, open: counts.focus + counts.active + counts.backlog }).length > 0,
  };
}

export async function getCourseDetail(userId: string, courseId: string, now = new Date()) {
  const row = await ownedCourse(userId, courseId);
  if (row.status === 'ARCHIVED') throw new PersonalCourseError(404, 'No such course.', 'NOT_FOUND');
  const [plan, stats, modules] = await Promise.all([
    resolvePersonalPlan(userId, now),
    lessonStats([row.id]),
    prisma.personalCourseModule.findMany({
      where: { courseId: row.id },
      orderBy: { orderIndex: 'asc' },
      include: { lessons: { orderBy: { orderIndex: 'asc' }, select: { id: true, orderIndex: true, title: true, objective: true, minutes: true, completedAt: true, quizScore: true, contentAt: true } } },
    }),
  ]);
  const sources = Array.isArray(row.sources) ? (row.sources as string[]) : [];
  return {
    course: toCard(row, stats.get(row.id), plan.tier, now),
    plan: publicPlan(plan),
    offers: upgradeOffers(),
    summary: row.summary,
    experienceLevel: row.experienceLevel,
    sources,
    modules: modules.map((m) => ({
      id: m.id,
      title: m.title,
      summary: m.summary,
      lessons: m.lessons.map((l) => ({ id: l.id, title: l.title, objective: l.objective, minutes: l.minutes, completed: l.completedAt !== null, quizScore: l.quizScore, opened: l.contentAt !== null })),
    })),
  };
}

/** Aia's priority advice for a goal described in the screening - deterministic, no AI call, no cost. */
export async function adviseNewCourse(userId: string, input: Screening, now = new Date()) {
  const plan = await resolvePersonalPlan(userId, now);
  const counts = await countsOf(userId);
  const advice = adviseSlot({ plan, counts, urgency: input.urgency, deadline: toDateOnly(input.deadlineAt), now });
  return { plan: publicPlan(plan), advice, currentFocus: await currentFocus(userId), counts, offers: upgradeOffers(), canCreate: plan.tier !== 'NONE' && advice.allowed.length > 0 };
}
