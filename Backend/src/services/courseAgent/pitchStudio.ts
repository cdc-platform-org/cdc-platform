/**
 * AI-led course — Pitch Studio: the learner's startup profile and per-section pitch drafts with AI evaluation.
 * Exports: saveProject, getProject, evaluateDraft, listDrafts, ProjectInput.
 *
 * Text-only. Every evaluated draft is kept (append-only) so the learner can
 * see improvement over time; the pitch is always written in the course's
 * target language, the feedback in the learner's explanation language.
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
import { buildPitchEvaluationPrompt, PITCH_SECTIONS, PitchProfile, PitchSection } from './prompts';

const field = z.string().trim().max(1500).optional();
export const STARTUP_STAGES = ['IDEA', 'PRE_SEED', 'SEED', 'GROWTH'] as const;
export const FUNDRAISING_GOALS = ['GRANT', 'ANGEL', 'SEED', 'DEMO_DAY'] as const;
export const projectSchema = z.object({
  startupName: z.string().trim().min(1).max(120),
  oneLiner: z.string().trim().max(300).optional(),
  profile: z.object({
    idea: field, problem: field, solution: field, market: field, traction: field, businessModel: field, ask: field,
    industry: z.string().trim().max(120).optional(),
    stage: z.enum(STARTUP_STAGES).optional(),
    fundraisingGoal: z.enum(FUNDRAISING_GOALS).optional(),
  }),
});
export type ProjectInput = z.infer<typeof projectSchema>;

const evaluationSchema = z.object({
  scores: z.object({
    hook: z.number().min(0).max(100),
    clarity: z.number().min(0).max(100),
    evidence: z.number().min(0).max(100),
    specificity: z.number().min(0).max(100),
    language: z.number().min(0).max(100),
  }),
  overall: z.number().min(0).max(100),
  strengths: z.array(z.string().max(400)).max(4).default([]),
  issues: z.array(z.string().max(400)).max(5).default([]),
  improvedText: z.string().max(8000),
  languageNotes: z.array(z.string().max(500)).max(5).default([]),
});

export async function saveProject(userId: string, courseId: string, input: ProjectInput) {
  await assertAgentCourseAccess(userId, courseId);
  const data = { startupName: input.startupName, oneLiner: input.oneLiner ?? null, profile: input.profile as Prisma.InputJsonValue };
  return prisma.pitchProject.upsert({ where: { userId_courseId: { userId, courseId } }, create: { userId, courseId, ...data }, update: data });
}

export async function getProject(userId: string, courseId: string) {
  await assertAgentCourseAccess(userId, courseId);
  return prisma.pitchProject.findUnique({ where: { userId_courseId: { userId, courseId } } });
}

export async function evaluateDraft(userId: string, courseId: string, input: { section: string; text: string; locale: unknown }) {
  const config = await assertAgentCourseAccess(userId, courseId);
  if (!(PITCH_SECTIONS as readonly string[]).includes(input.section)) throw new CourseMentorError(400, 'Unknown pitch section.', 'BAD_SECTION');
  const section = input.section as PitchSection;
  const text = input.text.trim();
  if (text.length < 20) throw new CourseMentorError(400, 'Write a little more before asking for feedback.', 'TOO_SHORT');
  const project = await prisma.pitchProject.findUnique({ where: { userId_courseId: { userId, courseId } } });
  if (!project) throw new CourseMentorError(409, 'Describe your startup first.', 'NO_PROJECT');

  await consumeUsage(userId, 'aiCalls');
  const locale = normalizeLocale(input.locale);
  const knowledge = await loadKnowledgeForPrompt(courseId);
  const last = await prisma.pitchDraftVersion.findFirst({ where: { projectId: project.id, section }, orderBy: { version: 'desc' }, select: { version: true, overallScore: true } });

  const evaluation = await jsonWithModel(
    'main',
    buildPitchEvaluationPrompt({
      section,
      startupName: project.startupName,
      profile: project.profile as PitchProfile,
      text,
      previousScore: last?.overallScore ?? null,
      targetLanguage: config.targetLanguage,
      explanationLocale: locale,
      knowledgeBlock: renderKnowledgeBlock(knowledge, 14),
      studentBlock: renderStudentContext(project),
      sourcesBlock: await loadCourseSources(courseId, `${section.replace(/_/g, ' ')} pitch ${text.slice(0, 300)}`),
    }),
    evaluationSchema,
    2200
  );

  return prisma.pitchDraftVersion.create({
    data: {
      projectId: project.id,
      section,
      version: (last?.version ?? 0) + 1,
      text,
      evaluation: evaluation as Prisma.InputJsonValue,
      overallScore: evaluation.overall,
      explanationLocale: locale,
      knowledgeVersionId: knowledge ? (await prisma.courseAgentConfig.findUnique({ where: { courseId }, select: { activeKnowledgeVersionId: true } }))?.activeKnowledgeVersionId ?? null : null,
    },
  });
}

export async function listDrafts(userId: string, courseId: string, section?: string) {
  await assertAgentCourseAccess(userId, courseId);
  const project = await prisma.pitchProject.findUnique({ where: { userId_courseId: { userId, courseId } }, select: { id: true } });
  if (!project) return [];
  return prisma.pitchDraftVersion.findMany({
    where: { projectId: project.id, ...(section ? { section } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
}
