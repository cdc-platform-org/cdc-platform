// The 35-minute lesson rule is decided by code, not by the model: these pin the arithmetic and the shape checks.
import { MIN_LESSON_MINUTES, checkLessonShape, lessonMinutes, spokenMinutes } from '../lessonBlueprint';
import type { TutorialPlan } from '../../videoTutorials/plan';

const slide = (role: 'explain' | 'example' | 'remember', chars: number) => ({ kind: 'bullets' as const, role, title: 't', bullets: [], narration: 'ა'.repeat(chars) });
const checkpoint = (afterSlide: number) => ({ afterSlide, question: 'q', options: ['a', 'b', 'c'], correctIndex: 0, praiseText: 'p', explanationText: 'e' });

/** 3 blocks of explain, example, example, remember: 12 slides of 900 chars = 10 800 chars. */
const goodPlan = (): TutorialPlan => ({
  slides: [0, 1, 2].flatMap(() => [slide('explain', 900), slide('example', 900), slide('example', 900), slide('remember', 900)]),
  checkpoints: [checkpoint(3), checkpoint(7), checkpoint(11)],
});

describe('spokenMinutes', () => {
  it('uses the measured Georgian pace (442 chars took 37 s)', () => {
    expect(spokenMinutes(713, 'ka')).toBeCloseTo(1, 1);
  });
  it('is 0 for no text', () => expect(spokenMinutes(0, 'ka')).toBe(0));
});

describe('lessonMinutes', () => {
  it('adds speech, 1.5 min per question and the practice minutes', () => {
    const plan = goodPlan();
    const speech = spokenMinutes(10_800, 'ka');
    expect(lessonMinutes(plan, 10, 'ka')).toBeCloseTo(speech + 3 * 1.5 + 10, 5);
  });
});

describe('checkLessonShape', () => {
  it('passes a lesson of enough minutes with the full shape', () => {
    const plan = goodPlan();
    const issues = checkLessonShape(plan, 20, 'ka');
    expect(issues).toEqual([]);
  });
  it('reports a lesson under the minimum, with the missing minutes', () => {
    const issues = checkLessonShape(goodPlan(), 0, 'ka');
    expect(issues.some((i) => i.code === 'TOO_SHORT')).toBe(true);
    expect(lessonMinutes(goodPlan(), 0, 'ka')).toBeLessThan(MIN_LESSON_MINUTES);
  });
  it('rejects a question that does not follow a "remember" slide', () => {
    const plan = goodPlan();
    plan.checkpoints[0] = checkpoint(1);
    expect(checkLessonShape(plan, 20, 'ka').some((i) => i.code === 'QUESTION_NOT_AFTER_RECAP')).toBe(true);
  });
  it('rejects too many questions', () => {
    const plan = goodPlan();
    plan.checkpoints = [3, 7, 11, 11, 11, 11, 11].map(checkpoint);
    expect(checkLessonShape(plan, 20, 'ka').some((i) => i.code === 'TOO_MANY_QUESTIONS')).toBe(true);
  });
  it('requires at least 3 examples and a recap', () => {
    const plan: TutorialPlan = { slides: [slide('explain', 900), slide('example', 900), slide('explain', 900)], checkpoints: [] };
    const codes = checkLessonShape(plan, 30, 'ka').map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['TOO_FEW_EXAMPLES', 'NO_RECAP']));
  });
});
