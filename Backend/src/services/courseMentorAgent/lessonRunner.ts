/**
 * Course Mentor Agent — running one lesson for one student.
 * Exports: loadLessonContext, startLessonSession, getLessonSession, sendStudentMessage,
 * finishLessonSession, basicOpening, SAFE_LOCALES.
 *
 * Flow: start (mentor opens with explanation + first check question) ->
 * chat turns (gpt-4o-mini, escalated to gpt-4o when the student is stuck,
 * see mentorModels.ts) -> tasks (taskService.ts) -> finish (gpt-4o writes
 * the evaluation the teacher's report is built from).
 * Every call first resolves the student's seat (seats/seatAccess.ts). BASIC pass: the lesson opens with the plan itself (no AI),
 * the chat is a short daily trial on the mini model and the lesson ends without the AI evaluation; MENTOR / a teacher's school
 * seat: the full mentor within the tier's limits (config/courseMentorPricing.ts).
 */
import { prisma } from '../../lib/prisma';
import { AzureChatMessage } from '../ai/azureChatCompletionService';
import { assertCourseServing, assertEnrolled } from './enrollmentService';
import { assertLessonOpen } from './lessonAccess';
import { chatWithMain, chatWithMini, jsonWithModel, shouldEscalate } from './mentorModels';
import { buildEvaluationPrompt, buildTutorSystemPrompt, LessonContext, OPENING_INSTRUCTION } from './prompts/tutorPrompts';
import { consumeUsage, tryConsumeUsage } from './usageLimits';
import { CreditLimitError, refundCredits, spendCreditsIfMetered } from '../aiCredits/creditService';
import { CourseMentorError, LessonBlueprint } from './types';
import { z } from 'zod';
import { loadKnowledgeForPrompt, renderKnowledgeBlock, languageRuleBlock } from '../courseAgent/knowledgeBlock';
import { assertLessonPassed, assertLinkedCourseAccess, lessonPassBar, markCatalogLessonDone } from '../courseAgent/progressBridge';
import { isGuardedCourse } from '../courseProctoring/policy';
import { assertLessonNotPaused } from '../courseProctoring/eventLog';
import { publicTask } from './taskView';
import { cleanTopic, masteryStatus } from './topicMastery';
import { requireSeat, Seat } from './seats/seatAccess';
import { loadStudentContext } from '../courseAgent/studentContext';
import { aiaAssessmentBlock, matchAssignmentTypes, storedAssessment } from '../learning/lessonAssessment';

export const SAFE_LOCALES = ['ka', 'en', 'de', 'es', 'fr', 'tr', 'uk', 'az', 'hy'];
const HISTORY_TURNS = 16;
const ESCALATED_HISTORY_TURNS = 8; // gpt-4o turns get a trimmed context (cost)
const SOURCE_CHARS = 1500;
const MAX_MESSAGE_CHARS = 6000;

// extraExamples / keyPoints are added by an accepted improvement proposal (improvementAgent.ts); a plan without them is the original.
type PlanBody = Omit<LessonBlueprint, 'kind' | 'title' | 'objectives' | 'topics'> & { extraExamples?: string[]; keyPoints?: string[] };

