/** Generation edge cases: exact hour budgets and student-specific feedback. No provider calls. */
import { callTextModel } from '../ai/aiAgentService';
import { getCurriculumProfile } from '../../config/curriculumProfiles';
import { clampComment, generateJournalComments, normalizeHours, type YearPlanTheme } from '../educator/educatorToolsService';

jest.mock('../ai/aiAgentService', () => ({ ...jest.requireActual('../ai/aiAgentService'), callTextModel: jest.fn() }));
const ai = jest.mocked(callTextModel);
const theme = (hours: number): YearPlanTheme => ({ title: 'Theme', hours, concepts: [], outcomes: [], complexTasks: [] });
const input = {
  profile: getCurriculumProfile('GE')!, language: 'ka' as const, tone: 'WARM' as const,
  students: [{ name: 'ნიკა', score: '8' }, { name: 'ანა', score: '6' }],
};

beforeEach(() => ai.mockReset());

test('zero-hour and uneven themes always preserve the exact teaching-hour budget', () => {
  for (const hours of [[0, 1], [0, 0], [2, 0, 7], [0.1, 0.2, 0], [10, 10, 7]]) {
    for (const total of [4, 17, 68, 136, 540]) {
      const result = normalizeHours(hours.map(theme), total);
      expect(result.reduce((sum, row) => sum + row.hours, 0)).toBe(total);
      expect(result.every(row => Number.isInteger(row.hours) && row.hours >= 0)).toBe(true);
    }
  }
  expect(normalizeHours([theme(0), theme(1)], 68).map(row => row.hours)).toEqual([0, 68]);
});

test('comments stay within the limit even when there is no whitespace to truncate at', () => {
  for (const text of ['კ'.repeat(400), 'A sentence. '.repeat(40), 'one '.repeat(100)]) {
    const comment = clampComment(text);
    expect(comment.length).toBeLessThanOrEqual(300);
    expect(comment.length).toBeGreaterThan(0);
  }
});

test('reordered feedback is matched to the teacher-provided student names', async () => {
  ai.mockResolvedValue(JSON.stringify({ comments: [{ name: 'ანა', comment: 'Ana feedback' }, { name: 'ნიკა', comment: 'Nika feedback' }] }));
  expect(await generateJournalComments(input)).toEqual([{ name: 'ნიკა', comment: 'Nika feedback' }, { name: 'ანა', comment: 'Ana feedback' }]);
});

test('students with the same name each keep their own feedback row', async () => {
  ai.mockResolvedValue(JSON.stringify({ comments: [{ name: 'ნიკა', comment: 'First feedback' }, { name: 'ნიკა', comment: 'Second feedback' }] }));
  expect(await generateJournalComments({ ...input, students: [{ name: 'ნიკა' }, { name: 'ნიკა' }] })).toEqual([
    { name: 'ნიკა', comment: 'First feedback' }, { name: 'ნიკა', comment: 'Second feedback' },
  ]);
});

test.each([
  { comments: [{ name: 'ნიკა', comment: 'Only one student' }] },
  { comments: [{ name: 'ნიკა', comment: 'Nika' }, { name: 'Other student', comment: 'Unrelated' }] },
  { comments: [{ name: 'ნიკა', comment: 'Nika' }, { name: 'ანა', comment: '   ' }] },
])('rejects incomplete/mismatched feedback instead of attributing it to another student', async ({ comments }) => {
  ai.mockResolvedValue(JSON.stringify({ comments }));
  await expect(generateJournalComments(input)).rejects.toThrow('AI returned');
});
