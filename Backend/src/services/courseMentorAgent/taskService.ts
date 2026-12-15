/**
 * Course Mentor Agent — practice tasks, tests and homework.
 * Exports: generateTasks, submitTask, publicTask, generatedSchema, TASKS_PER_REQUEST.
 *
 * Generation: in-class practice on gpt-4o-mini, homework on gpt-4o (it is
 * graded later and must be right). Answer keys stay in the database and are
 * never sent to the browser. Grading: QUIZ is checked deterministically
 * (no AI cost); everything else is graded by gpt-4o against the task's
 * rubric; images (design work) are passed to the model as vision input.
 */
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { callTextModel } from '../ai/aiAgentService';
import { uploadToSpace } from '../storage';
import { loadLessonContext } from './lessonRunner';
import { jsonWithModel } from './mentorModels';
import { estimateTokens, recordMentorAiUsage } from './aiCostLedger';
import { parseModelJson } from './curriculumPlanner';
import { buildGradingPrompt, buildTaskGenerationPrompt } from './prompts/tutorPrompts';
import { consumeUsage } from './usageLimits';
import { assertCourseServing } from './enrollmentService';
import { assertLinkedCourseAccess } from '../courseAgent/progressBridge';
import { assertLessonNotPaused } from '../courseProctoring/eventLog';
import { CourseMentorError } from './types';
import { TASK_TYPE_KEYS, TaskTypeKey, normalizeTaskType } from './taskTypes';
import { readSubmissionFile } from './submissionContent';
import { publicTask, type TaskAnswerKey } from './taskView';
import { cleanTopic, recordTopicAttempt } from './topicMastery';

export const TASKS_PER_REQUEST = 4;
export const TEST_QUESTIONS = 10;
const MAX_TESTS_PER_SESSION = 2;
const MAX_ANSWER_CHARS = 20_000;

// One source of truth: every type in the catalogue (taskTypes.ts, which the
// prompt lists) is accepted. Model spellings like "case-study" are normalised.
const taskTypeSchema = z.preprocess(normalizeTaskType, z.enum(TASK_TYPE_KEYS as [TaskTypeKey, ...TaskTypeKey[]]));
export const generatedTaskSchema = z.object({
        type: taskTypeSchema,
        topic: z.string().trim().max(200).optional(),
        difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
        title: z.string().trim().min(1).max(300),
        instructions: z.string().trim().min(1).max(4000),
        options: z.array(z.string().trim().min(1).max(500)).optional(),
        correctOption: z.coerce.number().int().min(0).max(5).optional(),
        // QUIZ: one stored line per option (why it is right / wrong), shown after answering at no AI cost.
        optionNotes: z.array(z.string().trim().max(500)).max(6).optional(),
        starterCode: z.string().max(6000).optional(),
        language: z.string().max(40).optional(),
        modelAnswer: z.string().trim().min(1).max(8000),
        rubric: z.array(z.string().trim().min(1).max(400)).min(1).max(8),
});
export const generatedSchema = z.object({ tasks: z.array(generatedTaskSchema).min(1).max(12) });

const gradeSchema = z.object({
  score: z.coerce.number().min(0).max(100),
  feedback: z.string().trim().min(1).max(3000),
  strengths: z.array(z.string().max(400)).max(6).default([]),
  mistakes: z.array(z.string().max(400)).max(6).default([]),
});

interface TaskContent { title: string; instructions: string; options?: string[]; starterCode?: string; language?: string; test?: boolean }
type AnswerKey = TaskAnswerKey;
export { publicTask };

async function ownedSession(studentId: string, sessionId: string) {
  const s = await prisma.mentorLessonSession.findUnique({
    where: { id: sessionId },
    include: { enrollment: { select: { studentId: true, courseId: true } } },
  });
  if (!s || s.enrollment.studentId !== studentId) throw new CourseMentorError(404, 'Lesson session not found.', 'NOT_FOUND');
  await assertCourseServing(s.enrollment.courseId);
  await assertLinkedCourseAccess(studentId, s.enrollment.courseId); // AI-led course: an expired trial / pass stops the AI teacher
  await assertLessonNotPaused(studentId, s.enrollment.courseId, s.lessonId); // Focus Guard: a paused lesson costs no AI call
  return s;
}

