/**
 * Book Studio — Stage 2 + 3: draft one chapter, run linguistic QA, repair flagged blocks, update the book memory (plan §4, §9A.4).
 * Exports: draftChapter, estimateChapterCost, approveChapter, listChapters, getChapter, ChapterResult.
 *
 * Per chapter: draft (1 call) -> up to 2 QA cycles. A cycle = deterministic QA; for KA also the mandatory Georgian literary-editor
 * review (model findings); then ONLY the flagged blocks are rewritten (never the whole chapter, to avoid drift). A chapter whose
 * QA still has ERRORs after the cycles is saved as QA_FAILED with the report, not silently shipped. A KA chapter never reaches
 * READY_FOR_REVIEW without the editor pass having run. Every call goes through runJsonStage -> costGuard.reserve().
 * Prior chapters are context (memory + last 300 words); an APPROVED chapter is never overwritten.
 */
import { z } from 'zod';
import { prisma } from '../../../lib/prisma';
import { Bible, bibleSchema } from '../../../schemas/bookStudioBible';
import {
  Block, blockSchema, blocksToText, chapterDocSchema, countWords, Finding, findingsDocSchema, outlineSchema, Outline,
} from '../../../schemas/bookStudioManuscript';
import { getOrCreateBible } from '../bible/bibleService';
import { CostGuard } from '../cost/costGuard';
import { assertOutputLanguage, QaReport, runQa } from '../qa/linguisticQa';
import { writeAudit } from '../projects';
import { estimateTextCostUsd, maxOutputTokensForChapter } from './estimates';
import { TextModel } from './modelClient';
import { PipelineStateError } from './outline';
import { buildChapterPrompt, buildEditorReviewPrompt, buildMemoryPrompt, buildRewritePrompt, MEMORY_MAX_CHARS, PROMPT_VERSION } from './prompts';
import { runJsonStage } from './stageRunner';

const MAX_QA_CYCLES = 2;
const REVIEW_TOKENS = 2500;
const REWRITE_TOKENS = 4000;
const MEMORY_TOKENS = 900;

export interface ChapterResult { chapterId: string; number: number; status: string; report: QaReport; costUsd: number; cycles: number }

export const listChapters = (projectId: string) => prisma.studioChapter.findMany({ where: { projectId }, orderBy: { number: 'asc' }, select: { id: true, number: true, title: true, status: true, wordCount: true, bibleVersion: true, updatedAt: true } });
export const getChapter = (projectId: string, number: number) => prisma.studioChapter.findUnique({ where: { projectId_number: { projectId, number } } });

async function loadContext(projectId: string, number: number) {
  const outlineRow = await prisma.studioOutline.findUnique({ where: { projectId } });
  if (!outlineRow || outlineRow.status !== 'APPROVED') throw new PipelineStateError('Approve the outline before drafting chapters.');
  const outline: Outline = outlineSchema.parse(outlineRow.json);
  if (number < 1 || number > outline.chapters.length) throw new PipelineStateError(`The outline has ${outline.chapters.length} chapters.`);
  const bibleRow = await getOrCreateBible(projectId);
  const bible = bibleSchema.parse(bibleRow.json);
  const prev = number > 1 ? await getChapter(projectId, number - 1) : null;
  if (number > 1 && !prev) throw new PipelineStateError(`Draft chapter ${number - 1} first: each chapter reads the previous one for continuity.`);
  const prevBlocks = prev ? z.array(blockSchema).parse(prev.blocks) : [];
  const words = blocksToText(prevBlocks).split(/\s+/u).filter(Boolean);
  return { outline, bible, bibleVersion: bibleRow.version, memory: prev?.memoryAfter ?? '', previousTail: words.slice(-300).join(' ') };
}

