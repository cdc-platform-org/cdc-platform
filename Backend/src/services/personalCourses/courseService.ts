/**
 * Personal courses - writing: build a course from the screening, change its priority, archive it.
 * Exports: createCourse, setPriority, archiveCourse.
 *
 * Order of work in createCourse: check the plan and the chosen priority (deterministic) -> ONE metered AI call writes the syllabus
 * from the knowledge base (generation.ts) -> only then ONE transaction stores the course, its modules and lessons. A failed or
 * rate-limited AI call therefore leaves nothing behind. The partial unique index "one FOCUS_NOW per user" is the last line of
 * defence: two clicks at the same instant cannot both take the focus slot (the loser is saved as BACKLOG and told so).
 * "Swap" never deletes anything: the course that loses the focus slot keeps its progress and moves to ACTIVE (monthly pass) or BACKLOG.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import type { CreateCourseInput } from '../../schemas/personalCourseSchemas';
import { countsOf, currentFocus, getCourseDetail, ownedCourse, toDateOnly } from './board';
import { buildOutline } from './generation';
import { recordGoalGap } from './knowledge';
import { PersonalPlan, resolvePersonalPlan, upgradeOffers } from './plan';
import { Counts, adviseSlot, daysUntil } from './priority';
import { LIMITS, Outline, PersonalCourseError, Priority } from './types';

/** Where the course that gives up the focus slot goes: next to the focus course with a monthly pass, otherwise into the backlog. */
function demotionTarget(plan: PersonalPlan, counts: Counts): Priority {
  if (plan.tier === 'MONTHLY' && counts.active < LIMITS.activeParallel) return 'ACTIVE';
  const cap = plan.tier === 'MONTHLY' ? LIMITS.backlogMonthly : LIMITS.backlogSingle;
  if (counts.backlog < cap) return 'BACKLOG';
  throw new PersonalCourseError(409, 'The list of saved ideas is full; archive one first.', 'BACKLOG_FULL', { offers: upgradeOffers() });
}

const planRequired = () => new PersonalCourseError(402, 'Start the free trial or choose a pass to build and learn a course.', 'PLAN_REQUIRED', { offers: upgradeOffers() });

const isUniqueViolation = (err: unknown): boolean => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

interface StoreArgs {
  userId: string;
  input: CreateCourseInput;
  outline: Outline;
  sources: string[];
  grounded: boolean;
  priority: Priority;
  demoteFocusTo: Priority | null;
  recommended: Priority;
  reason: string;
  deadline: Date | null;
}

