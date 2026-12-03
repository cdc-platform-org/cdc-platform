/**
 * Course proctoring (Focus Guard) — what the admin sees for one course.
 * Exports: getCourseProctoringSummary.
 *
 * Learners ranked by warnings, how many times each hit the limit ("flagged for review") and the latest events with
 * the lesson title. Admin routes only (routes/admin/adminCourseProctoring.ts): it contains the learners' names and emails.
 */
import { prisma } from '../../lib/prisma';
import { COUNTED_EVENT_TYPES } from './state';

const LEARNER_LIMIT = 100;
const RECENT_LIMIT = 60;

export async function getCourseProctoringSummary(courseId: string) {
  const [perUserType, recentRows, accepted] = await Promise.all([
    prisma.courseProctoringEvent.groupBy({ by: ['userId', 'eventType'], where: { courseId }, _count: { _all: true }, _max: { occurredAt: true } }),
    prisma.courseProctoringEvent.findMany({
      // Right clicks are logged but forgiven; leaving them out keeps one noisy learner from pushing everyone else's incidents off this list.
      where: { courseId, eventType: { notIn: ['RULES_ACCEPTED', 'CONTEXT_MENU'] } },
      orderBy: { occurredAt: 'desc' },
      take: RECENT_LIMIT,
      select: { id: true, userId: true, lessonId: true, context: true, eventType: true, occurredAt: true },
    }),
    prisma.courseProctoringEvent.findMany({ where: { courseId, eventType: 'RULES_ACCEPTED' }, distinct: ['userId'], select: { userId: true } }),
  ]);

  const byUser = new Map<string, { warnings: number; flagged: number; lastEventAt: Date | null }>();
  for (const row of perUserType) {
    const entry = byUser.get(row.userId) ?? { warnings: 0, flagged: 0, lastEventAt: null };
    if ((COUNTED_EVENT_TYPES as readonly string[]).includes(row.eventType)) entry.warnings += row._count._all;
    if (row.eventType === 'LIMIT_REACHED') entry.flagged += row._count._all;
    const last = row._max.occurredAt;
    if (last && (!entry.lastEventAt || last > entry.lastEventAt)) entry.lastEventAt = last;
    byUser.set(row.userId, entry);
  }

  const ranked = [...byUser.entries()]
    .filter(([, v]) => v.warnings > 0 || v.flagged > 0)
    .sort((a, b) => b[1].flagged - a[1].flagged || b[1].warnings - a[1].warnings)
    .slice(0, LEARNER_LIMIT);

  const userIds = Array.from(new Set([...ranked.map(([id]) => id), ...recentRows.map((r) => r.userId)]));
  const lessonIds = Array.from(new Set(recentRows.map((r) => r.lessonId).filter((id): id is string => !!id)));
  const [users, lessons] = await Promise.all([
    userIds.length ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } }) : [],
    lessonIds.length ? prisma.mentorLesson.findMany({ where: { id: { in: lessonIds } }, select: { id: true, title: true } }) : [],
  ]);
  const userById = new Map(users.map((u) => [u.id, u]));
  const lessonTitle = new Map(lessons.map((l) => [l.id, l.title]));

  return {
    courseId,
    totals: {
      learnersWithWarnings: [...byUser.values()].filter((v) => v.warnings > 0).length,
      warnings: [...byUser.values()].reduce((sum, v) => sum + v.warnings, 0),
      flaggedLearners: [...byUser.values()].filter((v) => v.flagged > 0).length,
      rulesAccepted: accepted.length,
    },
    learners: ranked.map(([userId, v]) => ({
      userId,
      name: userById.get(userId)?.name ?? null,
      email: userById.get(userId)?.email ?? null,
      warnings: v.warnings,
      flagged: v.flagged,
      lastEventAt: v.lastEventAt,
    })),
    recent: recentRows.map((r) => ({
      id: r.id,
      userId: r.userId,
      name: userById.get(r.userId)?.name ?? null,
      email: userById.get(r.userId)?.email ?? null,
      lessonId: r.lessonId,
      lessonTitle: r.lessonId ? lessonTitle.get(r.lessonId) ?? null : null,
      context: r.context,
      eventType: r.eventType,
      occurredAt: r.occurredAt,
    })),
  };
}
