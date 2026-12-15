/**
 * The Book Engine pipeline end to end against the real test DB with a scripted fake model: outline gate, chapter drafting, KA editor
 * pass, repair of flagged blocks only, QA_FAILED, cost-guard integration (reserve before every call, billed retries, caps), memory.
 */
import { prisma } from '../../../../lib/prisma';
import { createUser } from '../../../../test/factories';
import { CostCapError } from '../../cost/costGuard';
import { createStudioProject } from '../../projects';
import { saveBible, getOrCreateBible } from '../../bible/bibleService';
import { EN_PARAS, FakeModel, KA_PARAS, chapterJson, outlineJson, sampleBible } from '../../__tests__/fixtures';
import { approveChapter, draftChapter, estimateChapterCost } from '../chapters';
import { approveOutline, estimateOutlineCost, generateOutline, PipelineStateError } from '../outline';
import { ModelCallError } from '../modelClient';
import { InvalidOutputError } from '../stageRunner';
import { blockSchema } from '../../../../schemas/bookStudioManuscript';

let adminId: string;
const projects: string[] = [];

async function newProject(language: 'EN' | 'KA', opts: { fill?: boolean } = {}): Promise<string> {
  const p = await createStudioProject(adminId, { title: `P-${language}`, genre: 'productivity', language, trimPreset: '6x9', paperType: 'white', bleed: false, modules: ['book-engine'] });
  projects.push(p.id);
  if (opts.fill !== false) {
    const cur = await getOrCreateBible(p.id);
    await saveBible(p.id, sampleBible(p.id, language), { adminId, expectedVersion: cur.version });
  }
  return p.id;
}
const generate = (id: string, m: FakeModel) => generateOutline(id, adminId, { chapters: 3, wordsPerChapter: 300 }, { model: m });
async function approvedOutline(language: 'EN' | 'KA') {
  const id = await newProject(language);
  await generate(id, new FakeModel([outlineJson(language)]));
  await approveOutline(id, adminId);
  return id;
}

beforeAll(async () => { adminId = (await createUser({ adminRole: 'SUPER_ADMIN' })).id; });
afterAll(async () => {
  await prisma.studioAuditLog.deleteMany({ where: { actorId: adminId } });
  await prisma.studioProject.deleteMany({ where: { id: { in: projects } } });
  await prisma.user.deleteMany({ where: { id: adminId } });
  await prisma.$disconnect();
});

describe('outline stage', () => {
  test('refuses to run on an empty Bible, and shows the price first', async () => {
    const id = await newProject('EN', { fill: false });
    const m = new FakeModel([]);
    await expect(generate(id, m)).rejects.toBeInstanceOf(PipelineStateError);
    expect(m.prompts.length).toBe(0);
    const filled = await newProject('EN');
    const est = await estimateOutlineCost(filled, { chapters: 10, wordsPerChapter: 1500 });
    expect(est.estimateUsd).toBeGreaterThan(0);
    expect(est.worstCaseUsd).toBeCloseTo(est.estimateUsd * 2, 3);
  });

  test('generates a DRAFT outline, bills it to the ledger, logs the run; approval locks regeneration', async () => {
    const id = await newProject('EN');
    const { outline, costUsd } = await generate(id, new FakeModel([outlineJson('EN')]));
    expect(outline.status).toBe('DRAFT');
    expect(costUsd).toBeCloseTo((1000 * 2.5 + 500 * 10) / 1e6, 6);
    const events = await prisma.studioCostEvent.findMany({ where: { projectId: id } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ module: 'book-engine', stage: 'outline', status: 'SETTLED' });
    const runs = await prisma.studioStageRun.findMany({ where: { projectId: id } });
    expect(runs[0]).toMatchObject({ stage: 'outline', language: 'en', status: 'OK', promptVersion: 'a1-1' });
    expect(runs[0].promptHash).toMatch(/^[0-9a-f]{64}$/);
    await generateOutline(id, adminId, { chapters: 4, wordsPerChapter: 300 }, { model: new FakeModel([outlineJson('EN', 4)]) }); // a draft may be regenerated with other settings
    await approveOutline(id, adminId);
    await expect(generate(id, new FakeModel([outlineJson('EN')]))).rejects.toBeInstanceOf(PipelineStateError);
  });

  test('a KA outline that is not Georgian is rejected, billed, and never saved', async () => {
    const id = await newProject('KA');
    const m = new FakeModel([outlineJson('EN'), outlineJson('EN')]);
    await expect(generate(id, m)).rejects.toBeInstanceOf(InvalidOutputError);
    expect(m.prompts).toHaveLength(2); // one retry, each a separate paid attempt
    expect(await prisma.studioOutline.count({ where: { projectId: id } })).toBe(0);
    const runs = await prisma.studioStageRun.findMany({ where: { projectId: id }, orderBy: { attempt: 'asc' } });
    expect(runs.map((r) => [r.attempt, r.status])).toEqual([[1, 'INVALID_OUTPUT'], [2, 'INVALID_OUTPUT']]);
    const spent = await prisma.studioCostEvent.aggregate({ where: { projectId: id, status: 'SETTLED' }, _sum: { actualUsd: true } });
    expect(spent._sum.actualUsd).toBeGreaterThan(0); // bad answers are paid for and counted
  });
});

