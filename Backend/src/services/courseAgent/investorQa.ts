/**
 * AI-led course — Investor Q&A simulation (text).
 * Exports: startQaSession, answerQaTurn, getQaSession, listQaSessions.
 *
 * One AI call per answer returns the grade + feedback and the next question;
 * after the last answer a second call writes the summary report. Questions
 * are always in the target language; feedback is in the learner's explanation
 * language (switchable per session start).
 */
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { jsonWithModel } from '../courseMentorAgent/mentorModels';
import { consumeUsage } from '../courseMentorAgent/usageLimits';
import { CourseMentorError } from '../courseMentorAgent/types';
import { assertAgentCourseAccess, normalizeLocale } from './access';
import { loadKnowledgeForPrompt, renderKnowledgeBlock } from './knowledgeBlock';
import { loadCourseSources, renderStudentContext } from './studentContext';
import { buildInvestorReportPrompt, buildInvestorTurnPrompt, INVESTOR_PERSONAS, InvestorPersona, PitchProfile } from './prompts';

const MAX_ANSWER_CHARS = 3000;

const firstQuestionSchema = z.object({ nextQuestion: z.string().trim().min(5).max(600) });
const turnSchema = z.object({
  score: z.number().min(0).max(100),
  feedback: z.object({
    strengths: z.array(z.string().max(400)).max(3).default([]),
    weaknesses: z.array(z.string().max(400)).max(3).default([]),
    betterAnswer: z.string().max(3000).default(''),
    languageNotes: z.array(z.string().max(500)).max(4).default([]),
  }),
  nextQuestion: z.string().trim().min(5).max(600).nullable().optional(),
});
const reportSchema = z.object({
  summary: z.string().max(2500),
  strengths: z.array(z.string().max(400)).max(4).default([]),
  weaknesses: z.array(z.string().max(400)).max(4).default([]),
  phrasesToUse: z.array(z.string().max(300)).max(6).default([]),
  nextSteps: z.array(z.string().max(400)).max(4).default([]),
});

async function loadOwned(userId: string, sessionId: string) {
  const session = await prisma.investorQASession.findUnique({
    where: { id: sessionId },
    include: { project: true, turns: { orderBy: { position: 'asc' } } },
  });
  if (!session || session.userId !== userId) throw new CourseMentorError(404, 'Session not found.', 'NOT_FOUND');
  return session;
}

export async function getQaSession(userId: string, sessionId: string) {
  return loadOwned(userId, sessionId);
}

export async function listQaSessions(userId: string, courseId: string) {
  await assertAgentCourseAccess(userId, courseId);
  return prisma.investorQASession.findMany({
    where: { userId, project: { courseId } },
    orderBy: { createdAt: 'desc' },
    take: 30,
    select: { id: true, persona: true, status: true, score: true, maxTurns: true, createdAt: true, completedAt: true },
  });
}

export async function startQaSession(userId: string, courseId: string, input: { persona: string; locale: unknown; maxTurns?: number }) {
  const config = await assertAgentCourseAccess(userId, courseId);
  if (!(INVESTOR_PERSONAS as readonly string[]).includes(input.persona)) throw new CourseMentorError(400, 'Unknown investor type.', 'BAD_PERSONA');
  const persona = input.persona as InvestorPersona;
  const project = await prisma.pitchProject.findUnique({ where: { userId_courseId: { userId, courseId } } });
  if (!project) throw new CourseMentorError(409, 'Describe your startup first.', 'NO_PROJECT');

  const open = await prisma.investorQASession.findFirst({ where: { projectId: project.id, status: 'IN_PROGRESS' }, select: { id: true } });
  if (open) return loadOwned(userId, open.id);

  await consumeUsage(userId, 'aiCalls');
  const locale = normalizeLocale(input.locale);
  const maxTurns = Math.min(10, Math.max(3, input.maxTurns ?? 6));
  const knowledge = await loadKnowledgeForPrompt(courseId);
  const { nextQuestion } = await jsonWithModel(
    'mini',
    buildInvestorTurnPrompt({
      persona, startupName: project.startupName, profile: project.profile as PitchProfile, history: [], answeredQuestion: null, answer: null,
      position: 0, maxTurns, targetLanguage: config.targetLanguage, explanationLocale: locale, knowledgeBlock: renderKnowledgeBlock(knowledge, 12),
      studentBlock: renderStudentContext(project), sourcesBlock: await loadCourseSources(courseId, 'investor questions objections traction market business model', 2),
    }),
    firstQuestionSchema,
    500
  );
  const session = await prisma.investorQASession.create({
    data: {
      projectId: project.id, userId, persona, maxTurns, explanationLocale: locale, knowledgeVersionId: config.activeKnowledgeVersionId,
      turns: { create: { position: 1, question: nextQuestion } },
    },
  });
  return loadOwned(userId, session.id);
}

