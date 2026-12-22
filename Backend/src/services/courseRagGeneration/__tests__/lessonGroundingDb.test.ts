/**
 * Integration, on the real test database: a built lesson follows its documents through the real versioning, trash and re-index code
 * (knowledgeBase), and both video paths receive the notes made of the cited passages. The model, renders and uploads are mocked.
 */
const mockStoryboard = jest.fn();
const mockDraftPlan = jest.fn();
const mockRender = jest.fn();
jest.mock('../../learning/lessonStoryboard', () => ({ planStoryboard: (...a: unknown[]) => mockStoryboard(...a) }));
jest.mock('../../learning/lessonVideoRender', () => ({ renderSlidesToMp4: async () => { throw new Error('stop before the render'); } }));
jest.mock('../../integrations/bunnyStreamService', () => ({ ...jest.requireActual('../../integrations/bunnyStreamService'), isBunnyConfigured: () => true }));
jest.mock('../../integrations/imageStorage', () => ({ ...jest.requireActual('../../integrations/imageStorage'), uploadImage: async ({ filename }: { filename: string }) => `https://files.test/${filename}` }));
jest.mock('../../videoTutorials/lessonDraft', () => ({ DEFAULT_PRACTICE_MINUTES: 12, draftFullLessonPlan: (...a: unknown[]) => mockDraftPlan(...a) }));
jest.mock('../../videoTutorials/render', () => ({ MAX_LESSON_CAPTIONS: 320, renderTutorialVideo: (...a: unknown[]) => mockRender(...a) }));
jest.mock('../../courseMentorAgent/embeddings', () => ({ isEmbeddingConfigured: () => false, embedTexts: jest.fn() }));

import fs from 'fs';
import { prisma } from '../../../lib/prisma';
import { createCourse } from '../../../test/factories';
import { clearKnowledgeIndex, getKnowledgeIndex, rebuildChunks, writeVersionedDocument } from '../../knowledgeBase';
import { purgeDocument, trashDocument } from '../../knowledgeBase/lifecycle';
import { updateDocument } from '../../knowledgeBase/documents';
import { generateAndUploadSingleLessonVideo } from '../../learning/courseVideoGeneratorService';
import { getLessonVideoJob, getLessonVoiceJob, lessonInteractiveVideos, lessonVoiceVideo, startLessonVideoLesson, startLessonVoice, storedVideos } from '../../videoTutorials/lessonInteractive';
import { lessonVideoOverlays } from '../../videoTutorials/lessonOverlays';
import { PLAN_SOURCES_GONE_MESSAGE, SOURCES_GONE_MESSAGE, groundLesson } from '../lessonGrounding';
import { lessonSourceStatus } from '../sourceStatus';

const PREFIX = 'lesson-grounding-test--';
const A = `${PREFIX}a.md`;
const B = `${PREFIX}b.md`;
const courses: string[] = [];
const clean = () => prisma.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename: { startsWith: PREFIX } } });
beforeEach(async () => {
  await clean();
  clearKnowledgeIndex();
  jest.clearAllMocks();
  mockStoryboard.mockImplementation(async (input: { fallback: unknown }) => input.fallback);
  mockDraftPlan.mockResolvedValue({ slides: [], checkpoints: [] });
  mockRender.mockImplementation(async ({ outMp4, outCover }: { outMp4: string; outCover: string }) => {
    fs.writeFileSync(outMp4, 'mp4');
    fs.writeFileSync(outCover, 'png');
    return { seconds: 600, timings: [], cues: [] };
  });
});
afterAll(async () => {
  await clean();
  await prisma.course.deleteMany({ where: { id: { in: courses } } });
  await prisma.$disconnect();
});

const paragraph = (name: string, i: number) => `${name} paragraph ${i} starts with these words. ${'Lorem ipsum dolor sit amet. '.repeat(35)}`.trim();
const text = (name: string, count: number, change = '') => Array.from({ length: count }, (_, i) => paragraph(name, i)).join('\n\n') + change;
const write = (sourceFilename: string, content: string, status: 'PUBLISHED' | 'DRAFT' = 'PUBLISHED') =>
  writeVersionedDocument({ sourceFilename, canonicalKey: `file:${sourceFilename}`, chunks: [content], status, visibility: 'PUBLIC', resourceType: 'MANUAL_UPLOAD', createdBy: 'ADMIN', title: sourceFilename });