describe('outline stage: the admin sets the size, the model cannot change it', () => {
  test('a different chapter count than requested is an unusable answer; targetWords are clamped to +-30% of the request', async () => {
    const id = await newProject('EN');
    const m = new FakeModel([outlineJson('EN', 5), outlineJson('EN', 5)]);
    await expect(generate(id, m)).rejects.toBeInstanceOf(InvalidOutputError); // asked for 3
    const wild = JSON.parse(outlineJson('EN', 3)); wild.chapters[0].targetWords = 6000; wild.chapters[1].targetWords = 200;
    const { outline } = await generate(id, new FakeModel([JSON.stringify(wild)]));
    const words = (outline.json as { chapters: Array<{ targetWords: number }> }).chapters.map((c) => c.targetWords);
    expect(words).toEqual([390, 210, 200 < 210 ? 210 : 200]);
  });

  test('Georgian chapters above 3000 words are refused up front (they would not fit one model answer)', async () => {
    const id = await newProject('KA');
    const m = new FakeModel([]);
    await expect(generateOutline(id, adminId, { chapters: 3, wordsPerChapter: 5000 }, { model: m })).rejects.toBeInstanceOf(PipelineStateError);
    await expect(estimateOutlineCost(id, { chapters: 3, wordsPerChapter: 5000 })).rejects.toBeInstanceOf(PipelineStateError);
    expect(m.prompts).toHaveLength(0);
  });

  test('an approval that lands while a new outline is being generated is never overwritten', async () => {
    const id = await newProject('EN');
    await generate(id, new FakeModel([outlineJson('EN')]));
    const m = new FakeModel([outlineJson('EN')]);
    m.hooks[1] = async () => { await approveOutline(id, adminId); };
    await expect(generate(id, m)).rejects.toThrow(/approved while/);
    expect((await prisma.studioOutline.findUniqueOrThrow({ where: { projectId: id } })).status).toBe('APPROVED');
  });
});