async function storeCourse(a: StoreArgs): Promise<string> {
  return prisma.$transaction(async (tx) => {
    // Free the focus slot first (partial unique index), then place the new course in it.
    if (a.priority === 'FOCUS_NOW' && a.demoteFocusTo) {
      await tx.personalCourse.updateMany({ where: { userId: a.userId, status: 'ACTIVE', priority: 'FOCUS_NOW' }, data: { priority: a.demoteFocusTo } });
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
        priority: a.priority,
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
    return course.id;
  });
}

export async function createCourse(userId: string, input: CreateCourseInput, now = new Date()) {
  const plan = await resolvePersonalPlan(userId, now);
  if (plan.tier === 'NONE') throw planRequired();

  const deadline = toDateOnly(input.deadlineAt);
  const counts = await countsOf(userId);
  const advice = adviseSlot({ plan, counts, urgency: input.urgency, deadline, now });
  if (advice.allowed.length === 0) throw new PersonalCourseError(409, 'You have reached the limit of open courses; archive one first.', 'COURSE_LIMIT');
  if (!advice.allowed.includes(input.priority)) throw new PersonalCourseError(409, 'This priority is not available on your current plan.', 'PRIORITY_NOT_ALLOWED', { allowed: advice.allowed, offers: upgradeOffers() });

  let demoteFocusTo: Priority | null = null;
  if (input.priority === 'FOCUS_NOW' && counts.focus > 0) {
    if (!input.swap) throw new PersonalCourseError(409, 'Another course holds the focus slot.', 'FOCUS_OCCUPIED', { currentFocus: await currentFocus(userId), offers: upgradeOffers() });
    demoteFocusTo = demotionTarget(plan, counts);
  }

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

  const base = { userId, input, outline, sources: [...new Set(passages.map((p) => p.source))].slice(0, 5), grounded: passages.length > 0, recommended: advice.recommended, reason: advice.reason, deadline };
  let priority: Priority = input.priority;
  let id: string;
  try {
    id = await storeCourse({ ...base, priority, demoteFocusTo });
  } catch (err) {
    if (!isUniqueViolation(err) || priority !== 'FOCUS_NOW') throw err;
    // Another request took the focus slot while the syllabus was being written: keep the work, save it as an idea.
    priority = 'BACKLOG';
    id = await storeCourse({ ...base, priority, demoteFocusTo: null });
  }
  return { ...(await getCourseDetail(userId, id, now)), priorityAdjusted: priority !== input.priority };
}

export async function setPriority(userId: string, courseId: string, target: Priority, swap: boolean, now = new Date()) {
  const course = await ownedCourse(userId, courseId);
  if (course.status !== 'ACTIVE') throw new PersonalCourseError(409, 'Only an open course can change its priority.', 'COURSE_CLOSED');
  if (course.priority === target) return getCourseDetail(userId, courseId, now);

  const plan = await resolvePersonalPlan(userId, now);
  const counts = await countsOf(userId, courseId);
  let demoteFocusTo: Priority | null = null;

  if (target === 'BACKLOG') {
    // Parking a course is always allowed (also without a plan); only the size of the list is bounded.
    if (counts.backlog >= (plan.tier === 'MONTHLY' ? LIMITS.backlogMonthly : LIMITS.backlogSingle)) throw new PersonalCourseError(409, 'The list of saved ideas is full.', 'BACKLOG_FULL', { offers: upgradeOffers() });
  } else if (plan.tier === 'NONE') {
    throw planRequired();
  } else if (target === 'ACTIVE') {
    if (plan.tier !== 'MONTHLY') throw new PersonalCourseError(402, 'Learning several courses in parallel needs the monthly pass.', 'NEEDS_MONTHLY', { offers: upgradeOffers() });
    if (counts.active >= LIMITS.activeParallel) throw new PersonalCourseError(409, 'The list of parallel courses is full.', 'ACTIVE_FULL');
  } else if (counts.focus > 0) {
    if (!swap) throw new PersonalCourseError(409, 'Another course holds the focus slot.', 'FOCUS_OCCUPIED', { currentFocus: await currentFocus(userId, courseId), offers: upgradeOffers() });
    demoteFocusTo = demotionTarget(plan, counts);
  }

  try {
    await prisma.$transaction(async (tx) => {
      if (demoteFocusTo) await tx.personalCourse.updateMany({ where: { userId, status: 'ACTIVE', priority: 'FOCUS_NOW', id: { not: courseId } }, data: { priority: demoteFocusTo } });
      await tx.personalCourse.update({ where: { id: courseId }, data: { priority: target, lastActivityAt: now } });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new PersonalCourseError(409, 'Another course holds the focus slot.', 'FOCUS_OCCUPIED', { currentFocus: await currentFocus(userId, courseId), offers: upgradeOffers() });
    throw err;
  }
  return getCourseDetail(userId, courseId, now);
}

/** Soft delete: the course leaves every list and frees its slot, the rows stay (the learner's data is never destroyed here). */
export async function archiveCourse(userId: string, courseId: string): Promise<{ archived: true }> {
  await ownedCourse(userId, courseId);
  await prisma.personalCourse.update({ where: { id: courseId }, data: { status: 'ARCHIVED' } });
  return { archived: true };
}
