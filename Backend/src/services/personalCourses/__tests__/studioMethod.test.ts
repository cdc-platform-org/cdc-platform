// The studio teaching method reaches the lesson-writing and mentor prompts of coding lessons only, and never weakens the Socratic rule.
import { lessonPrompt, mentorSystemPrompt, MentorContext } from '../prompts';
import { STUDIO_LESSON_RULES, STUDIO_MENTOR_RULES, isCodingContext } from '../studioMethod';

const brief = { courseTitle: 'Full-Stack Web Development', moduleTitle: 'React', lessonTitle: 'State and forms', objective: 'Build a form', lessonNumber: 1, lessonCount: 5, goal: 'become a web developer', language: 'ka', experienceLevel: 'BASIC', experienceNote: null, daysLeft: null } as unknown as Parameters<typeof lessonPrompt>[0];
const mentor = (over: Partial<MentorContext> = {}): MentorContext => ({ courseTitle: 'Full-Stack Web Development', goal: 'web developer', experienceLevel: 'BASIC', daysLeft: null, language: 'ka', lessonTitle: 'SQL JOIN', objective: 'join two tables', explanation: 'text', practiceInstructions: 'task', lessonNumber: 1, lessonCount: 5, completedLessons: 0, recentScores: [], chatSummary: null, ...over });

describe('isCodingContext', () => {
  it('recognises code and SQL topics in English and Georgian', () => {
    for (const text of ['Full-Stack Web Development', 'SQL basics', 'TypeScript for beginners', 'პროგრამირების საფუძვლები', 'ვებ-დეველოპმენტი', 'Learn Python']) expect(isCodingContext(text)).toBe(true);
  });
  it('leaves other courses alone', () => {
    for (const text of ['Business English for Startups', 'გრაფიკული დიზაინი', 'Excel formulas', null, undefined]) expect(isCodingContext(text)).toBe(false);
  });
});

describe('prompts', () => {
  it('a coding lesson gets the practice-first rules, a language lesson does not', () => {
    expect(lessonPrompt(brief, [])).toContain(STUDIO_LESSON_RULES);
    expect(lessonPrompt({ ...brief, courseTitle: 'Business English', moduleTitle: 'Pitch', lessonTitle: 'Hook', goal: 'pitch my startup' } as typeof brief, [])).not.toContain('PRACTICE FIRST');
  });

  it('the coding mentor reviews the learner\'s code and still never writes the finished answer', () => {
    const prompt = mentorSystemPrompt(mentor());
    expect(prompt).toContain(STUDIO_MENTOR_RULES);
    expect(prompt).toContain('NEVER give the finished answer');
    expect(prompt).toMatch(/never the rewritten solution/);
    expect(mentorSystemPrompt(mentor({ courseTitle: 'Business English', goal: 'pitch', lessonTitle: 'Hook', objective: 'open a pitch' }))).not.toContain(STUDIO_MENTOR_RULES);
  });
});
