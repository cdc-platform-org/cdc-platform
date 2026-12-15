// The course tutor with a trainer's material: it reaches the prompt, long copies are cut from the reply, and a cached
// reply is not reused once the material is gone. Real database; only the AI provider is replaced.
const mockChat = jest.fn();
jest.mock('../../ai/azureOpenAiService', () => ({ ...jest.requireActual('../../ai/azureOpenAiService'), isAzureOpenAiConfigured: () => true }));
jest.mock('../../ai/azureChatCompletionService', () => ({ ...jest.requireActual('../../ai/azureChatCompletionService'), callAzureChatCompletion: mockChat }));

import { prisma } from '../../../lib/prisma';
import { createCourse, createUser } from '../../../test/factories';
import { clearCourseTutorCache, generateTutorReply } from '../courseTutorService';
import { getOrCreateLibrary } from '../../materialRights/library';
import { purgeDocument } from '../../materialRights/purge';
import { clearRetrievalCache } from '../../courseMentorAgent/retrieval';

const MATERIAL = Array.from({ length: 90 }, (_, i) => `okapi${i}`).join(' ');
let userId = '';
let courseId = '';
let libraryId = '';
let documentId = '';

const ask = () =>
  generateTutorReply({ lessonId: `lesson-${courseId}`, courseId, courseTitle: 'T', courseDescription: '', sectionTitle: 'S', lessonTitle: 'L', assignmentPrompt: null, resources: [], history: [], message: 'okapi1 okapi2 okapi3' });
const systemPrompt = () => (mockChat.mock.calls.at(-1)![0] as { messages: { content: string }[] }).messages[0].content;

beforeAll(async () => {
  userId = (await createUser({ role: 'Mentor' })).id;
  courseId = (await createCourse({ instructorId: userId })).id;
  libraryId = await getOrCreateLibrary(courseId, userId);
  documentId = (await prisma.mentorSourceDocument.create({ data: { courseId: libraryId, filename: 'f', mimeType: 'text/plain', sizeBytes: 1, status: 'READY' } })).id;
  await prisma.mentorSourceChunk.create({ data: { courseId: libraryId, documentId, position: 0, content: MATERIAL, embedding: [] } });
  clearRetrievalCache();
  clearCourseTutorCache();
});

afterAll(async () => {
  await prisma.course.deleteMany({ where: { id: courseId } });
  await prisma.mentorCourse.deleteMany({ where: { teacherId: userId } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.$disconnect();
});

it('uses the material, cuts a long copy and forgets it after deletion', async () => {
  mockChat.mockResolvedValue(`Copy: ${MATERIAL}`);
  const first = await ask();
  expect(systemPrompt()).toContain('okapi89');
  expect(first).toContain('okapi49 …');
  expect(first).not.toContain('okapi60');

  await ask();
  expect(mockChat).toHaveBeenCalledTimes(1); // same material, same question: cached

  await purgeDocument(libraryId, documentId, userId);
  mockChat.mockResolvedValue('Without it.');
  expect(await ask()).toBe('Without it.');
  expect(systemPrompt()).not.toContain('okapi89');
});
