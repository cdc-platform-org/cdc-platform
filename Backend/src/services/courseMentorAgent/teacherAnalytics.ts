/**
 * Course Mentor Agent — the teacher's analytics dashboard ("where do the students struggle").
 * Exports: getCourseAnalytics, buildAnalytics, AnalyticsTaskRow.
 *
 * Read-only. Built from what the lesson runner already stores: sessions (completion), graded tasks (score, the
 * student's answer, topic tag) and MentorTopicMastery (current weak topics). `buildAnalytics` is pure so the
 * ranking and the wrong-answer view are unit-tested without a database. No AI calls.
 */
import { prisma } from '../../lib/prisma';
import { assertTeacherOwnsCourse } from './courseService';
import { MASTERY_BAR, masteryStatus, type MasteryStatus } from './topicMastery';

const MAX_TASK_ROWS = 4000;
const MAX_WRONG_ANSWERS = 60;
const MAX_TOP_TOPICS = 8;

export interface AnalyticsTaskRow {
  enrollmentId: string;
  studentName: string;
  lessonTitle: string;
  type: string;
  topic: string | null;
  isRemedial: boolean;
  score: number;
  gradedAt: Date;
  answer: string | null;
  content: { title?: string; instructions?: string; options?: string[] };
  answerKey: { correctOption?: number; modelAnswer?: string };
}

interface StudentRow { enrollmentId: string; name: string; email: string; completed: number }
interface MasteryRow { enrollmentId: string; topic: string; attempts: number; failures: number; streak: number; lastScore: number | null; requiredStreak?: number }

const avg = (xs: number[]): number | null => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

export function buildAnalytics(input: { totalLessons: number; students: StudentRow[]; tasks: AnalyticsTaskRow[]; mastery: MasteryRow[] }) {
  const topicOf = (t: AnalyticsTaskRow) => t.topic ?? t.lessonTitle;
  const statusOf = (m: MasteryRow): MasteryStatus => masteryStatus(m);

  const students = input.students.map((s) => {
    const mine = input.tasks.filter((t) => t.enrollmentId === s.enrollmentId);
    const quiz = mine.filter((t) => t.type === 'QUIZ');
    const weakTopics = input.mastery.filter((m) => m.enrollmentId === s.enrollmentId && statusOf(m) !== 'MASTERED').map((m) => ({ topic: m.topic, status: statusOf(m), failures: m.failures }));
    return {
      enrollmentId: s.enrollmentId,
      name: s.name,
      email: s.email,
      completionPct: input.totalLessons ? Math.round((s.completed / input.totalLessons) * 100) : 0,
      lessonsCompleted: s.completed,
      quizAttempts: quiz.length,
      quizAvg: avg(quiz.map((t) => t.score)),
      wrongAnswers: mine.filter((t) => t.score < MASTERY_BAR).length,
      remedialDone: mine.filter((t) => t.isRemedial).length,
      weakTopics,
    };
  });

  // Class view: per topic, how often students got it wrong and how many are still weak on it right now.
  const byTopic = new Map<string, { attempts: number; wrong: number; students: Set<string>; stillWeak: Set<string> }>();
  for (const t of input.tasks) {
    const key = topicOf(t);
    const row = byTopic.get(key) ?? { attempts: 0, wrong: 0, students: new Set<string>(), stillWeak: new Set<string>() };
    row.attempts++;
    if (t.score < MASTERY_BAR) { row.wrong++; row.students.add(t.enrollmentId); }
    byTopic.set(key, row);
  }
  for (const m of input.mastery) {
    if (statusOf(m) === 'MASTERED') continue;
    const row = byTopic.get(m.topic);
    if (row) row.stillWeak.add(m.enrollmentId);
  }
  const topStruggling = [...byTopic.entries()]
    .filter(([, r]) => r.wrong > 0)
    .map(([topic, r]) => ({ topic, attempts: r.attempts, wrong: r.wrong, wrongRate: Math.round((r.wrong / r.attempts) * 100), studentsAffected: r.students.size, stillWeak: r.stillWeak.size }))
    .sort((a, b) => b.stillWeak - a.stillWeak || b.wrong - a.wrong || b.wrongRate - a.wrongRate)
    .slice(0, MAX_TOP_TOPICS);

  const clip = (s: string | undefined | null, n = 300) => (s ?? '').slice(0, n);
  const wrongAnswers = input.tasks
    .filter((t) => t.score < MASTERY_BAR)
    .sort((a, b) => b.gradedAt.getTime() - a.gradedAt.getTime())
    .slice(0, MAX_WRONG_ANSWERS)
    .map((t) => {
      const idx = t.answer !== null && /^\d+$/.test(t.answer) ? Number(t.answer) : null;
      const isQuiz = t.type === 'QUIZ' && t.content.options;
      return {
        enrollmentId: t.enrollmentId,
        student: t.studentName,
        lesson: t.lessonTitle,
        topic: topicOf(t),
        type: t.type,
        question: clip(t.content.title, 400),
        studentAnswer: isQuiz ? clip(idx !== null ? t.content.options?.[idx] : t.answer) : clip(t.answer),
        correctAnswer: isQuiz ? clip(t.answerKey.correctOption !== undefined ? t.content.options?.[t.answerKey.correctOption] : t.answerKey.modelAnswer) : clip(t.answerKey.modelAnswer),
        score: Math.round(t.score),
        gradedAt: t.gradedAt,
        remedial: t.isRemedial,
      };
    });

  const quizAll = input.tasks.filter((t) => t.type === 'QUIZ');
  return {
    summary: {
      students: students.length,
      avgCompletionPct: avg(students.map((s) => s.completionPct)),
      quizAvg: avg(quizAll.map((t) => t.score)),
      quizAttempts: quizAll.length,
      studentsWithWeakSpots: students.filter((s) => s.weakTopics.length > 0).length,
    },
    students,
    topStruggling,
    wrongAnswers,
  };
}

