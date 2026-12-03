/**
 * Lesson flow - the arithmetic behind the progress header and the "next step" card (pure, no React, no local imports so it can be unit-tested).
 * Exports: LessonFlowLesson, LessonFlow, computeLessonFlow.
 */
export interface LessonFlowLesson {
  id: string;
  title: string;
  completed: boolean;
}

export interface LessonFlow {
  total: number;
  completedCount: number;
  /** 1-based position of the active lesson, 0 when there is none. */
  position: number;
  /** Whole-course progress in percent (0-100), from the lessons the learner has completed. */
  percent: number;
  next: LessonFlowLesson | null;
  /** Every lesson of the course is completed. */
  courseComplete: boolean;
}

export function computeLessonFlow(lessons: readonly LessonFlowLesson[], activeId: string | null): LessonFlow {
  const total = lessons.length;
  const completedCount = lessons.filter((lesson) => lesson.completed).length;
  const index = activeId ? lessons.findIndex((lesson) => lesson.id === activeId) : -1;
  return {
    total,
    completedCount,
    position: index >= 0 ? index + 1 : 0,
    percent: total === 0 ? 0 : Math.round((completedCount / total) * 100),
    next: index >= 0 && index + 1 < total ? lessons[index + 1] : null,
    courseComplete: total > 0 && completedCount === total,
  };
}
