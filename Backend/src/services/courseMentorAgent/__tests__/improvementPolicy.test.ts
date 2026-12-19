import { THRESHOLDS, applyChange, diagnose, isWeak, parseChange, planHash } from '../improvementPolicy';

const stat = (topic: string, over: Partial<{ attempts: number; wrong: number; wrongRate: number; studentsAffected: number; stillWeak: number }> = {}) =>
  ({ topic, attempts: 10, wrong: 6, wrongRate: 60, studentsAffected: 4, stillWeak: 3, ...over });
const lessons = [
  { id: 'l1', title: 'Loops', topics: ['for loop', 'while loop'] },
  { id: 'l2', title: 'Functions', topics: ['return values'] },
];

describe('isWeak', () => {
  it('needs enough answers, students and a high wrong rate', () => {
    expect(isWeak(stat('x'))).toBe(true);
    expect(isWeak(stat('x', { attempts: THRESHOLDS.minAnswers - 1 }))).toBe(false);
    expect(isWeak(stat('x', { studentsAffected: 2, stillWeak: 2 }))).toBe(false);
    expect(isWeak(stat('x', { wrongRate: 39 }))).toBe(false);
  });
});

describe('diagnose', () => {
  it('groups weak topics by the lesson that owns them, worst lesson first', () => {
    const out = diagnose([stat('for loop', { wrongRate: 50, wrong: 5 }), stat('Return Values', { wrongRate: 80, wrong: 8 }), stat('unknown topic')], lessons, new Map([['l1', 2]]));
    expect(out.map((w) => w.lessonId)).toEqual(['l2', 'l1']);
    expect(out[1].confusedChats).toBe(2);
  });
  it('matches a topic to a lesson title when no topics list has it, and skips topics no lesson owns', () => {
    expect(diagnose([stat('loops')], lessons, new Map()).map((w) => w.lessonId)).toEqual(['l1']);
    expect(diagnose([stat('nothing')], lessons, new Map())).toEqual([]);
    // A task topic written with `code` marks still belongs to the lesson topic written without them.
    expect(diagnose([stat('`for` loop')], lessons, new Map()).map((w) => w.lessonId)).toEqual(['l1']);
  });
  it('caps the lessons per run', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `m${i}`, title: `L${i}`, topics: [`t${i}`] }));
    expect(diagnose(many.map((l) => stat(l.topics[0])), many, new Map())).toHaveLength(THRESHOLDS.maxLessonsPerRun);
  });
});

describe('parseChange', () => {
  it('accepts only the closed shape of each kind', () => {
    expect(parseChange('MORE_EXAMPLES', { examples: ['a good example'] })).toEqual({ kind: 'MORE_EXAMPLES', examples: ['a good example'] });
    expect(parseChange('MORE_EXAMPLES', { examples: [] })).toBeNull();
    expect(parseChange('MORE_EXAMPLES', { examples: ['1 ok', '2 ok', '3 ok', '4 ok'] })).toBeNull();
    expect(parseChange('REMEMBER_POINT', { point: '' })).toBeNull();
    expect(parseChange('CLARIFY_TOPIC', {})).toBeNull();
    expect(parseChange('MORE_PRACTICE', { practice: [{ type: 'QUIZ', description: '' }] })).toBeNull(); // empty text
    expect(parseChange('MORE_PRACTICE', { practice: [] })).toBeNull();
    expect(parseChange('MORE_PRACTICE', { practice: [{ type: 'QUIZ', description: 'Answer five questions' }] })?.kind).toBe('MORE_PRACTICE');
  });
  it('ignores fields outside the shape (the model cannot reach any other part of the lesson)', () => {
    const c = parseChange('REMEMBER_POINT', { point: 'Loops stop when the test is false', title: 'hacked', plan: {} }) as Record<string, unknown>;
    expect(c).toEqual({ kind: 'REMEMBER_POINT', point: 'Loops stop when the test is false' });
  });
});

describe('applyChange', () => {
  const lesson = { title: 'Loops', objectives: ['o1'], topics: ['for loop'], plan: { summary: 's', extraExamples: ['old'], practiceIdeas: [{ type: 'QUIZ', description: 'd', difficulty: 'easy' }] } };
  it('adds examples and keeps the old ones, clears the theory cache', () => {
    const out = applyChange(lesson, { kind: 'MORE_EXAMPLES', examples: ['new'] });
    expect(out.plan.extraExamples).toEqual(['old', 'new']);
    expect(out.plan.summary).toBe('s');
    expect(out.clearsTheory).toBe(true);
    expect(lesson.plan.extraExamples).toEqual(['old']); // input untouched
  });
  it('adds practice without touching the theory', () => {
    const out = applyChange(lesson, { kind: 'MORE_PRACTICE', practice: [{ type: 'CODING', description: 'write a loop', difficulty: 'medium' }] });
    expect((out.plan.practiceIdeas as unknown[]).length).toBe(2);
    expect(out.clearsTheory).toBe(false);
  });
  it('adds a key point and rewords topics only when given', () => {
    expect(applyChange(lesson, { kind: 'REMEMBER_POINT', point: 'p' }).plan.keyPoints).toEqual(['p']);
    const out = applyChange(lesson, { kind: 'CLARIFY_TOPIC', topics: ['for loop with a counter'] });
    expect(out.topics).toEqual(['for loop with a counter']);
    expect(out.objectives).toEqual(['o1']);
  });
});

describe('planHash', () => {
  const base = { title: 'T', objectives: ['o'], topics: ['t'], plan: { summary: 's' } };
  it('changes when a part a proposal can touch changes, not when something else does', () => {
    expect(planHash(base)).toBe(planHash({ ...base }));
    expect(planHash({ ...base, topics: ['t2'] })).not.toBe(planHash(base));
    expect(planHash({ ...base, plan: { summary: 's', extraExamples: ['x'] } })).not.toBe(planHash(base));
    expect(planHash({ ...base, plan: { summary: 's', homework: { description: 'h' } } })).toBe(planHash(base));
  });
});