export async function getCourseAnalytics(teacherId: string, courseId: string) {
  await assertTeacherOwnsCourse(teacherId, courseId);
  const [totalLessons, enrollments, tasks] = await Promise.all([
    prisma.mentorLesson.count({ where: { courseId } }),
    prisma.mentorEnrollment.findMany({
      where: { courseId, active: true },
      orderBy: { joinedAt: 'asc' },
      select: {
        id: true,
        student: { select: { name: true, email: true } },
        sessions: { where: { status: 'COMPLETED' }, select: { id: true } },
        topicMastery: { select: { topic: true, attempts: true, failures: true, streak: true, lastScore: true, requiredStreak: true } },
      },
    }),
    prisma.mentorTask.findMany({
      where: { session: { enrollment: { courseId, active: true } }, gradedAt: { not: null }, score: { not: null } },
      orderBy: { gradedAt: 'desc' },
      take: MAX_TASK_ROWS,
      select: {
        type: true, topic: true, isRemedial: true, score: true, gradedAt: true, answer: true, content: true, answerKey: true,
        session: { select: { enrollmentId: true, lesson: { select: { title: true } } } },
      },
    }),
  ]);
  const names = new Map(enrollments.map((e) => [e.id, e.student.name || e.student.email]));
  return buildAnalytics({
    totalLessons,
    students: enrollments.map((e) => ({ enrollmentId: e.id, name: e.student.name || e.student.email, email: e.student.email, completed: e.sessions.length })),
    mastery: enrollments.flatMap((e) => e.topicMastery.map((m) => ({ enrollmentId: e.id, ...m }))),
    tasks: tasks.map((t) => ({
      enrollmentId: t.session.enrollmentId,
      studentName: names.get(t.session.enrollmentId) ?? '',
      lessonTitle: t.session.lesson.title,
      type: t.type,
      topic: t.topic,
      isRemedial: t.isRemedial,
      score: t.score ?? 0,
      gradedAt: t.gradedAt ?? new Date(0),
      answer: t.answer,
      content: t.content as AnalyticsTaskRow['content'],
      answerKey: t.answerKey as AnalyticsTaskRow['answerKey'],
    })),
  });
}