export async function loadLessonContext(enrollmentId: string, lessonId: string, locale: string, sourceLimit = 4): Promise<LessonContext> {
  const lesson = await prisma.mentorLesson.findUniqueOrThrow({
    where: { id: lessonId },
    include: { course: { select: { title: true, audience: true, goals: true, instructions: true, taskTypes: true, _count: { select: { lessons: true } } } } },
  });
  const plan = lesson.plan as unknown as PlanBody;
  const chunks = lesson.sourceChunkIds.length
    ? await prisma.mentorSourceChunk.findMany({ where: { id: { in: lesson.sourceChunkIds.slice(0, sourceLimit) } }, select: { heading: true, content: true } })
    : [];
  // Personalisation: what this student struggled with in recent lessons.
  const recent = await prisma.mentorLessonSession.findMany({
    where: { enrollmentId, status: 'COMPLETED' },
    orderBy: { completedAt: 'desc' },
    take: 3,
    select: { evaluation: true },
  });
  const studentStruggles = recent
    .flatMap((r) => ((r.evaluation as { struggles?: string[] } | null)?.struggles ?? []))
    .slice(0, 6);

  // AI-led course: weekly knowledge + practice-language rule (null for ordinary mentor courses).
  const agentConfig = await prisma.courseAgentConfig.findFirst({
    where: { mentorCourseId: lesson.courseId },
    include: { course: { select: { deliveryMode: true, proctoringEnabled: true, proctoringMaxWarnings: true } } },
  });
  const safeLocale = SAFE_LOCALES.includes(locale) ? locale : 'ka';
  // The learner's own startup brief and deck (if they filled the course workspace).
  const learner = agentConfig ? await prisma.mentorEnrollment.findUnique({ where: { id: enrollmentId }, select: { studentId: true } }) : null;
  const studentContext = agentConfig && learner ? await loadStudentContext(learner.studentId, agentConfig.courseId, 4000) : '';
  const agent = agentConfig
    ? {
        studentContext,
        targetLanguage: agentConfig.targetLanguage,
        knowledgeBlock: renderKnowledgeBlock(await loadKnowledgeForPrompt(agentConfig.courseId), 24),
        languageRule: languageRuleBlock(agentConfig.targetLanguage, safeLocale),
        extra: agentConfig.systemPromptExtra,
        // Focus Guard course: the teacher introduces the rules in the opening message (prompts/tutorPrompts.ts proctoringBlock).
        proctoring: isGuardedCourse(agentConfig.course) ? { maxWarnings: Math.min(10, Math.max(1, agentConfig.course.proctoringMaxWarnings || 3)) } : undefined,
      }
    : undefined;

  // An AI-led lesson stands for a catalog lesson, which may carry a generated quiz and assignments.
  const catalog = lesson.catalogLessonId
    ? await prisma.lesson.findUnique({ where: { id: lesson.catalogLessonId }, select: { titleEn: true, assignmentPrompt: true, generatedContent: true } })
    : null;
  const syllabus = { title: [lesson.title, ...lesson.topics].join(' '), titleEn: catalog?.titleEn, assignmentPrompt: catalog?.assignmentPrompt };
  const storedTypes = storedAssessment(catalog?.generatedContent, safeLocale).assignments.map((a) => a.type);

  return {
    checklist: aiaAssessmentBlock({ ...syllabus, generatedContent: catalog?.generatedContent, locale: safeLocale }),
    practicalTypes: storedTypes.length ? Array.from(new Set(storedTypes)) : matchAssignmentTypes(syllabus),
    courseTitle: lesson.course.title,
    audience: lesson.course.audience,
    goals: lesson.course.goals,
    teacherInstructions: lesson.course.instructions,
    lessonNumber: lesson.position,
    lessonCount: lesson.course._count.lessons,
    kind: lesson.kind,
    title: lesson.title,
    summary: plan.summary,
    objectives: lesson.objectives,
    topics: lesson.topics,
    flow: plan.flow ?? [],
    realWorldExample: plan.realWorldExample ?? '',
    extraExamples: Array.isArray(plan.extraExamples) ? plan.extraExamples : [],
    keyPoints: Array.isArray(plan.keyPoints) ? plan.keyPoints : [],
    practiceIdeas: plan.practiceIdeas ?? [],
    homework: plan.homework ?? { description: '', deliverable: '' },
    sources: chunks.map((c) => ({ heading: c.heading, text: c.content.slice(0, SOURCE_CHARS) })),
    studentStruggles,
    taskTypes: lesson.course.taskTypes,
    locale: safeLocale,
    agent,
  };
}

// needSeat=false only for reading a session (history stays visible after a pass ends; nothing costs money there).
async function sessionForStudent(studentId: string, sessionId: string, needSeat = true) {
  const session = await prisma.mentorLessonSession.findUnique({
    where: { id: sessionId },
    include: { enrollment: { select: { studentId: true, courseId: true } } },
  });
  if (!session || session.enrollment.studentId !== studentId) throw new CourseMentorError(404, 'Lesson session not found.', 'NOT_FOUND');
  await assertCourseServing(session.enrollment.courseId);
  await assertLinkedCourseAccess(studentId, session.enrollment.courseId); // AI-led course: an expired trial / pass stops the AI teacher
  const seat: Seat | null = needSeat ? await requireSeat(studentId, session.enrollment.courseId) : null; // no pass / school seat: no AI
  return { ...session, seat: seat as Seat }; // seat is read only on the needSeat path, where it is never null
}

