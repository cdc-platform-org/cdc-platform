/**
 * Personal courses ("Lego Aia") - public surface of the service folder, used by routes/personalCourses.ts.
 *   plan.ts / priority.ts   - what the trial or pass allows; Aia's deterministic priority advice, locks and the daily next step
 *   knowledge.ts            - RAG over the platform knowledge base (read-only use of services/aiaKnowledge)
 *   generation.ts / prompts.ts / types.ts - the two AI jobs (syllabus, lesson content), their prompts and validating schemas
 *   board.ts                - reading: board, one course, advice for a new goal
 *   courseService.ts        - writing: build a course, change priority, archive
 *   moduleService.ts        - add one AI-written module to a course the learner already has
 *   lessonService.ts        - one lesson: open (generate), quiz, done
 *   mentorService.ts / contextWindow.ts - the in-lesson AI mentor and its sliding window
 * Elsewhere: Backend/prisma/schema.prisma (PersonalCourse*), config/aiCostBudget.ts and courseMentorAgent/aiCostLedger.ts (the token ledger).
 */
export { PersonalCourseError } from './types';
export { adviseNewCourse, getBoard, getCourseDetail } from './board';
export { archiveCourse, createCourse, setPriority } from './courseService';
export { addModule } from './moduleService';
export { checkOpenAnswer, getLesson, openLesson, setLessonCompleted, submitQuiz } from './lessonService';
export { sendMentorMessage } from './mentorService';
export { submitCode } from './codeSubmission';