export async function generateTasks(studentId: string, sessionId: string, opts: { homework: boolean; difficulty?: 'easy' | 'medium' | 'hard'; test?: boolean }) {
  const session = await ownedSession(studentId, sessionId);
  if (opts.homework) {
    const already = await prisma.mentorTask.count({ where: { sessionId, isHomework: true } });
    if (already > 0) throw new CourseMentorError(409, 'Homework for this lesson was already given.', 'HOMEWORK_EXISTS');
  } else if (session.status === 'COMPLETED') {
    throw new CourseMentorError(409, 'This lesson is finished.', 'LESSON_DONE');
  }
  if (opts.test && !opts.homework) {
    // Bounded cost: a lesson test is a 10-question gpt-4o call, so a session gets at most two (more practice = weak-spot rounds).
    const existing = await prisma.mentorTask.count({ where: { sessionId, content: { path: ['test'], equals: true } } });
    if (existing >= TEST_QUESTIONS * MAX_TESTS_PER_SESSION) throw new CourseMentorError(409, 'The lesson test was already generated.', 'TEST_EXISTS');
  }
  await consumeUsage(studentId, 'aiCalls');

  // Adaptive difficulty: recent results in this session steer the level.
  const graded = await prisma.mentorTask.findMany({ where: { sessionId, score: { not: null } }, select: { score: true, answerKey: true }, orderBy: { gradedAt: 'desc' }, take: 6 });
  const avg = graded.length ? graded.reduce((a, t) => a + (t.score ?? 0), 0) / graded.length : null;
  const difficulty = opts.difficulty ?? (avg === null ? 'easy' : avg >= 85 ? 'hard' : avg >= 60 ? 'medium' : 'easy');
  const recentMistakes = graded.flatMap((t) => (t.answerKey as unknown as AnswerKey).lastMistakes ?? []).slice(0, 6);

  const ctx = await loadLessonContext(session.enrollmentId, session.lessonId, session.locale, 3);
  const isTest = !!opts.test && !opts.homework;
  const draft = await jsonWithModel(
    opts.homework || isTest ? 'main' : 'mini',
    buildTaskGenerationPrompt(ctx, { count: opts.homework ? 2 : isTest ? TEST_QUESTIONS : TASKS_PER_REQUEST, homework: opts.homework, difficulty, recentMistakes, test: isTest }),
    generatedSchema,
    isTest ? 8000 : 4000,
    { userId: studentId, kind: 'TASK' }
  );

  return storeGeneratedTasks(sessionId, draft.tasks, { homework: opts.homework, remedial: false, test: isTest, fallbackTopic: ctx.topics[0] ?? ctx.title });
}

// Saves model-drafted tasks: validates quiz shape, keeps answer keys server-side, tags every task with its topic.
export async function storeGeneratedTasks(
  sessionId: string,
  drafts: z.infer<typeof generatedTaskSchema>[],
  opts: { homework: boolean; remedial: boolean; fallbackTopic: string; topic?: string; test?: boolean }
) {
  const created = [];
  // A weak-spot round is quick auto-gradable practice: files, code and projects are not allowed there.
  const accepted = opts.remedial ? drafts.filter((d) => d.type === 'QUIZ' || d.type === 'SHORT_ANSWER') : drafts;
  if (opts.remedial && accepted.length === 0) throw new CourseMentorError(502, 'The practice could not be prepared. Please try again.', 'REMEDIAL_FAILED');
  for (const t of accepted) {
    // A quiz without valid options/answer can't be auto-graded: grade it as text.
    const isQuiz = t.type === 'QUIZ' && t.options && t.options.length >= 2 && t.correctOption !== undefined && t.correctOption < t.options.length;
    const content: TaskContent = { title: t.title, instructions: t.instructions, ...(isQuiz ? { options: t.options } : {}), ...(t.starterCode ? { starterCode: t.starterCode } : {}), ...(t.language ? { language: t.language } : {}), ...(opts.test ? { test: true } : {}) };
    // Notes are kept only when there is exactly one per option (else they would point at the wrong option).
    const notes = isQuiz && t.optionNotes?.length === t.options!.length ? { optionNotes: t.optionNotes } : {};
    const answerKey: AnswerKey = { modelAnswer: t.modelAnswer, rubric: t.rubric, ...(isQuiz ? { correctOption: t.correctOption, ...notes } : {}) };
    created.push(
      await prisma.mentorTask.create({
        data: {
          sessionId,
          type: isQuiz ? 'QUIZ' : t.type === 'QUIZ' ? 'SHORT_ANSWER' : t.type,
          isHomework: opts.homework,
          isRemedial: opts.remedial,
          topic: opts.topic ?? cleanTopic(t.topic, opts.fallbackTopic),
          difficulty: t.difficulty,
          content: content as unknown as Prisma.InputJsonValue,
          answerKey: answerKey as unknown as Prisma.InputJsonValue,
        },
      })
    );
  }
  return created.map(publicTask);
}

