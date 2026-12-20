// Lesson lengths shown in the course player: per kind, by content volume, never the old fixed 35 minutes (learning/lessonDuration.ts).
import { lessonUpdateSchema } from '../../../schemas/courseSchemas';
import {
  LEGACY_FIXED_LESSON_SECONDS, MAX_LESSON_MINUTES, courseVideoLanguage, estimateLessonMinutes, finalProjectFlags, minuteRange, videoDurationPatch,
} from '../lessonDuration';

const small = { objectives: ['one'], topics: ['a'], practiceIdeas: [{ description: 'check' }], texts: ['Short summary.'] };
const big = {
  objectives: ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'],
  topics: ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8'],
  practiceIdeas: Array.from({ length: 5 }, (_, i) => ({ description: `Practice ${i}: ${'step '.repeat(60)}` })),
  texts: ['x'.repeat(1500), 'y'.repeat(600), 'z'.repeat(600)],
};

describe('estimateLessonMinutes', () => {
  it('keeps every kind inside its range: summary/quiz 10-15, main lesson 15-20, practice/project 20-25', () => {
    const cases: [string, number, number][] = [['REVIEW', 10, 15], ['ASSESSMENT', 10, 15], ['LEARN', 15, 20], ['PRACTICE', 20, 25], ['PROJECT', 20, 25]];
    for (const [kind, min, max] of cases) {
      expect(estimateLessonMinutes({ kind, ...small })).toBe(min);
      expect(estimateLessonMinutes({ kind, ...big })).toBe(max);
    }
  });

  it('only the course final project may reach 30 minutes', () => {
    expect(estimateLessonMinutes({ kind: 'PROJECT', isFinalProject: true, ...big })).toBe(30);
    expect(estimateLessonMinutes({ kind: 'LEARN', isFinalProject: true, ...big })).toBe(20);
    expect(minuteRange('PROJECT', true)).toEqual({ min: 20, max: 30 });
  });

  it('more content means a longer lesson, so different lessons get different times', () => {
    const medium = { ...small, objectives: ['o1', 'o2', 'o3'], topics: ['t1', 't2', 't3', 't4'], practiceIdeas: [{ description: 'a' }, { description: 'b' }], texts: ['s'.repeat(900)] };
    const times = [small, medium, big].map((c) => estimateLessonMinutes({ kind: 'LEARN', ...c }));
    expect(times[0]).toBeLessThan(times[1]);
    expect(times[1]).toBeLessThan(times[2]);
  });

  it("uses the model's flow only when it fits the kind: a 35-minute flow never comes back", () => {
    const base = estimateLessonMinutes({ kind: 'LEARN', ...small });
    expect(estimateLessonMinutes({ kind: 'LEARN', ...small, flow: [{ minutes: 20 }, { minutes: 15 }] })).toBe(base);
    expect(estimateLessonMinutes({ kind: 'LEARN', ...small, flow: [{ minutes: 12 }, { minutes: 7 }] })).toBe(17); // (15 + 19) / 2
    for (const kind of ['LEARN', 'PRACTICE', 'REVIEW', 'PROJECT', 'ASSESSMENT', 'SOMETHING']) {
      expect(estimateLessonMinutes({ kind, ...big, flow: [{ minutes: 35 }] }) * 60).not.toBe(LEGACY_FIXED_LESSON_SECONDS);
    }
  });

  it('treats an unknown or missing kind as a main lesson and survives junk input', () => {
    expect(minuteRange('SOMETHING', false)).toEqual(minuteRange('LEARN', false));
    expect(estimateLessonMinutes({})).toBe(15);
    expect(estimateLessonMinutes({ kind: null, flow: [{ minutes: Number.NaN }], texts: [null, undefined] })).toBe(15);
  });
});

describe('finalProjectFlags', () => {
  it('marks only the last PROJECT of the last module', () => {
    expect(finalProjectFlags([{ lessons: [{ kind: 'PROJECT' }, { kind: 'LEARN' }] }, { lessons: [{ kind: 'PROJECT' }, { kind: 'PROJECT' }, { kind: 'ASSESSMENT' }] }]))
      .toEqual([[false, false], [false, true, false]]);
    expect(finalProjectFlags([{ lessons: [{ kind: 'PROJECT' }] }, { lessons: [{ kind: 'LEARN' }] }])).toEqual([[false], [false]]);
    expect(finalProjectFlags([])).toEqual([]);
  });
});

describe('real video length', () => {
  it('the course video language: first teaching language, else from the old language field', () => {
    expect(courseVideoLanguage({ teachingLanguages: ['en', 'ka'], language: 'GEORGIAN' })).toBe('en');
    expect(courseVideoLanguage({ teachingLanguages: [], language: 'ENGLISH' })).toBe('en');
    expect(courseVideoLanguage({ language: 'BOTH' })).toBe('ka');
  });

  it("a new main video in the course's language sets the lesson length; another voice or language does not", () => {
    const course = { teachingLanguages: ['ka'], language: 'GEORGIAN' };
    expect(videoDurationPatch({ addVoice: false, language: 'ka', seconds: 1043.6 }, course)).toEqual({ durationSeconds: 1044 });
    expect(videoDurationPatch({ addVoice: true, language: 'ka', seconds: 1043.6 }, course)).toEqual({});
    expect(videoDurationPatch({ addVoice: false, language: 'en', seconds: 1043.6 }, course)).toEqual({});
    expect(videoDurationPatch({ addVoice: false, language: 'ka', seconds: 0 }, course)).toEqual({});
  });
});

describe('manual edit in the admin course editor', () => {
  it('accepts a length up to the cap and refuses more, a fraction or a negative', () => {
    expect(lessonUpdateSchema.safeParse({ durationSeconds: 18 * 60 }).success).toBe(true);
    expect(lessonUpdateSchema.safeParse({ durationSeconds: MAX_LESSON_MINUTES * 60 }).success).toBe(true);
    for (const bad of [MAX_LESSON_MINUTES * 60 + 1, 12.5, -60]) expect(lessonUpdateSchema.safeParse({ durationSeconds: bad }).success).toBe(false);
    // A save of another field leaves the length alone (no default fills it in).
    expect(lessonUpdateSchema.parse({ title: 'x' })).not.toHaveProperty('durationSeconds');
  });
});
