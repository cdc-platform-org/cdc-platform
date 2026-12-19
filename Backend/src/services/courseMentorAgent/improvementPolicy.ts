/**
 * Course Mentor Agent — the deterministic half of the "improve the program from the analytics" agent.
 * Exports: THRESHOLDS, diagnose, planHash, changeSchema, applyChange, evidenceOf, ImprovementKind, WeakLesson.
 *
 * Code, not the model, decides (1) which topics count as weak, (2) which lesson a topic belongs to, (3) that a change still fits the lesson
 * it was written for (planHash) and (4) exactly what an accepted change writes into the lesson plan. The model only drafts the words
 * (improvementAgent.ts). Pure functions: no database, no AI.
 */
import crypto from 'crypto';
import { z } from 'zod';
import { lessonBlueprintSchema } from './types';

export const THRESHOLDS = {
  /** Graded answers on a topic before it can be judged at all. */
  minAnswers: 5,
  /** Students who got it wrong, or are still weak on it. */
  minStudents: 3,
  /** Share of wrong answers, in percent. */
  minWrongRate: 40,
  maxLessonsPerRun: 5,
  maxProposalsPerLesson: 2,
  runsPerCourseDay: 3,
} as const;

export const IMPROVEMENT_KINDS = ['MORE_EXAMPLES', 'MORE_PRACTICE', 'REMEMBER_POINT', 'CLARIFY_TOPIC'] as const;
export type ImprovementKind = (typeof IMPROVEMENT_KINDS)[number];

export interface TopicStat { topic: string; attempts: number; wrong: number; wrongRate: number; studentsAffected: number; stillWeak: number }
export interface LessonRef { id: string; title: string; topics: string[] }
export interface WeakLesson { lessonId: string; title: string; topics: TopicStat[]; confusedChats: number; wrongRate: number }

