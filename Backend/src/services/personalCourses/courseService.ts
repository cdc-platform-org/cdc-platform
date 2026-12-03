/**
 * Personal courses - writing: build a course from the screening, change its priority, archive it.
 * Exports: createCourse, setPriority, archiveCourse, lockCourseList.
 *
 * Order of work in createCourse: check the plan and the chosen priority (deterministic, nothing is paid for a refusal) -> ONE metered
 * AI call writes the syllabus from the knowledge base (generation.ts) -> only then ONE transaction stores the course, its modules and
 * lessons. A failed or rate-limited AI call therefore leaves nothing behind.
 * Every change of a learner's course list (build, move) runs under lockCourseList() and RE-COUNTS the lists inside the transaction
 * (placement.ts): the syllabus takes ~30 s to write, so the counts seen before the AI call can be stale by the time it is stored, and
 * two tabs must not push the lists past their caps. The partial unique index "one FOCUS_NOW per user" stays the last line of defence.
 * "Swap" never deletes anything: the course that loses the focus slot keeps its progress and moves to ACTIVE or BACKLOG.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import type { CreateCourseInput } from '../../schemas/personalCourseSchemas';
import { countsOf, currentFocus, getCourseDetail, ownedCourse, toDateOnly } from './board';
import { buildOutline } from './generation';
import { recordGoalGap } from './knowledge';
import { PersonalPlan, resolvePersonalPlan, upgradeOffers } from './plan';
import { placeCourse, planRequired } from './placement';
import { adviseSlot, daysUntil } from './priority';
import { Outline, PersonalCourseError, Priority } from './types';

type Tx = Prisma.TransactionClient;
const TX_OPTIONS = { timeout: 15_000 } as const;

/** One learner's course list changes one request at a time (a transaction-scoped advisory lock, released at commit / rollback). */
export async function lockCourseList(tx: Tx, userId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`personal_courses:${userId}`}))`;
}

const isUniqueViolation = (err: unknown): boolean => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
const focusOccupied = async (userId: string, excludeId?: string) =>
  new PersonalCourseError(409, 'Another course holds the focus slot.', 'FOCUS_OCCUPIED', { currentFocus: await currentFocus(userId, excludeId), offers: upgradeOffers() });

interface StoreArgs {
  userId: string;
  input: CreateCourseInput;
  plan: PersonalPlan;
  outline: Outline;
  sources: string[];
  grounded: boolean;
  recommended: Priority;
  reason: string;
  deadline: Date | null;
}

async function storeCourse(a: StoreArgs): Promise<{ id: string; priority: Priority }> {
  return prisma.$transaction(async (tx) => {
    await lockCourseList(tx, a.userId);
    // Fresh counts under the lock: a build that lost the focus slot to a parallel request is kept as an idea (if that list has room).
    const counts = await countsOf(a.userId, undefined, tx);
    const placed = placeCourse({ plan: a.plan, counts, target: a.input.priority, swap: a.input.swap, focusBusy: 'SAVE_AS_IDEA', creating: true, currentFocus: null });
    // Free the focus slot first (partial unique index), then place the new course in it.
    if (placed.demoteFocusTo) {
      await tx.personalCourse.updateMany({ where: { userId: a.userId, status: 'ACTIVE', priority: 'FOCUS_NOW' }, data: { priority: placed.demoteFocusTo } });
    }
    const course = await tx.personalCourse.create({
      data: {
        userId: a.userId,
        title: a.outline.title,
        goal: a.input.goal,
        experienceLevel: a.input.experienceLevel,
        experienceNote: a.input.experienceNote || null,
        deadlineAt: a.deadline,
        deadlineNote: a.input.deadlineNote || null,
        language: a.input.language,
        priority: placed.priority,
        recommendedPriority: a.recommended,
        priorityReason: a.reason,
        summary: a.outline.summary || null,
        grounded: a.grounded,
        sources: a.sources,
      },
    });
    let order = 0;
    for (const [mi, m] of a.outline.modules.entries()) {
      const mod = await tx.personalCourseModule.create({ data: { courseId: course.id, orderIndex: mi, title: m.title, summary: m.summary } });
      await tx.personalCourseLesson.createMany({
        data: m.lessons.map((l) => ({ courseId: course.id, moduleId: mod.id, orderIndex: order++, title: l.title, objective: l.objective, minutes: l.minutes })),
      });
    }
    return { id: course.id, priority: placed.priority };
  }, TX_OPTIONS);
}

export async function createCourse(userId: string, input: CreateCourseInput, now = new Date()) {
  const plan = await resolvePersonalPlan(userId, now);
  if (plan.tier === 'NONE') throw planRequired();

  const deadline = toDateOnly(input.deadlineAt);
  const counts = await countsOf(userId);
  // Fail fast: a refusal (no room, focus slot taken, parallel needs the monthly pass) costs nothing. The same rule runs again under the lock below.
  placeCourse({ plan, counts, target: input.priority, swap: input.swap, focusBusy: 'ASK', creating: true, currentFocus: counts.focus > 0 ? await currentFocus(userId) : null });
  const advice = adviseSlot({ plan, counts, urgency: input.urgency, deadline, now });

  // The one AI call (checks the daily caps and the 35 GEL monthly budget first). Nothing is stored yet.
  const { outline, passages } = await buildOutline(userId, {
    goal: input.goal,
    experienceLevel: input.experienceLevel,
    experienceNote: input.experienceNote || null,
    language: input.language,
    daysLeft: daysUntil(deadline, now),
    deadlineNote: input.deadlineNote || null,
  });
  // No material on the topic: the course is still built, and the topic goes to the admins' "resources to add" list.
  if (passages.length === 0) await recordGoalGap(input.goal, input.language, outline.modules.map((m) => m.title));

  let stored: { id: string; priority: Priority };
  try {
    stored = await storeCourse({ userId, input, plan, outline, sources: [...new Set(passages.map((p) => p.source))].slice(0, 5), grounded: passages.length > 0, recommended: advice.recommended, reason: advice.reason, deadline });
  } catch (err) {
    if (isUniqueViolation(err)) throw await focusOccupied(userId);
    throw err;
  }
  return { ...(await getCourseDetail(userId, stored.id, now)), priorityAdjusted: stored.priority !== input.priority };
}

export async function setPriority(userId: string, courseId: string, target: Priority, swap: boolean, now = new Date()) {
  const course = await ownedCourse(userId, courseId);
  if (course.status !== 'ACTIVE') throw new PersonalCourseError(409, 'Only an open course can change its priority.', 'COURSE_CLOSED');
  if (course.priority === target) return getCourseDetail(userId, courseId, now);

  const plan = await resolvePersonalPlan(userId, now);
  try {
    await prisma.$transaction(async (tx) => {
      await lockCourseList(tx, userId);
      // Re-read under the lock: another request may have archived, finished or moved this course meanwhile.
      const fresh = await tx.personalCourse.findFirst({ where: { id: courseId, userId, status: 'ACTIVE' }, select: { priority: true } });
      if (!fresh) throw new PersonalCourseError(409, 'Only an open course can change its priority.', 'COURSE_CLOSED');
      if (fresh.priority === target) return;
      const counts = await countsOf(userId, courseId, tx);
      const focus = counts.focus > 0 ? await currentFocus(userId, courseId, tx) : null;
      const placed = placeCourse({ plan, counts, target, swap, focusBusy: 'ASK', creating: false, currentFocus: focus });
      if (placed.demoteFocusTo) {
        await tx.personalCourse.updateMany({ where: { userId, status: 'ACTIVE', priority: 'FOCUS_NOW', id: { not: courseId } }, data: { priority: placed.demoteFocusTo } });
      }
      await tx.personalCourse.update({ where: { id: courseId }, data: { priority: placed.priority, lastActivityAt: now } });
    }, TX_OPTIONS);
  } catch (err) {
    if (isUniqueViolation(err)) throw await focusOccupied(userId, courseId);
    throw err;
  }
  return getCourseDetail(userId, courseId, now);
}

/** Soft delete: the course leaves every list and frees its slot, the rows stay (the learner's data is never destroyed here). */
export async function archiveCourse(userId: string, courseId: string): Promise<{ archived: true }> {
  await ownedCourse(userId, courseId);
  await prisma.$transaction(async (tx) => {
    await lockCourseList(tx, userId);
    await tx.personalCourse.update({ where: { id: courseId }, data: { status: 'ARCHIVED' } });
  }, TX_OPTIONS);
  return { archived: true };
}
