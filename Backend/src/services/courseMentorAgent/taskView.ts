/**
 * Course Mentor Agent — what the browser may see of one practice task.
 * Exports: publicTask, TaskRow, TaskAnswerKey.
 * Kept apart from taskService.ts so lessonRunner.ts (session view) can use it
 * without importing taskService, which itself imports lessonRunner.
 */

export interface TaskAnswerKey { correctOption?: number; optionNotes?: string[]; modelAnswer: string; rubric: string[]; lastMistakes?: string[] }

export type TaskRow = { id: string; type: string; isHomework: boolean; difficulty: string; content: unknown; answerKey?: unknown; answer: string | null; attachment: string | null; score: number | null; feedback: string | null; submittedAt: Date | null; gradedAt: Date | null; topic?: string | null; isRemedial?: boolean };

// An explicit allow-list (never a spread of the DB row): the answer key
// (correct option, model answer, rubric) must stay on the server while the
// task is open, and so must the private attachment URL.
export function publicTask(t: TaskRow) {
  return {
    id: t.id,
    type: t.type,
    isHomework: t.isHomework,
    isRemedial: t.isRemedial ?? false,
    topic: t.topic ?? null,
    difficulty: t.difficulty,
    content: t.content,
    answer: t.answer,
    attachment: t.attachment ? true : null,
    score: t.score,
    feedback: t.feedback,
    submittedAt: t.submittedAt,
    gradedAt: t.gradedAt,
    review: quizReview(t),
  };
}

// After a QUIZ is answered it is locked (ALREADY_ANSWERED), so the browser may
// learn which option was right and mark it. Read from the stored key only, no
// AI call. Null for unanswered tasks and every non-quiz type.
function quizReview(t: TaskRow): { correctOption: number; chosenOption: number | null; correct: boolean } | null {
  if (t.type !== 'QUIZ' || !t.gradedAt || !t.answerKey) return null;
  const key = t.answerKey as TaskAnswerKey;
  if (key.correctOption === undefined) return null;
  const chosen = t.answer !== null && /^\d+$/.test(t.answer) ? Number(t.answer) : null;
  return { correctOption: key.correctOption, chosenOption: chosen, correct: chosen === key.correctOption };
}