// BASIC pass: the lesson opens with its own plan (written in the teaching language by the planner), at no AI cost.
export function basicOpening(ctx: LessonContext): string {
  const lines = [`**${ctx.lessonNumber}. ${ctx.title}**`, '', ctx.summary];
  if (ctx.objectives.length) lines.push('', ...ctx.objectives.map((o) => `- ${o}`));
  if (ctx.realWorldExample) lines.push('', `> ${ctx.realWorldExample}`);
  if (ctx.keyPoints?.length) lines.push('', ...ctx.keyPoints.map((k) => `**${k}**`));
  return lines.join('\n').trim();
}

function toChatHistory(rows: { role: string; content: string }[]): AzureChatMessage[] {
  return rows.map((m) => ({ role: m.role === 'student' ? 'user' : 'assistant', content: m.content }));
}

// Public shape of a session (answer keys are never sent to the browser).
export async function getLessonSession(studentId: string, sessionId: string) {
  await sessionForStudent(studentId, sessionId, false);
  const s = await prisma.mentorLessonSession.findUniqueOrThrow({
    where: { id: sessionId },
    include: {
      lesson: { select: { id: true, position: true, title: true, kind: true, objectives: true, date: true } },
      messages: { orderBy: { createdAt: 'asc' }, select: { id: true, role: true, content: true, createdAt: true } },
      tasks: {
        orderBy: { createdAt: 'asc' },
        // answerKey is read only so publicTask can mark an ANSWERED quiz; it is never sent as-is.
        select: { id: true, type: true, isHomework: true, difficulty: true, content: true, answerKey: true, answer: true, attachment: true, score: true, feedback: true, submittedAt: true, gradedAt: true, topic: true, isRemedial: true },
      },
    },
  });
  // Where the learner stands on the topics this lesson touched and ever got wrong: the lesson's weak-spot banner is rebuilt from
  // this after a reload (it used to live only in the browser's memory and vanished).
  const topics = [...new Set(s.tasks.map((t) => cleanTopic(t.topic, s.lesson.title)))];
  const weakRows = topics.length
    ? await prisma.mentorTopicMastery.findMany({ where: { enrollmentId: s.enrollmentId, topic: { in: topics }, failures: { gt: 0 } }, select: { topic: true, failures: true, streak: true, requiredStreak: true } })
    : [];
  const weakTopics = weakRows.map((m) => ({ topic: m.topic, status: masteryStatus(m) }));
  return { ...s, tasks: s.tasks.map(publicTask), weakTopics, lesson: { ...s.lesson, date: s.lesson.date.toISOString().slice(0, 10) } };
}

export async function startLessonSession(studentId: string, courseId: string, lessonId: string, locale: string) {
  const enrollment = await assertEnrolled(studentId, courseId);
  await assertCourseServing(courseId);
  await assertLinkedCourseAccess(studentId, courseId);
  const seat = await requireSeat(studentId, courseId);
  const lesson = await prisma.mentorLesson.findFirst({ where: { id: lessonId, courseId }, select: { id: true } });
  if (!lesson) throw new CourseMentorError(404, 'Lesson not found.', 'NOT_FOUND');

  const existing = await prisma.mentorLessonSession.findUnique({ where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId } } });
  if (existing) return getLessonSession(studentId, existing.id);

  await assertLessonOpen(enrollment.id, courseId, lessonId); // teacher-led course: a future lesson stays locked until its date or a teacher unlock
  await assertLessonNotPaused(studentId, courseId, lessonId); // Focus Guard: a lesson paused before its first open costs no opening AI call either
  const safeLocale = SAFE_LOCALES.includes(locale) ? locale : 'ka';
  let opening: string;
  if (seat.tier === 'BASIC') {
    opening = basicOpening(await loadLessonContext(enrollment.id, lessonId, safeLocale, 0));
  } else {
    await consumeUsage(studentId, 'messages', { tier: seat.limits });
    const ctx = await loadLessonContext(enrollment.id, lessonId, safeLocale);
    opening = await chatWithMini(
      [
        { role: 'system', content: buildTutorSystemPrompt(ctx) },
        { role: 'user', content: OPENING_INSTRUCTION },
      ],
      900,
      { userId: studentId, kind: 'CHAT', courseId }
    );
  }
  const session = await prisma.mentorLessonSession.create({
    data: { enrollmentId: enrollment.id, lessonId, locale: safeLocale, messages: { create: { role: 'mentor', content: opening } } },
  });
  return getLessonSession(studentId, session.id);
}

