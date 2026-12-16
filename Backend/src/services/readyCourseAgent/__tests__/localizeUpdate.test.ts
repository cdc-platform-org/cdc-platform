/**
 * After an update of a two-language course only the items the update overwrote (other language == main language) are
 * translated again; a hand-made translation and the course title/description stay (Prisma and the AI mocked).
 */
const mockCall = jest.fn();
jest.mock('../../ai/aiAgentService', () => ({ callTextModel: (...a: unknown[]) => mockCall(...a) }));

const lessonUpdate = jest.fn();
const sectionUpdate = jest.fn();
const courseUpdate = jest.fn();
jest.mock('../../../lib/prisma', () => ({
  prisma: {
    course: {
      findUniqueOrThrow: jest.fn().mockResolvedValue({
        title: 'კურსი', titleEn: 'Course', description: 'd', descriptionEn: 'd-en', teachingLanguages: ['ka', 'en'], agentConfig: { targetLanguage: 'ka' },
        sections: [{ id: 's1', title: 'მოდული', titleEn: 'Module', lessons: [
          { id: 'l-old', title: 'ძველი', titleEn: 'Old (hand translated)', assignmentPrompt: null, assignmentPromptEn: null },
          { id: 'l-new', title: 'ახალი', titleEn: 'ახალი', assignmentPrompt: 'დავალება', assignmentPromptEn: 'დავალება' },
        ] }],
      }),
    },
    $transaction: (fn: (tx: unknown) => Promise<void>) => fn({ course: { update: courseUpdate }, courseSection: { update: sectionUpdate }, lesson: { update: lessonUpdate } }),
  },
}));

import { localizeCatalog } from '../localize';

test('only the overwritten lesson is written, never the course or an already translated lesson', async () => {
  mockCall.mockResolvedValueOnce(JSON.stringify({ title: 'Course', description: 'd', sections: [{ title: 'Module', lessons: [{ title: 'Old', assignmentPrompt: null }, { title: 'New', assignmentPrompt: 'Task' }] }] }));
  await localizeCatalog('c1', { onlyUntranslated: true });
  expect(courseUpdate).not.toHaveBeenCalled();
  expect(sectionUpdate).not.toHaveBeenCalled();
  expect(lessonUpdate).toHaveBeenCalledTimes(1);
  expect(lessonUpdate).toHaveBeenCalledWith({ where: { id: 'l-new' }, data: { titleEn: 'New', assignmentPromptEn: 'Task' } });
});