// Backticks ignored, like topicMastery.cleanTopic: a lesson topic and a task topic match with or without `code` marks.
const norm = (s: string) => s.toLowerCase().replace(/`/g, '').replace(/\s+/g, ' ').trim();

/** A topic is weak when it has enough answers AND enough students are affected AND the wrong rate is high. */
export function isWeak(t: TopicStat): boolean {
  return t.attempts >= THRESHOLDS.minAnswers && Math.max(t.studentsAffected, t.stillWeak) >= THRESHOLDS.minStudents && t.wrongRate >= THRESHOLDS.minWrongRate;
}

/**
 * Weak topics grouped by the lesson they belong to (a lesson owns a topic by `topics`, else by its title; the first match in course
 * order wins), worst lesson first, at most maxLessonsPerRun. `confused` = chat messages per lesson that said "I don't understand".
 */
export function diagnose(topStruggling: TopicStat[], lessons: LessonRef[], confused: Map<string, number>): WeakLesson[] {
  const byLesson = new Map<string, TopicStat[]>();
  for (const stat of topStruggling.filter(isWeak)) {
    const key = norm(stat.topic);
    const lesson = lessons.find((l) => l.topics.some((t) => norm(t) === key)) ?? lessons.find((l) => norm(l.title) === key);
    if (!lesson) continue;
    byLesson.set(lesson.id, [...(byLesson.get(lesson.id) ?? []), stat]);
  }
  return [...byLesson.entries()]
    .map(([lessonId, topics]) => {
      const attempts = topics.reduce((n, t) => n + t.attempts, 0);
      const wrong = topics.reduce((n, t) => n + t.wrong, 0);
      return { lessonId, title: lessons.find((l) => l.id === lessonId)!.title, topics, confusedChats: confused.get(lessonId) ?? 0, wrongRate: attempts ? Math.round((wrong / attempts) * 100) : 0 };
    })
    .sort((a, b) => b.wrongRate - a.wrongRate || b.confusedChats - a.confusedChats)
    .slice(0, THRESHOLDS.maxLessonsPerRun);
}

/** Numbers only (never an answer's text or a name): what is stored with a proposal as the evidence. */
export const evidenceOf = (w: WeakLesson, topic: string) => {
  const t = w.topics.find((x) => x.topic === topic) ?? w.topics[0];
  return { topic: t.topic, answers: t.attempts, wrong: t.wrong, wrongRate: t.wrongRate, studentsAffected: t.studentsAffected, stillWeak: t.stillWeak, confusedChats: w.confusedChats };
};

/** Fingerprint of the parts of a lesson a change can touch: if it differs when the teacher applies, the proposal is stale. */
export function planHash(lesson: { title: string; objectives: string[]; topics: string[]; plan: unknown }): string {
  const plan = (lesson.plan ?? {}) as Record<string, unknown>;
  const part = { title: lesson.title, objectives: lesson.objectives, topics: lesson.topics, summary: plan.summary, examples: plan.extraExamples, keyPoints: plan.keyPoints, practice: plan.practiceIdeas };
  return crypto.createHash('sha256').update(JSON.stringify(part)).digest('hex').slice(0, 32);
}

const text = (max: number) => z.string().trim().min(2).max(max);
const practiceItem = lessonBlueprintSchema.shape.practiceIdeas.element;

/** What the model may propose, per kind: a closed shape, so nothing it writes can reach any other field of the lesson. */
export const changeSchema = {
  MORE_EXAMPLES: z.object({ examples: z.array(text(500)).min(1).max(3) }),
  MORE_PRACTICE: z.object({ practice: z.array(practiceItem).min(1).max(2) }),
  REMEMBER_POINT: z.object({ point: text(300) }),
  CLARIFY_TOPIC: z.object({ topics: z.array(text(200)).min(1).max(12).optional(), objectives: z.array(text(300)).min(1).max(8).optional() }).refine((c) => !!c.topics || !!c.objectives, 'nothing to change'),
} as const;

export type Change = { kind: 'MORE_EXAMPLES'; examples: string[] } | { kind: 'MORE_PRACTICE'; practice: z.infer<typeof practiceItem>[] } | { kind: 'REMEMBER_POINT'; point: string } | { kind: 'CLARIFY_TOPIC'; topics?: string[]; objectives?: string[] };

export function parseChange(kind: ImprovementKind, raw: unknown): Change | null {
  const parsed = changeSchema[kind].safeParse(raw);
  return parsed.success ? ({ kind, ...parsed.data } as Change) : null;
}

export interface LessonParts { title: string; objectives: string[]; topics: string[]; plan: Record<string, unknown> }
export interface Applied { objectives: string[]; topics: string[]; plan: Record<string, unknown>; clearsTheory: boolean }

const MAX_EXTRA_EXAMPLES = 6;
const MAX_KEY_POINTS = 4;
const MAX_PRACTICE = 10;

/** The exact write of an accepted change. Never removes what the teacher or the planner wrote, only adds (or, for CLARIFY_TOPIC, rewords). */
export function applyChange(lesson: LessonParts, change: Change): Applied {
  const plan = { ...lesson.plan };
  const base = { objectives: lesson.objectives, topics: lesson.topics };
  switch (change.kind) {
    case 'MORE_EXAMPLES':
      plan.extraExamples = [...((plan.extraExamples as string[] | undefined) ?? []), ...change.examples].slice(-MAX_EXTRA_EXAMPLES);
      return { ...base, plan, clearsTheory: true };
    case 'MORE_PRACTICE':
      plan.practiceIdeas = [...((plan.practiceIdeas as unknown[] | undefined) ?? []), ...change.practice].slice(0, MAX_PRACTICE);
      return { ...base, plan, clearsTheory: false };
    case 'REMEMBER_POINT':
      plan.keyPoints = [...((plan.keyPoints as string[] | undefined) ?? []), change.point].slice(-MAX_KEY_POINTS);
      return { ...base, plan, clearsTheory: true };
    case 'CLARIFY_TOPIC':
      return { objectives: change.objectives ?? lesson.objectives, topics: change.topics ?? lesson.topics, plan, clearsTheory: true };
  }
}