export async function sendStudentMessage(studentId: string, sessionId: string, text: string) {
  const session = await sessionForStudent(studentId, sessionId);
  if (session.status === 'COMPLETED') throw new CourseMentorError(409, 'This lesson is finished.', 'LESSON_DONE');
  await assertLessonNotPaused(studentId, session.enrollment.courseId, session.lessonId); // Focus Guard: a paused lesson costs no AI call
  const message = text.trim().slice(0, MAX_MESSAGE_CHARS);
  if (!message) throw new CourseMentorError(400, 'Write a message.', 'EMPTY');
  const usage = { tier: session.seat.limits };
  // BASIC: the daily trial (a few messages) is spent; the message says how to get the full mentor.
  await consumeUsage(studentId, 'messages', usage).catch((err) => {
    if (session.seat.tier === 'BASIC' && err instanceof CourseMentorError && err.code === 'DAILY_LIMIT') {
      throw new CourseMentorError(429, "Today's trial messages are used up. The Mentor pass opens the full AI mentor.", 'BASIC_CHAT_LIMIT');
    }
    throw err;
  });
  // Holders of the paid AI tools pass spend credits on the conversation (lessons and quizzes stay open).
  // Out of credits: the mentor stops answering until the next paid 30-day period (a fresh 80) or a top-up.
  const credits: Array<string> = [];
  const spendOrStop = async (action: 'mentor.message' | 'mentor.escalation') => {
    // Only AI-led catalog courses spend the 29 GEL pass credits: a mentor pass or a school seat already paid for this chat.
    if (session.seat.source !== 'AGENT_COURSE') return;
    try {
      const spent = await spendCreditsIfMetered(studentId, action, 'course-mentor');
      if (spent) credits.push(spent.ledgerId);
    } catch (err) {
      if (err instanceof CreditLimitError) throw new CourseMentorError(429, "This period's AI credits are used up.", 'CREDITS_EXHAUSTED');
      throw err;
    }
  };
  let escalate = false;
  let reply: string;
  try {
    await spendOrStop('mentor.message');

    const history = await prisma.mentorLessonSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: { messages: { orderBy: { createdAt: 'desc' }, take: HISTORY_TURNS, select: { role: true, content: true } } },
    });
    const turns = history.messages.reverse();
    // "Wrong answers" signal: recently graded tasks of this session below 50.
    const recentWrong = await prisma.mentorTask.count({
      where: { sessionId, gradedAt: { gte: new Date(Date.now() - 20 * 60_000) }, score: { lt: 50 } },
    });
    escalate = shouldEscalate({ message, recentWrongAnswers: recentWrong }) && (await tryConsumeUsage(studentId, 'escalations', usage));
    if (escalate) {
      // The bigger model costs more credits; when they are short the mini model answers instead.
      try {
        await spendOrStop('mentor.escalation');
      } catch (err) {
        if (err instanceof CourseMentorError && err.code === 'CREDITS_EXHAUSTED') escalate = false;
        else throw err;
      }
    }

    const ctx = await loadLessonContext(session.enrollmentId, session.lessonId, session.locale, escalate ? 2 : 4);
    const messages: AzureChatMessage[] = [
      { role: 'system', content: buildTutorSystemPrompt(ctx) },
      ...toChatHistory(escalate ? turns.slice(-ESCALATED_HISTORY_TURNS) : turns),
      { role: 'user', content: message },
    ];
    const meter = { userId: studentId, kind: 'CHAT' as const, courseId: session.enrollment.courseId };
    reply = escalate ? await chatWithMain(messages, 900, meter) : await chatWithMini(messages, 900, meter);
  } catch (err) {
    // No answer, no charge: whatever failed (the model, the lesson context, a second spend), every credit taken is given back.
    await Promise.all(credits.map((id) => refundCredits(id).catch((e) => console.error('[ai-credits] refund failed:', e))));
    throw err;
  }

  await prisma.mentorAgentMessage.createMany({
    data: [
      { sessionId, role: 'student', content: message },
      { sessionId, role: 'mentor', content: reply },
    ],
  });
  return { reply, escalated: escalate };
}