export async function submitTask(
  studentId: string,
  taskId: string,
  input: { answer?: string; file?: { buffer: Buffer; mimetype: string; originalname: string } }
) {
  const task = await prisma.mentorTask.findUnique({ where: { id: taskId }, include: { session: { include: { lesson: { select: { title: true, objectives: true } } } } } });
  if (!task) throw new CourseMentorError(404, 'Task not found.', 'NOT_FOUND');
  const session = await ownedSession(studentId, task.sessionId);
  if (task.gradedAt && task.type === 'QUIZ') throw new CourseMentorError(409, 'This question is already answered.', 'ALREADY_ANSWERED');
  if (!task.isHomework && session.status === 'COMPLETED') throw new CourseMentorError(409, 'This lesson is finished.', 'LESSON_DONE');

  const content = task.content as unknown as TaskContent;
  const key = task.answerKey as unknown as AnswerKey;
  const answer = (input.answer ?? '').slice(0, MAX_ANSWER_CHARS);
  if (!answer.trim() && !input.file) throw new CourseMentorError(400, 'Write an answer or attach a file.', 'EMPTY');

  // Read the file BEFORE spending usage or storing it: an unreadable file is
  // refused with a clear message instead of being graded blind.
  const isQuizCheck = task.type === 'QUIZ' && key.correctOption !== undefined;
  const fileContent = input.file && !isQuizCheck ? await readSubmissionFile(input.file) : null;

  let attachment: string | null = task.attachment;
  if (input.file) {
    const stored = await uploadToSpace('private-media', {
      buffer: input.file.buffer,
      contentType: input.file.mimetype,
      filename: input.file.originalname,
      folder: `course-mentor/submissions/${task.sessionId}`,
    });
    attachment = stored.url;
  }

  let score: number;
  let feedback: string | null;
  let mistakes: string[] = [];
  if (isQuizCheck) {
    // Deterministic, free: the chosen option index arrives as the answer.
    const chosen = Number(answer);
    const correct = chosen === key.correctOption;
    score = correct ? 100 : 0;
    // Always the stored explanation (right or wrong answer) plus the stored note
    // on the chosen option; the card marks the right option itself (publicTask.review).
    const chosenNote = Number.isInteger(chosen) ? key.optionNotes?.[chosen] : undefined;
    feedback = [chosenNote, key.modelAnswer].filter(Boolean).join('\n\n');
    if (!correct) mistakes = [content.title];
  } else {
    await consumeUsage(studentId, 'aiCalls');
    const prompt = buildGradingPrompt({
      locale: session.locale,
      lessonTitle: task.session.lesson.title,
      objectives: task.session.lesson.objectives,
      taskType: task.type,
      title: content.title,
      instructions: content.instructions,
      modelAnswer: key.modelAnswer,
      rubric: key.rubric,
      answer: [answer.trim(), fileContent?.text].filter(Boolean).join('\n\n') || '(see attached image)',
    });
    const image = fileContent?.image ? [fileContent.image] : undefined;
    const meter = { userId: studentId, kind: 'TASK' as const };
    let visionUsage: { promptTokens: number; completionTokens: number } | undefined;
    const graded = image
      ? parseModelJson(await callTextModel(prompt, 0.2, image, { maxOutputTokens: 1500, timeoutMs: 120_000, onUsage: (u) => { visionUsage = u; } }), gradeSchema)
      : await jsonWithModel('main', prompt, gradeSchema, 1500, meter);
    // The vision path bypasses jsonWithModel, so its tokens are booked here (an image costs far more than its text: count the typical ~1 500).
    if (image) await recordMentorAiUsage(meter, 'main', 'main-vision', visionUsage ?? { promptTokens: estimateTokens(prompt) + 1500, completionTokens: 400 });
    score = graded.score;
    feedback = graded.feedback;
    mistakes = graded.mistakes;
  }

  // Weak-spot tracking: one row per (student, topic); the browser uses the status to open the follow-up practice.
  const topic = cleanTopic(task.topic, task.session.lesson.title);
  const weakSpot = await recordTopicAttempt(task.session.enrollmentId, topic, score);

  const updated = await prisma.mentorTask.update({
    where: { id: taskId },
    data: {
      answer: answer || null,
      attachment,
      score,
      feedback,
      submittedAt: new Date(),
      gradedAt: new Date(),
      answerKey: { ...key, lastMistakes: mistakes } as unknown as Prisma.InputJsonValue,
    },
  });
  return { ...publicTask(updated), weakSpot };
}
