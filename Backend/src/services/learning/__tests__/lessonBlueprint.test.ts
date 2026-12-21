// The 35-minute lesson rule is decided by code, not by the model: these pin the arithmetic and the shape checks.
import { MAX_VIDEO_MINUTES, MIN_LESSON_MINUTES, checkLessonShape, isUnderVideoTarget, lessonMinutes, spokenMinutes, videoMinutes } from '../lessonBlueprint';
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
    expect(lessonMinutes(plan, 10, 'ka')).toBeCloseTo(videoMinutes(plan, 'ka') + 3 * 1.5 + 10, 5);
    expect(videoMinutes(plan, 'ka')).toBeGreaterThan(spokenMinutes(10_800, 'ka'));
  });
});

describe('checkLessonShape', () => {
  it('passes a lesson of enough minutes with the full shape', () => {
    const plan = goodPlan();
    const issues = checkLessonShape(plan, 20, 'ka');
    expect(issues).toEqual([]);
  });
  it('reports a video under 10 minutes in a lesson that is under 35', () => {
    const short = goodPlan();
    short.slides = short.slides.map((s) => ({ ...s, narration: 'ა'.repeat(300) }));
    expect(checkLessonShape(short, 0, 'ka').some((i) => i.code === 'TOO_SHORT')).toBe(true);
    expect(lessonMinutes(short, 0, 'ka')).toBeLessThan(MIN_LESSON_MINUTES);
  });
  it('does not stretch the video to fill 35 minutes when there is no practice', () => {
    expect(videoMinutes(goodPlan(), 'ka')).toBeLessThan(MAX_VIDEO_MINUTES);
    expect(checkLessonShape(goodPlan(), 0, 'ka')).toEqual([]);
  });
  it('rejects a video over 20 minutes', () => {
    const long = goodPlan();
    long.slides = long.slides.map((s) => ({ ...s, narration: 'ა'.repeat(1300) }));
    expect(checkLessonShape(long, 12, 'ka').some((i) => i.code === 'TOO_LONG_VIDEO')).toBe(true);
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

// "The video is about 14.8 minutes; it needs at least 15" (the minimum then) blocked re-voicing an old lesson: the minute count is an estimate, so a near-miss passes.
describe('video minimum tolerance', () => {
  /** A plan whose video is close to `minutes` (no practice, so the 35-minute lesson rule does not cover it). */
  const planOf = (minutes: number): TutorialPlan => {
    const plan = goodPlan();
    const withChars = (chars: number) => ({ ...plan, slides: plan.slides.map((s) => ({ ...s, narration: 'ა'.repeat(chars) })) });
    // The caption breaths depend on how the text splits, so measure them on a first guess and solve for the speech part.
    const first = withChars(800);
    const gap = videoMinutes(first, 'ka') - spokenMinutes(800 * plan.slides.length, 'ka');
    return withChars(Math.round(((minutes - gap) * 713) / plan.slides.length));
  };
  it('passes a video a few seconds under 10 minutes, but the drafter still treats it as short', () => {
    const plan = planOf(9.8);
    expect(videoMinutes(plan, 'ka')).toBeGreaterThan(9.6);
    expect(videoMinutes(plan, 'ka')).toBeLessThan(10);
    expect(checkLessonShape(plan, 0, 'ka').some((i) => i.code === 'TOO_SHORT')).toBe(false);
    expect(isUnderVideoTarget(plan, 0, 'ka')).toBe(true);
  });
  it('still refuses a video clearly under 10 minutes', () => {
    const plan = planOf(9);
    expect(videoMinutes(plan, 'ka')).toBeLessThan(9.5);
    expect(checkLessonShape(plan, 0, 'ka').some((i) => i.code === 'TOO_SHORT')).toBe(true);
  });
});