const evaluationSchema = z.object({
  summary: z.string().trim().min(1).max(2000),
  objectivesReached: z.array(z.string().max(300)).max(10).default([]),
  strengths: z.array(z.string().max(300)).max(8).default([]),
  struggles: z.array(z.string().max(300)).max(8).default([]),
  nextSteps: z.array(z.string().max(300)).max(8).default([]),
  engagement: z.enum(['low', 'medium', 'high']).default('medium'),
});

// Ends the lesson: score = average of graded in-class + homework tasks,
// evaluation written by gpt-4o for the teacher (and shown to the student).
export async function finishLessonSession(studentId: string, sessionId: string) {
  const session = await sessionForStudent(studentId, sessionId);
  if (session.status === 'COMPLETED') {
    // Idempotent retry: if the first finish completed the session but the catalog mark failed once, a later call repairs it.
    await markCatalogLessonDone(studentId, session.lessonId).catch((err) => console.error('[courseMentor] could not mark the catalog lesson done:', err instanceof Error ? err.message : err));
    return getLessonSession(studentId, sessionId);
  }
  await assertLessonNotPaused(studentId, session.enrollment.courseId, session.lessonId); // Focus Guard: finishing costs an AI evaluation
  // An AI-led course with a pass bar (CourseAgentConfig.lessonPassScore): the graded tasks must reach it - checked BEFORE the AI
  // evaluation is paid for, and the session stays open so the learner can practise more and try again. No bar = unchanged behaviour.
  await assertLessonPassed(sessionId, await lessonPassBar(session.enrollment.courseId));
  const basic = session.seat.tier === 'BASIC';
  // BASIC ends without the AI evaluation (the score and the answers still reach the teacher).
  if (!basic) await consumeUsage(studentId, 'aiCalls', { tier: session.seat.limits });

  const full = await prisma.mentorLessonSession.findUniqueOrThrow({
    where: { id: sessionId },
    include: {
      lesson: { select: { title: true, objectives: true } },
      messages: { orderBy: { createdAt: 'asc' }, select: { role: true, content: true } },
      tasks: { select: { type: true, content: true, score: true, answerKey: true, feedback: true, gradedAt: true } },
    },
  });
  const chatExcerpt = full.messages
    .slice(-30)
    .map((m) => `${m.role === 'student' ? 'STUDENT' : 'MENTOR'}: ${m.content.slice(0, 600)}`)
    .join('\n');
  const taskResults = full.tasks.map((t) => ({
    title: (t.content as { title?: string }).title ?? t.type,
    type: t.type,
    score: t.score,
    mistakes: ((t.answerKey as { lastMistakes?: string[] }).lastMistakes ?? []).slice(0, 4),
  }));
  const evaluation = basic ? null : await jsonWithModel(
    'main',
    buildEvaluationPrompt({ locale: full.locale, lessonTitle: full.lesson.title, objectives: full.lesson.objectives, chatExcerpt, taskResults }),
    evaluationSchema,
    1500,
    { userId: studentId, kind: 'TASK', courseId: session.enrollment.courseId }
  );
  const graded = full.tasks.filter((t) => t.score !== null);
  const score = graded.length ? graded.reduce((a, t) => a + (t.score ?? 0), 0) / graded.length : null;

  await prisma.mentorLessonSession.update({
    where: { id: sessionId },
    data: { status: 'COMPLETED', completedAt: new Date(), score, ...(evaluation ? { evaluation } : {}) },
  });
  // AI-led catalog course: the finished lesson counts towards the course completion / certificate (progressBridge.ts). Best effort.
  await markCatalogLessonDone(studentId, session.lessonId).catch((err) => console.error('[courseMentor] could not mark the catalog lesson done:', err instanceof Error ? err.message : err));
  return getLessonSession(studentId, sessionId);
}
