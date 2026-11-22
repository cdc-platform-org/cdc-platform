// Unit tests: curriculum profiles, deterministic mark conversion, word count,
// and essay grading's server-side clamping (AI call mocked).
import { CURRICULUM_PROFILES, getCurriculumProfile, defaultProfileForLocale } from '../../config/curriculumProfiles';
import { convertToScale, countWords, gradeEssay, generateEssayAssignment } from '../educator/essayAssignmentService';
import { callTextModel } from '../ai/aiAgentService';

jest.mock('../ai/aiAgentService', () => ({
  ...jest.requireActual('../ai/aiAgentService'),
  callTextModel: jest.fn(),
  isAiAgentConfigured: () => true,
}));
const mockedCall = jest.mocked(callTextModel);
const GE = getCurriculumProfile('GE')!;

describe('curriculum profiles', () => {
  test('every profile is complete and rubric weights sum to 100', () => {
    expect(CURRICULUM_PROFILES.map(p => p.id).sort()).toEqual(['AM', 'AZ', 'DE', 'ES', 'FR', 'GB', 'GE', 'TR', 'UA', 'US']);
    for (const p of CURRICULUM_PROFILES) {
      expect(p.gradeBands.length).toBeGreaterThanOrEqual(3);
      expect(p.genres.some(g => g.id === 'comparative')).toBe(true);
      expect(p.criteria.reduce((s, c) => s + c.weight, 0)).toBe(100);
      for (const band of p.gradeBands) expect(band.words.max).toBeGreaterThan(band.words.min);
    }
  });
  test('locale defaults point to the right country', () => {
    expect(defaultProfileForLocale('ka').id).toBe('GE');
    expect(defaultProfileForLocale('uk').id).toBe('UA');
    expect(defaultProfileForLocale('xx').id).toBe('GE');
  });
});

describe('convertToScale', () => {
  test('Georgia maps percent onto 1–10 with 5 as pass', () => {
    expect(convertToScale(100, GE)).toEqual({ mark: '10 / 10', passed: true });
    expect(convertToScale(50, GE)).toEqual({ mark: '5 / 10', passed: true });
    expect(convertToScale(20, GE)).toEqual({ mark: '2 / 10', passed: false });
    expect(convertToScale(0, GE).mark).toBe('1 / 10');
    // Azerbaijan 2–5 is an offset scale: linear between 2 and 5.
    expect(convertToScale(100, getCurriculumProfile('AZ')!).mark).toBe('5 / 5');
    expect(convertToScale(0, getCurriculumProfile('AZ')!).mark).toBe('2 / 5');
  });
  test('Germany is inverted (1 is best, 4 passes)', () => {
    const DE = getCurriculumProfile('DE')!;
    expect(convertToScale(100, DE)).toEqual({ mark: '1.0', passed: true });
    expect(convertToScale(0, DE)).toEqual({ mark: '6.0', passed: false });
  });
  test('US uses letters', () => {
    expect(convertToScale(85, getCurriculumProfile('US')!).mark).toBe('B (85%)');
  });
});

test('countWords handles Georgian and punctuation', () => {
  expect(countWords('ალუდა ქეთელაურმა მუცალის მკლავი არ მოკვეთა, რადგან — მასში ვაჟკაცი დაინახა.')).toBe(10);
});

describe('gradeEssay', () => {
  beforeEach(() => mockedCall.mockReset());
  test('clamps points, recomputes the total and flags short work', async () => {
    mockedCall.mockResolvedValue(JSON.stringify({
      chosenWork: 'ალუდა ქეთელაური', estimatedWordCount: 999,
      criteria: [{ label: 'A', points: 50, comment: 'x' }, { label: 'B', points: -3, comment: 'y' }],
      flags: ['RETELLING', 'not a flag!'], strengths: 's', improvements: 'i', feedbackToStudent: 'f',
    }));
    const result = await gradeEssay({
      profile: GE, language: 'ka', type: 'CHOICE', title: 't', task: 'task', works: [{ title: 'ალუდა ქეთელაური' }],
      wordMin: 150, wordMax: 250, rubric: [{ label: 'A', maxPoints: 6 }, { label: 'B', maxPoints: 4 }], studentText: 'ერთი ორი სამი',
    });
    expect(result.criteria.map(c => c.points)).toEqual([6, 0]);
    expect(result.totalPoints).toBe(6);
    expect(result.maxPoints).toBe(10);
    expect(result.wordCount).toBe(3);
    expect(result.flags).toEqual(expect.arrayContaining(['RETELLING', 'TOO_SHORT']));
    expect(result.flags).not.toContain('not a flag!');
    expect(result.mark).toBe('6 / 10');
    // The prompt pins the output language.
    expect(mockedCall.mock.calls[0][0]).toContain('write EVERYTHING in Georgian');
  });
  test('refuses an empty submission without calling the AI', async () => {
    await expect(gradeEssay({ profile: GE, language: 'ka', type: 'SINGLE', title: 't', task: 'x', works: [], wordMin: 1, wordMax: 2, rubric: [{ label: 'A', maxPoints: 1 }], studentText: '  ' })).rejects.toThrow();
    expect(mockedCall).not.toHaveBeenCalled();
  });
});

test('generateEssayAssignment describes a CHOICE task with every option', async () => {
  mockedCall.mockResolvedValue(JSON.stringify({ title: 't', studentSheet: 's', teacherGuide: 'g', rubric: [{ label: 'A', maxPoints: 5, levels: [{ points: 5, descriptor: 'top' }, { points: '0-2', descriptor: 'low' }] }] }));
  const result = await generateEssayAssignment({
    profile: GE, gradeBandLabel: 'X–XII', grade: '11', subject: 'ქართული', type: 'CHOICE',
    works: [{ title: 'ალუდა ქეთელაური', author: 'ვაჟა-ფშაველა' }, { title: 'კაცია-ადამიანი?!', author: 'ილია ჭავჭავაძე' }, { title: 'ჯაყოს ხიზნები', author: 'მიხეილ ჯავახიშვილი' }],
    wordMin: 250, wordMax: 400, criteria: [{ label: 'A', points: 5 }], language: 'ka',
  });
  expect(result.totalPoints).toBe(5);
  const prompt = mockedCall.mock.calls[0][0];
  expect(prompt).toContain('EXACTLY ONE');
  expect(prompt).toContain('ჯაყოს ხიზნები');
  expect(prompt).toContain('10-ქულიანი სისტემა');
});
