/**
 * Course Mentor Agent — the learner's reinforcement queue ("გასამტკიცებელი მასალა") and before/after progress.
 * Exports: getMyMastery, masteryViewForEnrollment, buildMasteryView, MasteryView, MasteryTopicView.
 *
 * Read-only, no AI calls. Built from mentor_topic_mastery (where the learner stands now), mentor_task_attempts (the append-only
 * history: first score, every retry) and mentor_remediations (the last micro-review per topic). The same view feeds the
 * student's course page and the teacher's student report (teacherReports.ts). `buildMasteryView` is pure, unit-tested.
 * Practising a topic from the queue is remedialService.practiceWeakTopic.
 */
import { prisma } from '../../lib/prisma';
import { assertEnrolled } from './enrollmentService';
import { MASTERY_BAR, masteryStatus, type MasteryStatus } from './topicMastery';

const MAX_ATTEMPT_ROWS = 2000;
const HISTORY_POINTS = 12;
const MISSED_QUESTIONS = 3;

export interface MasteryInputRow {
  id: string; topic: string; attempts: number; failures: number; streak: number; lastScore: number | null; requiredStreak?: number;
  firstScore: number | null; bestScore: number | null; firstFailedAt: Date | null; sourceLessonId: string | null; masteredAt: Date | null; lastAttemptAt: Date | null;
}
export interface AttemptInputRow { topic: string; score: number | null; kind: string; createdAt: Date; title: string | null }
export interface LessonRef { id: string; title: string; position: number }

export interface MasteryTopicView {
  id: string;
  topic: string;
  status: MasteryStatus;
  // True when the topic was ever under the bar: only these are "improvement" stories (never-failed topics are strengths).
  everWeak: boolean;
  attempts: number;
  failures: number;
  firstScore: number | null;
  // Average of the last two graded answers (one answer = that answer).
  currentScore: number | null;
  bestScore: number | null;
  firstFailedAt: string | null;
  masteredAt: string | null;
  lastAttemptAt: string | null;
  sourceLesson: LessonRef | null;
  history: { score: number; at: string; kind: string }[];
  // Questions the learner first got wrong on this topic (the "before").
  missed: string[];
  review: { explanation: string; createdAt: string } | null;
}

export interface MasteryView {
  summary: { weak: number; practicing: number; masteredAfterWeak: number; strong: number; firstAverage: number | null; currentAverage: number | null };
  topics: MasteryTopicView[];
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const STATUS_ORDER: Record<MasteryStatus, number> = { WEAK: 0, PRACTICING: 1, MASTERED: 2 };

export function buildMasteryView(input: {
  mastery: MasteryInputRow[];
  attempts: AttemptInputRow[]; // oldest first
  lessons: Map<string, LessonRef>;
  reviews: Map<string, { explanation: string; createdAt: Date }>; // latest per topic
}): MasteryView {
  const byTopic = new Map<string, AttemptInputRow[]>();
  for (const a of input.attempts) {
    const list = byTopic.get(a.topic) ?? [];
    list.push(a);
    byTopic.set(a.topic, list);
  }

  const topics = input.mastery
    .filter((m) => m.attempts > 0)
    .map((m): MasteryTopicView => {
      const graded = (byTopic.get(m.topic) ?? []).filter((a): a is AttemptInputRow & { score: number } => a.score !== null);
      const lastTwo = graded.slice(-2).map((a) => a.score);
      const missed = [...new Set(graded.filter((a) => a.score < MASTERY_BAR && a.title).map((a) => a.title as string))].slice(0, MISSED_QUESTIONS);
      const review = input.reviews.get(m.topic);
      return {
        id: m.id,
        topic: m.topic,
        status: masteryStatus(m),
        everWeak: m.failures > 0,
        attempts: m.attempts,
        failures: m.failures,
        firstScore: m.firstScore ?? graded[0]?.score ?? null,
        currentScore: lastTwo.length ? avg(lastTwo) : m.lastScore,
        bestScore: m.bestScore,
        firstFailedAt: iso(m.firstFailedAt),
        masteredAt: iso(m.masteredAt),
        lastAttemptAt: iso(m.lastAttemptAt),
        sourceLesson: m.sourceLessonId ? input.lessons.get(m.sourceLessonId) ?? null : null,
        history: graded.slice(-HISTORY_POINTS).map((a) => ({ score: Math.round(a.score), at: a.createdAt.toISOString(), kind: a.kind })),
        missed,
        review: review ? { explanation: review.explanation, createdAt: review.createdAt.toISOString() } : null,
      };
    })
    // The queue first (weak, then practising), then topics mastered after a struggle, then strengths; newest struggle first.
    .sort((a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      Number(b.everWeak) - Number(a.everWeak) ||
      (b.firstFailedAt ?? '').localeCompare(a.firstFailedAt ?? '') ||
      a.topic.localeCompare(b.topic));

  const weakOnes = topics.filter((t) => t.everWeak);
  return {
    summary: {
      weak: topics.filter((t) => t.status === 'WEAK').length,
      practicing: topics.filter((t) => t.status === 'PRACTICING').length,
      masteredAfterWeak: weakOnes.filter((t) => t.status === 'MASTERED').length,
      strong: topics.filter((t) => !t.everWeak).length,
      // Before vs after over the topics that were ever weak (strengths would only flatten the comparison).
      firstAverage: avg(weakOnes.map((t) => t.firstScore).filter((s): s is number => s !== null)),
      currentAverage: avg(weakOnes.map((t) => t.currentScore).filter((s): s is number => s !== null)),
    },
    topics,
  };
}

export async function masteryViewForEnrollment(enrollmentId: string, courseId: string): Promise<MasteryView> {
  const [mastery, attemptsDesc, lessons, reviewRows] = await Promise.all([
    prisma.mentorTopicMastery.findMany({
      where: { enrollmentId },
      select: { id: true, topic: true, attempts: true, failures: true, streak: true, requiredStreak: true, lastScore: true, firstScore: true, bestScore: true, firstFailedAt: true, sourceLessonId: true, masteredAt: true, lastAttemptAt: true },
    }),
    prisma.mentorTaskAttempt.findMany({
      where: { enrollmentId },
      orderBy: { createdAt: 'desc' },
      take: MAX_ATTEMPT_ROWS,
      select: { topic: true, score: true, kind: true, createdAt: true, task: { select: { content: true } } },
    }),
    prisma.mentorLesson.findMany({ where: { courseId }, select: { id: true, title: true, position: true } }),
    prisma.mentorRemediation.findMany({
      where: { enrollmentId, explanation: { not: '' } }, // an empty explanation = a round still being prepared
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: { topic: true, explanation: true, createdAt: true },
    }),
  ]);
  const reviews = new Map<string, { explanation: string; createdAt: Date }>();
  for (const r of reviewRows) if (!reviews.has(r.topic)) reviews.set(r.topic, r);
  return buildMasteryView({
    mastery,
    attempts: attemptsDesc.reverse().map((a) => ({ topic: a.topic, score: a.score, kind: a.kind, createdAt: a.createdAt, title: (a.task.content as { title?: string } | null)?.title ?? null })),
    lessons: new Map(lessons.map((l) => [l.id, l])),
    reviews,
  });
}

// The learner's own queue + progress for one course (enrollment checked; no seat needed to look at your own history).
export async function getMyMastery(studentId: string, courseId: string): Promise<MasteryView> {
  const enrollment = await assertEnrolled(studentId, courseId);
  return masteryViewForEnrollment(enrollment.id, courseId);
}
