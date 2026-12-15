// Personal courses - the lesson content shape since 2026-12-08 (multi-stage practice, 5-7 questions with open-ended ones),
// that stored lessons from before still parse, that the browser never gets the answers, and the no-AI open-answer check.
import { checkOpenAnswerText } from '../openAnswer';
import { lessonContentSchema, publicLessonContent } from '../types';

const mc = (n: number) => ({ question: `Question number ${n}?`, options: ['a', 'b', 'c'], correctIndex: n % 3, explanation: 'Because.' });
const OLD = {
  explanation: 'A lesson text that is long enough to pass the schema check.',
  keyPoints: ['one point'],
  practice: { title: 'Task', instructions: 'Do the thing step by step.', deliverable: 'A file' },
  quiz: [mc(1), mc(2), mc(3)],
};
const NEW = {
  ...OLD,
  practice: {
    ...OLD.practice,
    steps: [
      { title: 'Sketch', instructions: 'Draw three logo sketches on paper.', deliverable: 'Three sketches' },
      { title: 'Vector', instructions: 'Redraw the best sketch with the pen tool.', deliverable: 'An SVG file' },
    ],
  },
  quiz: [mc(1), mc(2), mc(3), mc(4), mc(5)],
  openQuestions: [{ question: 'Why is a logo drawn as vector graphics?', sampleAnswer: 'Because vectors scale without losing quality.', keyPoints: ['vectors scale without quality loss', 'one file for every size'] }],
};

describe('lessonContentSchema', () => {
  it('still reads a lesson stored before the change (one practice block, 3 questions, no open ones)', () => {
    const parsed = lessonContentSchema.parse(OLD);
    expect(parsed.practice.steps).toBeUndefined();
    expect(parsed.openQuestions).toBeUndefined();
    expect(parsed.quiz).toHaveLength(3);
  });

  it('reads the new shape: stages, up to 7 multiple-choice questions and open questions', () => {
    const parsed = lessonContentSchema.parse({ ...NEW, quiz: [1, 2, 3, 4, 5, 6, 7].map(mc) });
    expect(parsed.practice.steps).toHaveLength(2);
    expect(parsed.quiz).toHaveLength(7);
    expect(parsed.openQuestions?.[0].keyPoints).toHaveLength(2);
  });

  it('drops a malformed stage list or open-question list instead of failing the whole lesson', () => {
    const parsed = lessonContentSchema.parse({ ...NEW, practice: { ...NEW.practice, steps: [{ title: 'only one' }] }, openQuestions: [{ question: 'no answer' }] });
    expect(parsed.practice.steps).toBeUndefined();
    expect(parsed.openQuestions).toBeUndefined();
  });

  it('rejects more than 7 multiple-choice questions', () => {
    expect(lessonContentSchema.safeParse({ ...NEW, quiz: [1, 2, 3, 4, 5, 6, 7, 8].map(mc) }).success).toBe(false);
  });
});

describe('publicLessonContent', () => {
  it('sends the open questions without their sample answers or points', () => {
    const view = publicLessonContent(lessonContentSchema.parse(NEW));
    expect(view.openQuestions).toEqual([{ question: NEW.openQuestions[0].question }]);
    expect(JSON.stringify(view)).not.toContain('scale without losing');
    expect(publicLessonContent(lessonContentSchema.parse(OLD)).openQuestions).toEqual([]);
  });
});

describe('checkOpenAnswerText', () => {
  const question = NEW.openQuestions[0];

  it('marks the points the answer covers and always returns the sample answer', () => {
    const result = checkOpenAnswerText('Vectors scale to any size without quality loss.', question);
    expect(result.points.map((p) => p.covered)).toEqual([true, false]);
    expect(result.coveredCount).toBe(1);
    expect(result.sampleAnswer).toBe(question.sampleAnswer);
  });

  it('covers nothing for an unrelated answer', () => {
    expect(checkOpenAnswerText('I like red colours.', question).coveredCount).toBe(0);
  });

  it('matches Georgian word endings through the shared stemming', () => {
    const ka = { sampleAnswer: '...', keyPoints: ['ვექტორული გრაფიკა არ კარგავს ხარისხს'] };
    expect(checkOpenAnswerText('ვექტორულ გრაფიკაში ხარისხი არ იკარგება', ka).points[0].covered).toBe(true);
  });
});
