/**
 * Course Mentor Agent — practice tasks, tests and homework.
 * Exports: generateTasks, submitTask, publicTask, generatedSchema, TASKS_PER_REQUEST.
 *
 * Generation: in-class practice on gpt-4o-mini, homework on gpt-4o (it is
 * graded later and must be right). Answer keys stay in the database and are
 * never sent to the browser. Grading: QUIZ is checked deterministically
 * (no AI cost); everything else is graded by gpt-4o against the task's
 * rubric; images (design work) are passed to the model as vision input.
 * BASIC pass (seats/): the class shares one practice set and one homework set per lesson (seats/basicTasks.ts), and AI grading
 * of open answers stops at the tier's monthly count; later answers are kept for the teacher to check.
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
import { requireSeat } from './seats/seatAccess';
import { basicGradesThisMonth, sharedTaskSet, StoredTask } from './seats/basicTasks';

export const TASKS_PER_REQUEST = 4;
const MAX_ANSWER_CHARS = 20_000;

// One source of truth: every type in the catalogue (taskTypes.ts, which the
// prompt lists) is accepted. Model spellings like "case-study" are normalised.
const taskTypeSchema = z.preprocess(normalizeTaskType, z.enum(TASK_TYPE_KEYS as [TaskTypeKey, ...TaskTypeKey[]]));
export const generatedSchema = z.object({
  tasks: z
    .array(
      z.object({
        type: taskTypeSchema,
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
      })
    )
    .min(1)
    .max(8),
});

const gradeSchema = z.object({
  score: z.coerce.number().min(0).max(100),
  feedback: z.string().trim().min(1).max(3000),
  strengths: z.array(z.string().max(400)).max(6).default([]),
  mistakes: z.array(z.string().max(400)).max(6).default([]),
});

interface TaskContent { title: string; instructions: string; options?: string[]; starterCode?: string; language?: string }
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
  const seat = await requireSeat(studentId, s.enrollment.courseId); // no pass / school seat: no tasks, no grading
  return { ...s, seat };
}

// Model output -> the rows we store. A quiz without valid options/answer can't be auto-graded: it is graded as text.
function toStoredTasks(draft: z.infer<typeof generatedSchema>): StoredTask[] {
  return draft.tasks.map((t) => {
    const isQuiz = t.type === 'QUIZ' && t.options && t.options.length >= 2 && t.correctOption !== undefined && t.correctOption < t.options.length;
    const content: TaskContent = { title: t.title, instructions: t.instructions, ...(isQuiz ? { options: t.options } : {}), ...(t.starterCode ? { starterCode: t.starterCode } : {}), ...(t.language ? { language: t.language } : {}) };
    // Notes are kept only when there is exactly one per option (else they would point at the wrong option).
    const notes = isQuiz && t.optionNotes?.length === t.options!.length ? { optionNotes: t.optionNotes } : {};
    const answerKey: AnswerKey = { modelAnswer: t.modelAnswer, rubric: t.rubric, ...(isQuiz ? { correctOption: t.correctOption, ...notes } : {}) };
    return {
      type: isQuiz ? 'QUIZ' : t.type === 'QUIZ' ? 'SHORT_ANSWER' : t.type,
      difficulty: t.difficulty,
      content: content as unknown as Prisma.InputJsonValue,
      answerKey: answerKey as unknown as Prisma.InputJsonValue,
    };
  });
}

async function createTasks(sessionId: string, homework: boolean, rows: StoredTask[]) {
  const created = [];
  for (const row of rows) {
    created.push(await prisma.mentorTask.create({ data: { sessionId, type: row.type as TaskTypeKey, isHomework: homework, difficulty: row.difficulty, content: row.content, answerKey: row.answerKey } }));
  }
  return created.map(publicTask);
}

export async function generateTasks(studentId: string, sessionId: string, opts: { homework: boolean; difficulty?: 'easy' | 'medium' | 'hard' }) {
  const session = await ownedSession(studentId, sessionId);
  if (opts.homework) {
    const already = await prisma.mentorTask.count({ where: { sessionId, isHomework: true } });
    if (already > 0) throw new CourseMentorError(409, 'Homework for this lesson was already given.', 'HOMEWORK_EXISTS');
  } else if (session.status === 'COMPLETED') {
    throw new CourseMentorError(409, 'This lesson is finished.', 'LESSON_DONE');
  }
  const usage = { tier: session.seat.limits };

  if (session.seat.tier === 'BASIC') {
    // One practice set per lesson for a BASIC student; more practice is the Mentor pass.
    if (!opts.homework && (await prisma.mentorTask.count({ where: { sessionId, isHomework: false } })) > 0) {
      throw new CourseMentorError(409, 'All practice of this lesson is given. The Mentor pass adds personal practice.', 'BASIC_PRACTICE_DONE');
    }
    const kind = opts.homework ? 'homework' : 'practice';
    const rows = await sharedTaskSet(session.lessonId, kind, async () => {
      await consumeUsage(studentId, 'aiCalls', usage);
      // Shared by the whole class: built in the course's teaching language (not this student's UI language), with nobody's struggles.
      const course = await prisma.mentorCourse.findUnique({ where: { id: session.enrollment.courseId }, select: { teachingLocale: true } });
      const ctx = { ...(await loadLessonContext(session.enrollmentId, session.lessonId, course?.teachingLocale ?? session.locale, 3)), studentStruggles: [] };
      const draft = await jsonWithModel(
        opts.homework ? 'main' : 'mini',
        buildTaskGenerationPrompt(ctx, { count: opts.homework ? 2 : TASKS_PER_REQUEST, homework: opts.homework, difficulty: 'medium', recentMistakes: [] }),
        generatedSchema,
        4000,
        { userId: studentId, kind: 'TASK' }
      );
      return toStoredTasks(draft);
    });
    return createTasks(sessionId, opts.homework, rows);
  }

  await consumeUsage(studentId, 'aiCalls', usage);

  // Adaptive difficulty: recent results in this session steer the level.
  const graded = await prisma.mentorTask.findMany({ where: { sessionId, score: { not: null } }, select: { score: true, answerKey: true }, orderBy: { gradedAt: 'desc' }, take: 6 });
  const avg = graded.length ? graded.reduce((a, t) => a + (t.score ?? 0), 0) / graded.length : null;
  const difficulty = opts.difficulty ?? (avg === null ? 'easy' : avg >= 85 ? 'hard' : avg >= 60 ? 'medium' : 'easy');
  const recentMistakes = graded.flatMap((t) => (t.answerKey as unknown as AnswerKey).lastMistakes ?? []).slice(0, 6);

  const ctx = await loadLessonContext(session.enrollmentId, session.lessonId, session.locale, 3);
  const draft = await jsonWithModel(
    opts.homework ? 'main' : 'mini',
    buildTaskGenerationPrompt(ctx, { count: opts.homework ? 2 : TASKS_PER_REQUEST, homework: opts.homework, difficulty, recentMistakes }),
    generatedSchema,
    4000,
    { userId: studentId, kind: 'TASK' }
  );

  return createTasks(sessionId, opts.homework, toStoredTasks(draft));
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
  // BASIC: each open answer is graded once, so the 20 AI grades a month mean 20 gradings (re-grading is the Mentor pass).
  if (task.gradedAt && session.seat.tier === 'BASIC') throw new CourseMentorError(409, 'This answer is already graded. Re-grading comes with the Mentor pass.', 'BASIC_REGRADE');
  if (!task.isHomework && session.status === 'COMPLETED') throw new CourseMentorError(409, 'This lesson is finished.', 'LESSON_DONE');

  const content = task.content as unknown as TaskContent;
  const key = task.answerKey as unknown as AnswerKey;
  const answer = (input.answer ?? '').slice(0, MAX_ANSWER_CHARS);
  if (!answer.trim() && !input.file) throw new CourseMentorError(400, 'Write an answer or attach a file.', 'EMPTY');

  // Read the file BEFORE spending usage or storing it: an unreadable file is
  // refused with a clear message instead of being graded blind.
  const isQuizCheck = task.type === 'QUIZ' && key.correctOption !== undefined;
  // BASIC whose monthly AI checks are used up: the answer is only kept for the teacher, so the file is not read (no OCR cost either).
  const gradeCap = session.seat.limits?.aiGradesPerMonth;
  const keepForTeacher = !isQuizCheck && gradeCap != null && (await basicGradesThisMonth(studentId)) >= gradeCap;
  const aiGrading = !isQuizCheck && !keepForTeacher;
  // The usage unit and the monthly AI budget are checked BEFORE the file is read: reading a scan calls the OCR model.
  if (aiGrading) await consumeUsage(studentId, 'aiCalls', { tier: session.seat.limits });
  const meter = { userId: studentId, kind: 'TASK' as const };
  let ocrPages = 0;
  const fileContent = input.file && aiGrading ? await readSubmissionFile(input.file, (pages) => { ocrPages = pages; }) : null;
  // OCR runs outside jsonWithModel: book it in the monthly ledger (~1 500 prompt + 800 completion tokens a page on the vision model).
  if (ocrPages) await recordMentorAiUsage(meter, 'main', 'main-vision-ocr', { promptTokens: ocrPages * 1500, completionTokens: ocrPages * 800 });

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
  } else if (keepForTeacher) {
    // BASIC: this month's AI checks are used up. The answer is kept (with its file) for the teacher; no AI is called.
    const kept = await prisma.mentorTask.update({ where: { id: taskId }, data: { answer: answer || null, attachment, submittedAt: new Date(), score: null, feedback: null, gradedAt: null } });
    return publicTask(kept);
  } else {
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
  return publicTask(updated);
}
