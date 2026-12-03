// Quiz explanations come from the database, never from a new AI call: the mentor's QUIZ card is
// marked from the stored answer key once answered, and Lego Aia lesson quizzes keep one stored note
// per option. Pure tests: no database, no model.
import { publicTask } from '../taskView';
import { lessonContentSchema, quizAnswerKey } from '../../personalCourses/types';

const row = (over: Partial<Parameters<typeof publicTask>[0]> = {}) => ({
  id: 't1', type: 'QUIZ', isHomework: false, difficulty: 'easy', content: { title: 'Q', instructions: 'Pick one', options: ['a', 'b', 'c', 'd'] },
  answerKey: { correctOption: 2, optionNotes: ['no a', 'no b', 'yes c', 'no d'], modelAnswer: 'because c', rubric: ['x'] },
  answer: null as string | null, attachment: null, score: null as number | null, feedback: null as string | null,
  submittedAt: null as Date | null, gradedAt: null as Date | null, ...over,
});

describe('publicTask quiz review (mentor tasks)', () => {
  it('an open quiz reveals nothing of the key', () => {
    const view = publicTask(row());
    expect(view.review).toBeNull();
    expect(JSON.stringify(view)).not.toContain('because c');
    expect(JSON.stringify(view)).not.toContain('optionNotes');
  });

  it('an answered quiz marks the right and the chosen option, wrong and right answers alike', () => {
    const graded = { gradedAt: new Date(), submittedAt: new Date() };
    expect(publicTask(row({ ...graded, answer: '0', score: 0 })).review).toEqual({ correctOption: 2, chosenOption: 0, correct: false });
    expect(publicTask(row({ ...graded, answer: '2', score: 100 })).review).toEqual({ correctOption: 2, chosenOption: 2, correct: true });
  });

  it('non-quiz tasks and quizzes without a stored correct option get no review', () => {
    const graded = { gradedAt: new Date(), answer: 'text' };
    expect(publicTask(row({ ...graded, type: 'ESSAY' })).review).toBeNull();
    expect(publicTask(row({ ...graded, answerKey: { modelAnswer: 'm', rubric: ['r'] } })).review).toBeNull();
  });
});

describe('Lego Aia lesson quiz option notes', () => {
  const lesson = (notes: string[] | undefined) => ({
    explanation: 'EXPLANATION '.repeat(10), keyPoints: ['point'],
    practice: { title: 'Do it', instructions: 'Build a small screen step by step.', deliverable: 'a screen' },
    quiz: [{ question: 'Q1?', options: ['a', 'b', 'c'], correctIndex: 1, explanation: 'because b', optionNotes: notes }, { question: 'Q2?', options: ['a', 'b'], correctIndex: 0, explanation: 'because a' }],
  });

  it('keeps one note per option in the server-side key', () => {
    const parsed = lessonContentSchema.parse(lesson(['a is too broad', 'b fits', 'c is off topic']));
    expect(quizAnswerKey(parsed)[0]).toEqual({ correctIndex: 1, explanation: 'because b', optionNotes: ['a is too broad', 'b fits', 'c is off topic'] });
  });

  it('drops a note list that does not match the options one-to-one (it would describe the wrong option)', () => {
    const parsed = lessonContentSchema.parse(lesson(['only one note']));
    expect(quizAnswerKey(parsed)[0].optionNotes).toBeUndefined();
  });

  it('older lessons without notes still parse', () => {
    expect(quizAnswerKey(lessonContentSchema.parse(lesson(undefined)))[1]).toEqual({ correctIndex: 0, explanation: 'because a', optionNotes: undefined });
  });
});
