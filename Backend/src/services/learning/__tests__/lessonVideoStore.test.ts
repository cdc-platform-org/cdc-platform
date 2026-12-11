// Real generator and database; render and Bunny are mocked. Covers: another language is never overwritten,
// a batch keeps a recording uploaded during its render, old English videos are recognised, shared videos survive.
import { prisma } from '../../../lib/prisma';
import { createCourse } from '../../../test/factories';
import { generateAndUploadSingleLessonVideo } from '../courseVideoGeneratorService';
import { deleteUnusedBunnyVideos } from '../lessonVideoStore';
import { lessonVideoIds } from '../lessonVideos';

const mockDelete = jest.fn(async (_id: string) => {});
const mockTitles: Record<string, string> = {};
let mockNext = 'new-video';
let mockDuringRender: () => Promise<unknown> = async () => {};

jest.mock('../../integrations/bunnyStreamService', () => ({
  ...jest.requireActual('../../integrations/bunnyStreamService'),
  isBunnyConfigured: () => true,
  createBunnyVideo: async () => mockNext,
  uploadBunnyVideoBinary: async () => {},
  deleteBunnyVideo: (id: string) => mockDelete(id),
  getBunnyVideoTitle: async (id: string) => mockTitles[id] ?? 'A recording',
}));
jest.mock('../subtitleService', () => ({ isSubtitlePipelineConfigured: () => false, regenerateLessonSubtitles: async () => {} }));
jest.mock('../lessonStoryboard', () => ({ planStoryboard: async (input: { fallback: unknown }) => input.fallback }));
jest.mock('../lessonVideoRender', () => ({
  renderSlidesToMp4: async (_title: string, _slides: unknown, _language: string, out: string) => {
    await mockDuringRender();
    require('fs').writeFileSync(out, 'mp4');
    return 30;
  },
}));

const courses: string[] = [];
beforeEach(() => {
  mockDelete.mockClear();
  mockDuringRender = async () => {};
});
afterAll(async () => {
  await prisma.course.deleteMany({ where: { id: { in: courses } } });
  await prisma.$disconnect();
});

async function lessonWith(data: { bunnyVideoId?: string; generatedContent?: object }) {
  const course = await createCourse({});
  courses.push(course.id);
  const section = await prisma.courseSection.create({ data: { courseId: course.id, title: 'Section', order: 0 } });
  return prisma.lesson.create({ data: { sectionId: section.id, title: 'Pitch', order: 0, ...data } });
}
const read = (id: string) => prisma.lesson.findUniqueOrThrow({ where: { id } });

it('keeps an older English video when the Georgian one is generated', async () => {
  mockTitles['old-en'] = 'Course — Pitch [EN]';
  const lesson = await lessonWith({ bunnyVideoId: 'old-en' });
  mockNext = 'ka-new';
  await generateAndUploadSingleLessonVideo(lesson.id, 'ka');
  const saved = await read(lesson.id);
  expect(saved.bunnyVideoId).toBe('old-en');
  expect(lessonVideoIds(saved)).toEqual({ ka: 'ka-new', en: 'old-en' });
});

it('a batch keeps a recording uploaded while it was rendering', async () => {
  const lesson = await lessonWith({});
  mockNext = 'render';
  mockDuringRender = () => prisma.lesson.update({ where: { id: lesson.id }, data: { bunnyVideoId: 'recording' } });
  await generateAndUploadSingleLessonVideo(lesson.id, 'ka', { keepExisting: true });
  expect((await read(lesson.id)).bunnyVideoId).toBe('recording');
  expect(mockDelete.mock.calls).toEqual([['render']]);
});

it('does not delete a video another lesson still shows', async () => {
  const owner = await lessonWith({ generatedContent: { en: { videoId: 'shared-en' } } });
  const other = await lessonWith({ bunnyVideoId: 'shared-en' });
  await deleteUnusedBunnyVideos(['shared-en', 'only-mine'], other.id);
  expect(owner.id).not.toBe(other.id);
  expect(mockDelete.mock.calls).toEqual([['only-mine']]);
});