/** Admin-facing price shown BEFORE the click: expected (draft + review + memory) and worst case (+ rewrite cycles, retries). */
export async function estimateChapterCost(projectId: string, number: number) {
  const c = await loadContext(projectId, number);
  const lang = c.bible.meta.language;
  const ch = c.outline.chapters[number - 1];
  const draftPrompt = buildChapterPrompt({ bible: c.bible, outline: c.outline, chapterNumber: number, memory: c.memory, previousTail: c.previousTail });
  const draft = estimateTextCostUsd({ promptChars: draftPrompt.text.length, language: lang, maxOutputTokens: maxOutputTokensForChapter(lang, ch.targetWords) });
  const chapterChars = ch.targetWords * (lang === 'KA' ? 8 : 6);
  const review = lang === 'KA' ? estimateTextCostUsd({ promptChars: draftPrompt.text.length + chapterChars, language: lang, maxOutputTokens: REVIEW_TOKENS }) : 0;
  const rewrite = estimateTextCostUsd({ promptChars: draftPrompt.text.length / 2 + chapterChars / 3, language: lang, maxOutputTokens: REWRITE_TOKENS });
  const memory = estimateTextCostUsd({ promptChars: MEMORY_MAX_CHARS + chapterChars, language: lang, maxOutputTokens: MEMORY_TOKENS });
  const expected = draft + review * 1 + memory;
  const worst = draft * 2 + (review + rewrite) * MAX_QA_CYCLES + memory;
  const r = (n: number) => Math.round(n * 10_000) / 10_000;
  return { language: lang, expectedUsd: r(expected), worstCaseUsd: r(worst), parts: { draft: r(draft), review: r(review), rewritePerCycle: r(rewrite), memory: r(memory) } };
}

function paragraphsOf(blocks: Block[]): string[] {
  return blocks.map((b) => blocksToText([b])).filter(Boolean);
}
/** Maps a paragraph number from runQa (1-based over non-empty block texts) back to the block index. */
function blockIndexByParagraph(blocks: Block[]): number[] {
  const idx: number[] = [];
  blocks.forEach((b, i) => { if (blocksToText([b])) idx.push(i); });
  return idx;
}

function deterministicFindings(report: QaReport, blocks: Block[]): Array<{ index: number; findings: Finding[] }> {
  const map = blockIndexByParagraph(blocks);
  const byBlock = new Map<number, Finding[]>();
  const add = (index: number | undefined, f: Finding) => { if (index === undefined) return; byBlock.set(index, [...(byBlock.get(index) ?? []), f]); };
  for (const h of report.hits) add(map[h.paragraph - 1], { span: h.phrase, category: h.code === 'CALQUE_DENSITY' ? 'calque' : 'filler', severity: 'error', suggestion: '' });
  for (const i of report.issues) {
    if (i.severity === 'ERROR' && i.paragraph) add(map[i.paragraph - 1], { span: blocksToText([blocks[map[i.paragraph - 1]]]).slice(0, 120), category: i.code === 'LANGUAGE_LEAKAGE' || i.code === 'CYRILLIC_RUN' ? 'register' : 'spelling', severity: 'error', suggestion: i.detail });
  }
  return [...byBlock.entries()].map(([index, findings]) => ({ index, findings }));
}

/** Locates the block a model finding refers to by its quoted span. */
function modelFindingsToBlocks(findings: Finding[], blocks: Block[]): Array<{ index: number; findings: Finding[] }> {
  const byBlock = new Map<number, Finding[]>();
  for (const f of findings) {
    const i = blocks.findIndex((b) => blocksToText([b]).includes(f.span));
    if (i >= 0) byBlock.set(i, [...(byBlock.get(i) ?? []), f]);
  }
  return [...byBlock.entries()].map(([index, findings]) => ({ index, findings }));
}

function mergeFlagged(...lists: Array<Array<{ index: number; findings: Finding[] }>>) {
  const m = new Map<number, Finding[]>();
  for (const l of lists) for (const e of l) m.set(e.index, [...(m.get(e.index) ?? []), ...e.findings]);
  return [...m.entries()].map(([index, findings]) => ({ index, findings })).sort((a, b) => a.index - b.index);
}