export async function answerQaTurn(userId: string, sessionId: string, rawAnswer: string) {
  const session = await loadOwned(userId, sessionId);
  if (session.status !== 'IN_PROGRESS') throw new CourseMentorError(409, 'This simulation is finished.', 'SESSION_DONE');
  const turn = session.turns[session.turns.length - 1];
  if (!turn || turn.answer !== null) throw new CourseMentorError(409, 'No open question.', 'NO_OPEN_QUESTION');
  const answer = rawAnswer.trim().slice(0, MAX_ANSWER_CHARS);
  if (answer.length < 2) throw new CourseMentorError(400, 'Write your answer.', 'EMPTY');

  const config = await assertAgentCourseAccess(userId, session.project.courseId);
  await consumeUsage(userId, 'aiCalls');
  const knowledge = await loadKnowledgeForPrompt(session.project.courseId);
  const persona = session.persona as InvestorPersona;
  const history = session.turns.slice(0, -1).map((t) => ({ question: t.question, answer: t.answer }));

  const result = await jsonWithModel(
    'main',
    buildInvestorTurnPrompt({
      persona, startupName: session.project.startupName, profile: session.project.profile as PitchProfile, history,
      answeredQuestion: turn.question, answer, position: turn.position, maxTurns: session.maxTurns,
      targetLanguage: config.targetLanguage, explanationLocale: session.explanationLocale, knowledgeBlock: renderKnowledgeBlock(knowledge, 12),
      studentBlock: renderStudentContext(session.project), sourcesBlock: await loadCourseSources(session.project.courseId, `${turn.question} ${answer.slice(0, 300)}`, 2),
    }),
    turnSchema,
    1600
  );

  const last = turn.position >= session.maxTurns;
  if (!last && !result.nextQuestion) throw new Error('Investor did not produce the next question.');

  await prisma.investorQATurn.update({
    where: { id: turn.id },
    data: { answer, feedback: result.feedback as Prisma.InputJsonValue, score: result.score, answeredAt: new Date() },
  });

  if (!last) {
    await prisma.investorQATurn.create({ data: { sessionId, position: turn.position + 1, question: result.nextQuestion as string } });
    return loadOwned(userId, sessionId);
  }

  const turns = [...session.turns.slice(0, -1), { ...turn, answer, score: result.score }];
  const report = await jsonWithModel(
    'main',
    buildInvestorReportPrompt({
      persona, startupName: session.project.startupName, targetLanguage: config.targetLanguage, explanationLocale: session.explanationLocale,
      turns: turns.map((t) => ({ question: t.question, answer: t.answer, score: t.score })),
    }),
    reportSchema,
    1500
  );
  const scored = turns.filter((t) => t.score !== null);
  const score = scored.length ? scored.reduce((a, t) => a + (t.score ?? 0), 0) / scored.length : null;
  await prisma.investorQASession.update({
    where: { id: sessionId },
    data: { status: 'COMPLETED', completedAt: new Date(), score, report: report as Prisma.InputJsonValue },
  });
  return loadOwned(userId, sessionId);
}