async function citing(name: string, i: number, id: string) {
  const entry = (await getKnowledgeIndex()).entries.find((e) => e.sourceFilename === name && e.content.startsWith(`${name === A ? 'Alpha' : 'Beta'} paragraph ${i} `))!;
  return { id, sourceKey: name, documentId: entry.documentId, chunkId: entry.chunkId, title: name, kind: 'document', anchor: entry.content.slice(0, 220) };
}
async function lessonOf(sources: { id: string }[], keyTerms: object[] = []) {
  const course = await createCourse({});
  courses.push(course.id);
  const section = await prisma.courseSection.create({ data: { courseId: course.id, title: 'Section', order: 0 } });
  const ragDraft = { version: 1, previewId: 'p', generatedAt: '', language: 'en', mode: 'ai', outline: ['Outline point of the lesson'], objectives: [], keyTerms, quickChecks: [], sources };
  return prisma.lesson.create({ data: { sectionId: section.id, title: 'Unrelated title', conspectusEn: 'OLD TRANSCRIPT', order: 0, generatedContent: { ragDraft } as object } });
}
const numbers = (content: string) => [...content.matchAll(/(Alpha|Beta) paragraph (\d+)/g)].map((m) => `${m[1]} ${m[2]}`);
const finished = async (read: () => { status: string; error?: string } | null) => {
  for (let i = 0; i < 200 && read()?.status === 'running'; i++) await new Promise((r) => setTimeout(r, 25));
  return read()!;
};

test('a real re-index changes every passage id; the cited passage is still found where it is, not at the start', async () => {
  await write(A, text('Alpha', 25));
  const lesson = await lessonOf([await citing(A, 18, 'S1')]);
  const before = (await getKnowledgeIndex()).entries.filter((e) => e.sourceFilename === A).map((e) => e.chunkId);
  await rebuildChunks(A);
  const after = (await getKnowledgeIndex()).entries.filter((e) => e.sourceFilename === A).map((e) => e.chunkId);
  expect(after.some((id) => before.includes(id))).toBe(false);
  const { passages } = (await groundLesson(lesson))!;
  expect(passages[0].cited).toBe(true);
  expect(numbers(passages[0].content)).toEqual(['Alpha 18']);
});

test('pending version, then verified: the status changes from pending replacement to replaced, and never says removed', async () => {
  await write(A, text('Alpha', 6));
  const lesson = await lessonOf([await citing(A, 4, 'S1')]);
  expect((await lessonSourceStatus(lesson.id)).map((s) => s.state)).toEqual(['live']);

  expect((await write(A, text('Alpha', 6, '\n\nNew ending.'), 'DRAFT')).waiting).toHaveLength(1);
  const [pending] = await lessonSourceStatus(lesson.id);
  expect(pending).toMatchObject({ state: 'pending_replacement', sourceKey: A });
  expect(pending.servedBy).not.toBe(A);
  const waiting = (await groundLesson(lesson))!;
  expect(numbers(waiting.passages[0].content)).toEqual(['Alpha 4']);
  expect(waiting.outline).toHaveLength(1);

  await updateDocument(A, { status: 'PUBLISHED' });
  expect((await lessonSourceStatus(lesson.id))[0]).toMatchObject({ state: 'replaced', servedBy: A });
  const replaced = (await groundLesson(lesson))!;
  expect(replaced.passages.every((p) => p.sourceKey === A)).toBe(true);
  expect(replaced.outline).toEqual([]);
});

test('trash and permanent deletion: the document is out at once, with the terms drafted from it', async () => {
  await write(A, text('Alpha', 3));
  await write(B, text('Beta', 3));
  const lesson = await lessonOf([await citing(A, 1, 'S1'), await citing(B, 1, 'S2')], [{ term: 'T', definition: 'from beta', sources: ['S2'] }]);
  await trashDocument(B, 'test');
  for (const step of [async () => undefined, () => purgeDocument(B)]) {
    await step();
    expect((await lessonSourceStatus(lesson.id)).map((s) => s.state)).toEqual(['live', 'removed']);
    expect(JSON.stringify(await groundLesson(lesson))).not.toMatch(/beta/i);
  }
  await trashDocument(A, 'test');
  await expect(groundLesson(lesson)).rejects.toThrow(SOURCES_GONE_MESSAGE);
});

test('both video planners get the cited passage of a long document, not its beginning and not the old transcript', async () => {
  await write(A, text('Alpha', 25));
  const lesson = await lessonOf([await citing(A, 18, 'S1')]);
  await expect(generateAndUploadSingleLessonVideo(lesson.id, 'en')).rejects.toThrow('stop before the render');
  const storyboard = mockStoryboard.mock.calls[0][0];
  expect(storyboard.sourcesOnly).toBe(true);

  startLessonVideoLesson(lesson.id, 'en');
  expect(await finished(() => getLessonVideoJob(lesson.id))).toMatchObject({ status: 'done' });
  for (const notes of [storyboard.notes, mockDraftPlan.mock.calls[0][0].notes] as string[]) {
    expect(numbers(notes)[0]).toBe('Alpha 18');
    expect(notes.length).toBeLessThanOrEqual(6000);
    expect(notes).not.toContain('OLD TRANSCRIPT');
  }
});