export async function draftChapter(projectId: string, number: number, adminId: string, deps: { model?: TextModel; guard?: CostGuard } = {}): Promise<ChapterResult> {
  const existing = await getChapter(projectId, number);
  if (existing?.status === 'APPROVED') throw new PipelineStateError('This chapter is approved. Unapprove it before redrafting.');
  const c = await loadContext(projectId, number);
  const lang = c.bible.meta.language;
  const ch = c.outline.chapters[number - 1];
  const allowedLatin = c.bible.style.nameRegistry.flatMap((n) => [n.name, n.transliteration ?? '']).filter(Boolean);
  const common = { projectId, model: deps.model, guard: deps.guard };
  const itemKey = String(number);
  let cost = 0;

  const draftPrompt = buildChapterPrompt({ bible: c.bible, outline: c.outline, chapterNumber: number, memory: c.memory, previousTail: c.previousTail });
  const drafted = await runJsonStage({
    ...common, language: lang, stage: 'chapter-draft', itemKey, prompt: draftPrompt, schema: chapterDocSchema,
    maxOutputTokens: maxOutputTokensForChapter(lang, ch.targetWords), temperature: 0.8,
    validate: (d) => assertOutputLanguage(lang, blocksToText(d.blocks), allowedLatin),
  });
  cost += drafted.costUsd;
  let blocks: Block[] = drafted.value.blocks;

  let report = runQa(lang, paragraphsOf(blocks), { allowedLatin, bannedPhrases: c.bible.style.bannedPhrases });
  let editorRan = false;
  let cycles = 0;
  for (let cycle = 1; cycle <= MAX_QA_CYCLES; cycle += 1) {
    let modelFlags: Array<{ index: number; findings: Finding[] }> = [];
    if (lang === 'KA') {
      // Mandatory Georgian literary-editor pass (plan §9A.4): runs before the chapter can be marked ready.
      const review = await runJsonStage({
        ...common, language: lang, stage: 'ka-editor-review', itemKey: `${number}:${cycle}`, prompt: buildEditorReviewPrompt(c.bible, blocks),
        schema: findingsDocSchema, maxOutputTokens: REVIEW_TOKENS, temperature: 0.2,
      });
      cost += review.costUsd;
      editorRan = true;
      modelFlags = modelFindingsToBlocks(review.value.findings.filter((f) => f.severity === 'error'), blocks);
    }
    const flagged = mergeFlagged(deterministicFindings(report, blocks), modelFlags);
    if (flagged.length === 0) break;
    cycles = cycle;
    const rewrite = await runJsonStage({
      ...common, language: lang, stage: 'rewrite', itemKey: `${number}:${cycle}`, prompt: buildRewritePrompt(c.bible, blocks, flagged),
      schema: z.object({ blocks: z.array(z.object({ index: z.number().int().min(0), block: blockSchema })).max(60) }),
      maxOutputTokens: REWRITE_TOKENS, temperature: 0.4,
    });
    cost += rewrite.costUsd;
    const allowedIdx = new Set(flagged.map((f) => f.index));
    const next = [...blocks];
    for (const r of rewrite.value.blocks) {
      // Only flagged blocks may change, and a block keeps its type: the model cannot restructure the chapter.
      if (allowedIdx.has(r.index) && next[r.index] && next[r.index].type === r.block.type) next[r.index] = r.block;
    }
    try { assertOutputLanguage(lang, blocksToText(next), allowedLatin); blocks = next; } catch { /* a rewrite that leaked the language is discarded */ }
    report = runQa(lang, paragraphsOf(blocks), { allowedLatin, bannedPhrases: c.bible.style.bannedPhrases });
  }
  if (lang === 'KA' && !editorRan) throw new PipelineStateError('The Georgian literary-editor pass did not run.');

  const text = blocksToText(blocks);
  const memoryRun = await runJsonStage({
    ...common, language: lang, stage: 'memory', itemKey, prompt: buildMemoryPrompt(c.bible, c.memory, text, number),
    schema: z.object({ memory: z.string().max(MEMORY_MAX_CHARS * 2) }), maxOutputTokens: MEMORY_TOKENS, temperature: 0.2,
  });
  cost += memoryRun.costUsd;

  const status = report.ok ? 'READY_FOR_REVIEW' : 'QA_FAILED';
  const data = {
    title: ch.title, blocks: blocks as unknown as object, status: status as 'READY_FOR_REVIEW' | 'QA_FAILED',
    qaReport: { ...report, cycles, costUsd: Math.round(cost * 10_000) / 10_000 } as unknown as object,
    bibleVersion: c.bibleVersion, promptVersion: PROMPT_VERSION, wordCount: countWords(text), memoryAfter: memoryRun.value.memory.slice(0, MEMORY_MAX_CHARS),
  };
  const row = await prisma.studioChapter.upsert({ where: { projectId_number: { projectId, number } }, create: { projectId, number, ...data }, update: data });
  await writeAudit(adminId, 'chapter.draft', projectId, { number, status, costUsd: cost, cycles });
  return { chapterId: row.id, number, status, report, costUsd: cost, cycles };
}

export async function approveChapter(projectId: string, number: number, adminId: string) {
  const row = await getChapter(projectId, number);
  if (!row) throw new PipelineStateError('No such chapter.');
  if (row.status !== 'READY_FOR_REVIEW') throw new PipelineStateError('Only a chapter that passed QA (READY_FOR_REVIEW) can be approved.');
  const updated = await prisma.studioChapter.update({ where: { id: row.id }, data: { status: 'APPROVED' } });
  await writeAudit(adminId, 'chapter.approve', projectId, { number });
  return updated;
}

export type { Bible };
