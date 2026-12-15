/**
 * Book Studio — Stage 1: outline generation + the outline gate (plan §4 Stage 1, §9A.1).
 * Exports: generateOutline, approveOutline, getOutline, estimateOutlineCost.
 *
 * The outline is DRAFT until an admin approves it (admin gate #1). Approval locks the project language (plan §9A.1: the language
 * cannot change after the outline gate). Regenerating a draft outline is allowed and costs money (shown to the admin first);
 * an APPROVED outline is never overwritten.
 */
import { prisma } from '../../../lib/prisma';
import { bibleSchema } from '../../../schemas/bookStudioBible';
import { outlineSchema } from '../../../schemas/bookStudioManuscript';
import { getOrCreateBible } from '../bible/bibleService';
import { writeAudit } from '../projects';
import { estimateTextCostUsd } from './estimates';
import { buildOutlinePrompt } from './prompts';
import { runJsonStage } from './stageRunner';
import { TextModel } from './modelClient';
import { CostGuard } from '../cost/costGuard';
import { assertOutputLanguage } from '../qa/linguisticQa';

const OUTLINE_MAX_TOKENS = 6000;
// Georgian costs ~4 tokens per word; beyond this a single chapter call would be cut off at the output limit and fail (billed).
const KA_MAX_WORDS_PER_CHAPTER = 3000;

export class PipelineStateError extends Error {
  readonly status = 409;
}

export function getOutline(projectId: string) {
  return prisma.studioOutline.findUnique({ where: { projectId } });
}

function assertParams(language: 'EN' | 'KA', p: { chapters: number; wordsPerChapter: number }) {
  if (language === 'KA' && p.wordsPerChapter > KA_MAX_WORDS_PER_CHAPTER) {
    throw new PipelineStateError(`Georgian chapters are limited to ${KA_MAX_WORDS_PER_CHAPTER} words (a longer one would not fit in one model answer).`);
  }
}

async function loadReady(projectId: string) {
  const bibleRow = await getOrCreateBible(projectId);
  const bible = bibleSchema.parse(bibleRow.json);
  if (!bible.premise.logline.trim() || !bible.style.voice.trim()) {
    throw new PipelineStateError('Fill in the Bible (premise logline and style voice) before generating an outline.');
  }
  return { bible, bibleVersion: bibleRow.version };
}

export async function estimateOutlineCost(projectId: string, p: { chapters: number; wordsPerChapter: number }) {
  const { bible } = await loadReady(projectId);
  assertParams(bible.meta.language, p);
  const prompt = buildOutlinePrompt(bible, p);
  const usd = estimateTextCostUsd({ promptChars: prompt.text.length, language: bible.meta.language, maxOutputTokens: OUTLINE_MAX_TOKENS });
  return { estimateUsd: usd, worstCaseUsd: Math.round(usd * 2 * 10_000) / 10_000, note: 'worst case = one retry after an unusable answer' };
}

export async function generateOutline(
  projectId: string, adminId: string, p: { chapters: number; wordsPerChapter: number },
  deps: { model?: TextModel; guard?: CostGuard } = {},
) {
  const existing = await getOutline(projectId);
  if (existing?.status === 'APPROVED') throw new PipelineStateError('The outline is approved and cannot be regenerated.');
  const { bible, bibleVersion } = await loadReady(projectId);
  assertParams(bible.meta.language, p);
  const prompt = buildOutlinePrompt(bible, p);
  const allowedLatin = bible.style.nameRegistry.map((n) => n.name);
  const { value, costUsd } = await runJsonStage({
    projectId, language: bible.meta.language, stage: 'outline', prompt, schema: outlineSchema, maxOutputTokens: OUTLINE_MAX_TOKENS, temperature: 0.7,
    validate: (o) => {
      // The admin chose the size and the price: the model may not change the chapter count.
      if (o.chapters.length !== p.chapters) throw new Error(`the outline has ${o.chapters.length} chapters, ${p.chapters} were requested`);
      assertOutputLanguage(bible.meta.language, [o.title, o.subtitle ?? '', ...o.chapters.flatMap((c) => [c.title, c.summary, ...c.beats])].join('\n'), allowedLatin);
    },
    model: deps.model, guard: deps.guard,
  });
  // The model's per-chapter length also sets the spending ceiling of every later call: keep it within 30% of what the admin asked for.
  const lo = Math.round(p.wordsPerChapter * 0.7);
  const hi = Math.round(p.wordsPerChapter * 1.3);
  const bounded = { ...value, chapters: value.chapters.map((c) => ({ ...c, targetWords: Math.min(hi, Math.max(lo, c.targetWords)) })) };
  // Conditional write: approval may have landed while the model was working; an approved outline is never overwritten.
  let row;
  if (existing) {
    const res = await prisma.studioOutline.updateMany({ where: { projectId, status: 'DRAFT' }, data: { json: bounded, bibleVersion, promptVersion: prompt.version } });
    if (res.count !== 1) throw new PipelineStateError('The outline was approved while a new one was being generated; the new draft was discarded.');
    row = await prisma.studioOutline.findUniqueOrThrow({ where: { projectId } });
  } else {
    try { row = await prisma.studioOutline.create({ data: { projectId, json: bounded, bibleVersion, promptVersion: prompt.version } }); } catch (err) {
      if ((err as { code?: string }).code === 'P2002') throw new PipelineStateError('Another outline was saved first.');
      throw err;
    }
  }
  await writeAudit(adminId, 'outline.generate', projectId, { costUsd, chapters: bounded.chapters.length });
  return { outline: row, costUsd };
}

export async function approveOutline(projectId: string, adminId: string) {
  const row = await getOutline(projectId);
  if (!row) throw new PipelineStateError('There is no outline to approve.');
  if (row.status === 'APPROVED') return row;
  const updated = await prisma.studioOutline.update({ where: { projectId }, data: { status: 'APPROVED', approvedById: adminId, approvedAt: new Date() } });
  await writeAudit(adminId, 'outline.approve', projectId, {});
  return updated;
}