test('a removed document stops the video before any planning, and its stored plan is not voiced again; learners never see the plan', async () => {
  await write(A, text('Alpha', 3));
  const lesson = await lessonOf([await citing(A, 1, 'S1')]);
  startLessonVideoLesson(lesson.id, 'en');
  await finished(() => getLessonVideoJob(lesson.id));
  const stored = await prisma.lesson.findUniqueOrThrow({ where: { id: lesson.id } });
  expect((stored.generatedContent as { interactive: { en: { planSources: unknown[] } } }).interactive.en.planSources).toHaveLength(1);
  const base = lessonInteractiveVideos(stored).en!;
  expect(base).not.toHaveProperty('planSources');
  expect(base).not.toHaveProperty('plan');
  expect(base.voice).toBeTruthy();
  expect(Object.keys(lessonVoiceVideo(stored, 'en', base.voice!)!).sort()).toEqual(['checkpoints', 'coverUrl', 'mp4Url', 'renderedAt', 'seconds']);

  await trashDocument(A, 'test');
  mockStoryboard.mockClear();
  mockDraftPlan.mockClear();
  mockRender.mockClear();
  await expect(generateAndUploadSingleLessonVideo(lesson.id, 'en')).rejects.toThrow(SOURCES_GONE_MESSAGE);
  startLessonVideoLesson(lesson.id, 'en');
  expect(await finished(() => getLessonVideoJob(lesson.id))).toMatchObject({ status: 'failed', error: SOURCES_GONE_MESSAGE });
  startLessonVoice(lesson.id, 'en', 'Kore');
  expect(await finished(() => getLessonVoiceJob(lesson.id, 'en', 'Kore'))).toMatchObject({ status: 'failed', error: PLAN_SOURCES_GONE_MESSAGE });
  expect(mockStoryboard).not.toHaveBeenCalled();
  expect(mockDraftPlan).not.toHaveBeenCalled();
  expect(mockRender).not.toHaveBeenCalled();
});

test('captions and cards are stored per voice; a withdrawn document takes its cards back from learners, the captions stay', async () => {
  await write(A, text('Alpha', 3));
  const lesson = await lessonOf([await citing(A, 1, 'S1')], [{ term: 'Lorem', definition: 'A filler word.', sources: ['S1'] }]);
  const slides = [{ kind: 'bullets', title: 'One', bullets: [], narration: 'We begin here. Then comes lorem.' }];
  mockDraftPlan.mockResolvedValue({ slides, checkpoints: [] });
  const render = (cues: { start: number; end: number; text: string }[]) => mockRender.mockImplementationOnce(async ({ outMp4, outCover }: { outMp4: string; outCover: string }) => {
    fs.writeFileSync(outMp4, 'mp4');
    fs.writeFileSync(outCover, 'png');
    return { seconds: 9, timings: [{ start: 0, end: 9 }], cues };
  });
  const read = async () => (await prisma.lesson.findUniqueOrThrow({ where: { id: lesson.id } }));
  const main = async () => (storedVideos(await read()).en!);

  render([{ start: 0, end: 2.00049, text: 'We begin here.' }, { start: 2.4, end: 5, text: 'Then comes lorem.' }]);
  startLessonVideoLesson(lesson.id, 'en');
  expect(await finished(() => getLessonVideoJob(lesson.id))).toMatchObject({ status: 'done' });
  expect(mockRender.mock.calls[0][0].burnCaptions).toBe(false);
  expect((await main()).captions![0]).toEqual({ start: 0, end: 2, text: 'We begin here.' });
  expect((await main()).callouts).toMatchObject([{ kind: 'term', title: 'Lorem', start: 2.4 }]);

  const other = (await main()).voice === 'Kore' ? 'Charon' : 'Kore';
  render([{ start: 0, end: 3, text: 'We begin here.' }, { start: 3.3, end: 7, text: 'Then comes lorem.' }]);
  startLessonVoice(lesson.id, 'en', other);
  expect(await finished(() => getLessonVoiceJob(lesson.id, 'en', other))).toMatchObject({ status: 'done' });
  expect((await main()).voices![other]!.callouts).toMatchObject([{ title: 'Lorem', start: 3.3 }]);
  expect(lessonVoiceVideo(await read(), 'en', other)).toMatchObject({ hasCaptions: true });

  const shown = async () => (await lessonVideoOverlays(await read()))[(await main()).mp4Url];
  expect((await shown()).callouts).toEqual([{ start: 2.4, end: 10.4, kind: 'term', title: 'Lorem', text: 'A filler word.', source: A }]);
  await trashDocument(A, 'test');
  expect((await shown()).callouts).toEqual([]);
  expect((await shown()).captions).toHaveLength(2);
});

test('a lesson without knowledge sources still narrates its own notes', async () => {
  const lesson = await lessonOf([]);
  await prisma.lesson.update({ where: { id: lesson.id }, data: { generatedContent: {} } });
  await expect(generateAndUploadSingleLessonVideo(lesson.id, 'en')).rejects.toThrow('stop before the render');
  expect(mockStoryboard.mock.calls[0][0]).toMatchObject({ notes: 'OLD TRANSCRIPT', sourcesOnly: false });
});