describe('chapter stage', () => {
  test('needs an approved outline and the previous chapter', async () => {
    const draft = await newProject('EN');
    await generate(draft, new FakeModel([outlineJson('EN')]));
    await expect(draftChapter(draft, 1, adminId, { model: new FakeModel([]) })).rejects.toThrow(/Approve the outline/);
    const id = await approvedOutline('EN');
    await expect(draftChapter(id, 2, adminId, { model: new FakeModel([]) })).rejects.toThrow(/Draft chapter 1 first/);
    await expect(draftChapter(id, 9, adminId, { model: new FakeModel([]) })).rejects.toThrow(/outline has 3 chapters/);
  });

  test('EN: drafts, passes QA, saves READY_FOR_REVIEW with memory; chapter 2 reads that memory and chapter 1\'s tail', async () => {
    const id = await approvedOutline('EN');
    const m1 = new FakeModel([chapterJson('EN'), JSON.stringify({ memory: 'MEM-ONE: Mari plans in one-hour blocks' })]);
    const r1 = await draftChapter(id, 1, adminId, { model: m1 });
    expect(r1.status).toBe('READY_FOR_REVIEW');
    expect(r1.report.ok).toBe(true);
    expect(m1.prompts).toHaveLength(2); // draft + memory, no editor call for EN when QA is clean
    const row = await prisma.studioChapter.findUniqueOrThrow({ where: { projectId_number: { projectId: id, number: 1 } } });
    expect(row.memoryAfter).toContain('MEM-ONE');
    expect(row.wordCount).toBeGreaterThan(100);
    expect(() => (row.blocks as unknown[]).forEach((b) => blockSchema.parse(b))).not.toThrow();

    const m2 = new FakeModel([chapterJson('EN'), JSON.stringify({ memory: 'MEM-TWO' })]);
    await draftChapter(id, 2, adminId, { model: m2 });
    expect(m2.prompts[0]).toContain('MEM-ONE');
    expect(m2.prompts[0]).toContain('Remember that small steps also lead to big goals'); // last words of chapter 1
    const stages = (await prisma.studioCostEvent.findMany({ where: { projectId: id } })).map((e) => `${e.stage}:${e.itemKey}`).sort();
    expect(stages).toEqual(expect.arrayContaining(['chapter-draft:1', 'memory:1', 'chapter-draft:2', 'memory:2']));
  });

  test('reserves BEFORE calling the model: a tiny project cap stops the call, nothing is saved', async () => {
    const id = await approvedOutline('EN');
    await prisma.studioProject.update({ where: { id }, data: { spendCapUsd: 0.0001 } }); // lowered after the outline step
    const m = new FakeModel([chapterJson('EN')]);
    await expect(draftChapter(id, 1, adminId, { model: m })).rejects.toBeInstanceOf(CostCapError);
    expect(m.prompts).toHaveLength(0);
    expect(await prisma.studioChapter.count({ where: { projectId: id } })).toBe(0);
  });

  test('an unusable answer twice: both attempts are billed and logged, no chapter is saved', async () => {
    const id = await approvedOutline('EN');
    const before = (await prisma.studioCostEvent.aggregate({ where: { projectId: id, status: 'SETTLED' }, _sum: { actualUsd: true } }))._sum.actualUsd ?? 0;
    const m = new FakeModel(['not json at all', '{"blocks":[]}']);
    await expect(draftChapter(id, 1, adminId, { model: m })).rejects.toBeInstanceOf(InvalidOutputError);
    expect(await prisma.studioChapter.count({ where: { projectId: id } })).toBe(0);
    const runs = await prisma.studioStageRun.findMany({ where: { projectId: id, stage: 'chapter-draft' }, orderBy: { attempt: 'asc' } });
    expect(runs.map((r) => r.status)).toEqual(['INVALID_OUTPUT', 'INVALID_OUTPUT']);
    const after = (await prisma.studioCostEvent.aggregate({ where: { projectId: id, status: 'SETTLED' }, _sum: { actualUsd: true } }))._sum.actualUsd ?? 0;
    expect(after - before).toBeCloseTo(2 * 0.0075, 5);
  });

  test('a provider refusal that provably sent nothing is released; an ambiguous failure (timeout) is BILLED at the estimate', async () => {
    const id = await approvedOutline('EN');
    await expect(draftChapter(id, 1, adminId, { model: new FakeModel([new ModelCallError('Azure OpenAI is not configured', { promptTokens: 0, completionTokens: 0 }, true)]) })).rejects.toThrow('not configured');
    const released = await prisma.studioCostEvent.findFirstOrThrow({ where: { projectId: id, stage: 'chapter-draft' } });
    expect(released.status).toBe('RELEASED');

    // a client timeout after Azure accepted the request: nothing is reported, but the call may have been generated and billed
    await expect(draftChapter(id, 1, adminId, { model: new FakeModel([new ModelCallError('Request timed out.', { promptTokens: 0, completionTokens: 0 })]) })).rejects.toThrow('timed out');
    const events = await prisma.studioCostEvent.findMany({ where: { projectId: id, stage: 'chapter-draft' }, orderBy: { attempt: 'asc' } });
    expect(events.map((e) => e.status)).toEqual(['RELEASED', 'SETTLED']);
    expect(events[1].actualUsd).toBeGreaterThan(0);
    const run = await prisma.studioStageRun.findFirstOrThrow({ where: { projectId: id, stage: 'chapter-draft', attempt: 2 } });
    expect(run.status).toBe('FAILED');
    expect(run.costUsd).toBeGreaterThan(0);
  });

  test('a reservation orphaned by a crash neither blocks later attempts nor stays off the books', async () => {
    const id = await approvedOutline('EN');
    // simulate: process died mid-call -> RESERVED cost row for attempt 1, no stage-run row, created an hour ago
    await prisma.studioCostEvent.create({ data: { projectId: id, module: 'book-engine', stage: 'chapter-draft', itemKey: '1', attempt: 1, estimatedUsd: 0.5, status: 'RESERVED', createdAt: new Date(Date.now() - 60 * 60 * 1000) } });
    const r = await draftChapter(id, 1, adminId, { model: new FakeModel([chapterJson('EN'), JSON.stringify({ memory: 'm' })]) });
    expect(r.status).toBe('READY_FOR_REVIEW');
    const orphan = await prisma.studioCostEvent.findFirstOrThrow({ where: { projectId: id, stage: 'chapter-draft', attempt: 1 } });
    expect(orphan).toMatchObject({ status: 'SETTLED', actualUsd: 0.5 }); // assumed billed at its estimate
    expect((await prisma.studioCostEvent.findFirstOrThrow({ where: { projectId: id, stage: 'chapter-draft', attempt: 2 } })).status).toBe('SETTLED');
  });

  test('an approval that lands while a redraft is running is never overwritten', async () => {
    const id = await approvedOutline('EN');
    await draftChapter(id, 1, adminId, { model: new FakeModel([chapterJson('EN'), JSON.stringify({ memory: 'm' })]) });
    const before = await prisma.studioChapter.findUniqueOrThrow({ where: { projectId_number: { projectId: id, number: 1 } } });
    const m = new FakeModel([chapterJson('EN'), JSON.stringify({ memory: 'm2' })]);
    m.hooks[1] = async () => { await approveChapter(id, 1, adminId); }; // another admin approves while the model is working
    await expect(draftChapter(id, 1, adminId, { model: m })).rejects.toThrow(/approved while/);
    const after = await prisma.studioChapter.findUniqueOrThrow({ where: { projectId_number: { projectId: id, number: 1 } } });
    expect(after.status).toBe('APPROVED');
    expect(after.updatedAt.getTime()).toBeGreaterThanOrEqual(before.updatedAt.getTime());
  });

  test('a chapter far shorter than planned, or empty, is a QA error', async () => {
    const id = await approvedOutline('EN');
    const tiny = JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Plan' }, { type: 'para', text: 'Too short to be a chapter.' }, { type: 'scene_break' }] });
    const m = new FakeModel([tiny, JSON.stringify({ memory: 'm' })]); // a length problem has no block to repair: no rewrite is attempted
    const r = await draftChapter(id, 1, adminId, { model: m });
    expect(r.status).toBe('QA_FAILED');
    expect(r.report.issues.map((i) => i.code)).toContain('TOO_SHORT');
  });

  test('EN: cliche-heavy text is repaired by rewriting ONLY the flagged block (and type changes are ignored)', async () => {
    const id = await approvedOutline('EN');
    const dirty = [...EN_PARAS];
    dirty[1] = "In today's fast-paced world we must delve into the tapestry of habits. It is important to note that this is a game-changer.";
    const clean = 'Mari wrote down every task on Monday morning, then gave each one a single hour of her day.';
    const rewrite = JSON.stringify({ blocks: [
      { index: 2, block: { type: 'para', text: clean } },
      { index: 2, block: { type: 'callout', kind: 'x', text: 'wrong type must be ignored' } }, // flagged index, wrong type, applied LAST: only the type guard stops it
      { index: 3, block: { type: 'para', text: 'unflagged block must not change' } },
    ] });
    const m = new FakeModel([chapterJson('EN', dirty), rewrite, JSON.stringify({ memory: 'm' })]);
    const r = await draftChapter(id, 1, adminId, { model: m });
    expect(r.cycles).toBe(1);
    expect(m.prompts[1]).toContain('Blocks to fix');
    const blocks = (await prisma.studioChapter.findUniqueOrThrow({ where: { projectId_number: { projectId: id, number: 1 } } })).blocks as Array<{ type: string; text?: string }>;
    expect(blocks[2].text).toBe(clean);
    expect(blocks.map((b) => b.text)).not.toContain('wrong type must be ignored');
    expect(blocks.map((b) => b.text)).not.toContain('unflagged block must not change');
    expect(r.report.ok).toBe(true);
    expect(r.status).toBe('READY_FOR_REVIEW');
  });

  test('QA that cannot be fixed within 2 cycles is saved as QA_FAILED with the report, never silently shipped', async () => {
    const id = await approvedOutline('EN');
    const dirty = [...EN_PARAS];
    dirty[1] = "In today's fast-paced world we must delve into the tapestry of habits. It is important to note that this is a game-changer.";
    const same = JSON.stringify({ blocks: [{ index: 2, block: { type: 'para', text: dirty[1] } }] });
    const m = new FakeModel([chapterJson('EN', dirty), same, same, JSON.stringify({ memory: 'm' })]);
    const r = await draftChapter(id, 1, adminId, { model: m });
    expect(r.status).toBe('QA_FAILED');
    expect(r.cycles).toBe(2);
    expect(m.prompts.filter((p) => p.includes('Blocks to fix'))).toHaveLength(2);
    const row = await prisma.studioChapter.findUniqueOrThrow({ where: { projectId_number: { projectId: id, number: 1 } } });
    expect((row.qaReport as { issues: Array<{ code: string }> }).issues.map((i) => i.code)).toContain('CLICHE_DENSITY');
    await expect(approveChapter(id, 1, adminId)).rejects.toThrow(/passed QA/);
  });

  test('KA: the Georgian editor pass always runs; a model finding sends only that block to rewrite; English output is refused', async () => {
    const id = await approvedOutline('KA');
    const flagged = KA_PARAS[1].split('.')[0];
    const findings = JSON.stringify({ findings: [
      { index: 2, span: flagged, category: 'calque', severity: 'error', suggestion: 'გაამარტივე' },
      { index: 1, span: 'დილით ადრე', category: 'filler', severity: 'warning', suggestion: '' }, // warning in block 1: must NOT trigger a rewrite
    ] });
    const fixed = 'ბევრი ადამიანი საქმეს იწყებს, მაგრამ ვერ ასრულებს, რადგან საკუთარ ძალებს წინასწარ ვერ აფასებს.';
    const rewrite = JSON.stringify({ blocks: [
      { index: 2, block: { type: 'para', text: fixed } },
      { index: 1, block: { type: 'para', text: 'არ უნდა შეიცვალოს, რადგან არ იყო მონიშნული' } }, // not flagged: ignored
    ] });
    const cleanReview = JSON.stringify({ findings: [] });
    const m = new FakeModel([chapterJson('KA'), findings, rewrite, cleanReview, JSON.stringify({ memory: 'მეხსიერება' })]);
    const r = await draftChapter(id, 1, adminId, { model: m });
    expect(m.prompts.some((p) => p.includes('ლიტერატურული რედაქტორი'))).toBe(true);
    expect(r.status).toBe('READY_FOR_REVIEW');
    expect(r.editorFindings).toEqual([]);
    const row = await prisma.studioChapter.findUniqueOrThrow({ where: { projectId_number: { projectId: id, number: 1 } } });
    const texts = (row.blocks as Array<{ text?: string }>).map((b) => b.text);
    expect(texts[2]).toBe(fixed);
    expect(texts[1]).toBe(KA_PARAS[0]); // untouched
    expect(texts).not.toContain('არ უნდა შეიცვალოს, რადგან არ იყო მონიშნული');
    const stages = (await prisma.studioStageRun.findMany({ where: { projectId: id } })).map((s) => s.stage);
    expect(stages).toEqual(expect.arrayContaining(['ka-editor-review', 'rewrite', 'memory']));
    expect((await prisma.studioStageRun.findMany({ where: { projectId: id, stage: 'ka-editor-review' } })).every((s) => s.language === 'ka')).toBe(true);

    const id2 = await approvedOutline('KA');
    await expect(draftChapter(id2, 1, adminId, { model: new FakeModel([chapterJson('EN'), chapterJson('EN')]) })).rejects.toBeInstanceOf(InvalidOutputError);
    expect(await prisma.studioChapter.count({ where: { projectId: id2 } })).toBe(0);
  });

  test('KA: findings the editor still reports on the final text are stored for the admin and block READY (even when no block matches)', async () => {
    const id = await approvedOutline('KA');
    const unmatched = { span: 'ეს ციტატა ტექსტში არ არსებობს', category: 'case', severity: 'error', suggestion: 'ბრუნვა შეასწორე' };
    const m = new FakeModel([chapterJson('KA'), JSON.stringify({ findings: [unmatched] }), JSON.stringify({ memory: 'მ' })]);
    const r = await draftChapter(id, 1, adminId, { model: m });
    expect(r.status).toBe('QA_FAILED');
    expect(r.editorFindings).toHaveLength(1);
    const row = await prisma.studioChapter.findUniqueOrThrow({ where: { projectId_number: { projectId: id, number: 1 } } });
    expect((row.qaReport as { editorFindings: Array<{ span: string }> }).editorFindings[0].span).toBe(unmatched.span);
    expect((row.qaReport as { ok: boolean }).ok).toBe(false);
  });

  test('KA: the editor finding block number wins over a repeated word elsewhere', async () => {
    const id = await approvedOutline('KA');
    const dup = [...KA_PARAS]; dup[0] = `${KA_PARAS[0]} გაუგებრად`; dup[2] = `${KA_PARAS[2]} გაუგებრად`; // same word (not in the calque lexicon) in blocks 1 and 3
    const finding = JSON.stringify({ findings: [{ index: 3, span: 'გაუგებრად', category: 'register', severity: 'error', suggestion: '' }] });
    const rewrite = JSON.stringify({ blocks: [{ index: 3, block: { type: 'para', text: 'ამიტომ ეს აბზაცი გასწორდა.' } }, { index: 1, block: { type: 'para', text: 'ეს არ უნდა შეიცვალოს' } }] });
    const m = new FakeModel([chapterJson('KA', dup), finding, rewrite, JSON.stringify({ findings: [] }), JSON.stringify({ memory: 'მ' })]);
    await draftChapter(id, 1, adminId, { model: m });
    const blocks = (await prisma.studioChapter.findUniqueOrThrow({ where: { projectId_number: { projectId: id, number: 1 } } })).blocks as Array<{ text?: string }>;
    expect(blocks[3].text).toBe('ამიტომ ეს აბზაცი გასწორდა.');
    expect(blocks[1].text).toBe(dup[0]);
  });

  test('approval flow: READY chapters can be approved, approved chapters cannot be redrafted; estimate is shown first', async () => {
    const id = await approvedOutline('KA');
    const est = await estimateChapterCost(id, 1);
    expect(est.language).toBe('KA');
    expect(est.parts.review).toBeGreaterThan(0); // the mandatory editor pass is priced in
    expect(est.worstCaseUsd).toBeGreaterThan(est.expectedUsd);
    const enId = await approvedOutline('EN');
    expect((await estimateChapterCost(enId, 1)).parts.review).toBe(0);
    expect(est.expectedUsd).toBeGreaterThan((await estimateChapterCost(enId, 1)).expectedUsd); // Georgian costs more tokens

    await draftChapter(enId, 1, adminId, { model: new FakeModel([chapterJson('EN'), JSON.stringify({ memory: 'm' })]) });
    expect((await approveChapter(enId, 1, adminId)).status).toBe('APPROVED');
    await expect(draftChapter(enId, 1, adminId, { model: new FakeModel([]) })).rejects.toThrow(/approved/);
  });
});
