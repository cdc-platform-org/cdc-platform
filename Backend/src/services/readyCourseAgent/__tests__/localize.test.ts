/**
 * Two-language ready-made course: schema normalisation and the outline translation guard (no DB, AI mocked).
 */
import { createReadyCourseSchema } from '../../../schemas/readyCourseSchemas';

const mockCall = jest.fn();
jest.mock('../../ai/aiAgentService', () => ({ callTextModel: (...a: unknown[]) => mockCall(...a) }));
jest.mock('../../../lib/prisma', () => ({ prisma: {} }));

import { translateOutline } from '../localize';

const base = { title: 'Design basics', topic: 'Graphic design basics: colour and type', folderIds: ['6f1c0c0e-3b1e-4c53-9a43-0d3f6a1d2b11'] };
const outline = { title: 'კურსი', description: 'აღწერა', sections: [{ title: 'მოდული', lessons: [{ title: 'გაკვეთილი', assignmentPrompt: 'დავალება' }] }] };

test('the legacy single locale becomes a one-item list; several keep their order and drop a repeated one', () => {
  expect(createReadyCourseSchema.parse({ ...base, teachingLocale: 'en' })).toMatchObject({ teachingLocales: ['en'], teachingLocale: 'en' });
  expect(createReadyCourseSchema.parse({ ...base, teachingLocales: ['en', 'ka'] })).toMatchObject({ teachingLocales: ['en', 'ka'], teachingLocale: 'en' });
  expect(createReadyCourseSchema.parse({ ...base, teachingLocales: ['ka', 'ka'] }).teachingLocales).toEqual(['ka']);
  expect(() => createReadyCourseSchema.parse({ ...base, teachingLocales: [] })).toThrow();
});

test('a translation that keeps the structure is accepted', async () => {
  mockCall.mockResolvedValueOnce(JSON.stringify({ title: 'Course', description: 'Description', sections: [{ title: 'Module', lessons: [{ title: 'Lesson', assignmentPrompt: 'Task' }] }] }));
  expect((await translateOutline(outline, 'ka', 'en')).sections[0].lessons[0].title).toBe('Lesson');
});

test('a translation that drops a lesson is refused, never half applied', async () => {
  mockCall.mockResolvedValueOnce(JSON.stringify({ title: 'Course', sections: [{ title: 'Module', lessons: [] }] }));
  await expect(translateOutline(outline, 'ka', 'en')).rejects.toThrow(/structure/);
});
