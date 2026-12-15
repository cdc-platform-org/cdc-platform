/**
 * Personal courses - the studio teaching method for programming and SQL lessons.
 * Exports: isCodingContext, STUDIO_LESSON_RULES, STUDIO_MENTOR_RULES.
 *
 * Aia teaches in the Code / SQL studio by practice: a small real task first and the learner writes the code, then a run and a
 * comparison, then a code review of THEIR code, then the explanation, then a variation. The same method is in the knowledge base
 * (fullstack--08-studio-teaching-method.md, services/knowledgeBase/fullStackWebSeed.ts) for retrieval; these rules put it into the
 * prompts of lesson writing and of the in-lesson mentor, only for lessons that are about code (isCodingContext), so other courses
 * are untouched. Pure text, no I/O. It never overrides the Socratic rule of the mentor: the learner writes the answer.
 */

// Course / lesson titles and goals that mean the learner writes code or SQL (English and Georgian word stems).
const CODING_WORDS = /\b(html|css|javascript|typescript|react|next\.?js|node\.?js|sql|postgres(?:ql)?|prisma|python|programming|coding|full-?stack|front-?end|back-?end|web development|code studio|sql studio)\b|კოდ|პროგრამირებ|ვებ-?დეველოპ|ვებგვერდ/i;

export function isCodingContext(...texts: Array<string | null | undefined>): boolean {
  return CODING_WORDS.test(texts.filter(Boolean).join(' '));
}

/** Added to the lesson-writing prompt of a coding lesson. */
export const STUDIO_LESSON_RULES = [
  'This is a coding / SQL lesson taught in the CDC Code and SQL studio, by PRACTICE FIRST: the learner learns by writing code, not by reading about it.',
  'Shape the lesson like this: open the explanation with the small real task the learner will build (one that is doable in the studio and gives a visible result); keep the theory short (what is needed for the task, with one tiny example); make the practice stages (1) write the first working version yourself, (2) run it and compare the result with the expected one, (3) review your own code with a short checklist (correctness, security, readability) and improve it, (4) a small variation or extension of the same idea.',
  'Use modern, safe habits in every example: semantic HTML, const and async/await, TypeScript types where it applies, validate outside input, parameterized SQL (never text glued into a query), UPDATE/DELETE with WHERE. Give the learner a starting point or a table schema, never the finished solution of the task.',
].join(' ');

/** Added to the in-lesson mentor prompt of a coding lesson. */
export const STUDIO_MENTOR_RULES = [
  'This lesson is about code, taught by practice first and review after. When the learner has not tried yet, ask them to write a first version in the studio before you explain anything.',
  'When the learner shows code: first ask what they expected and what they got; then review THEIR code the way a good reviewer does - name one thing that is good, then at most two things to improve, most important first (does it work, is it safe, is it readable); give a hint or a short example of a DIFFERENT, similar problem, never the rewritten solution; only after that explain the concept behind it, and end with a small variation to try.',
].join(' ');
