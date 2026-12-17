// The ADVANCED level changes the course itself through a TRUSTED rule (outside the learner's data fences), so a learner whose free
// diagnostic found no gaps gets a deepening program, not a review of the basics.
import { levelRule, lessonPrompt, modulePrompt, outlinePrompt } from '../prompts';

const brief = (experienceLevel: string) => ({ goal: 'Python', experienceLevel, experienceNote: 'No gaps found.', language: 'ka', daysLeft: null, deadlineNote: null });
const outsideFences = (prompt: string) => prompt.replace(/<(\w+)>[\s\S]*?<\/\1>/g, '');

describe('levelRule - an advanced learner gets depth', () => {
  it('only ADVANCED has a rule, and it asks for modern technologies and real projects instead of basics', () => {
    expect(levelRule('ADVANCED')).toMatch(/do not teach or review the basics/);
    expect(levelRule('ADVANCED')).toMatch(/modern technologies/);
    for (const level of ['NONE', 'BASIC', 'INTERMEDIATE', 'anything']) expect(levelRule(level)).toBe('');
  });

  it('syllabus, added module and lesson prompts carry the rule outside every data fence', () => {
    const lesson = { ...brief('ADVANCED'), courseTitle: 'C', moduleTitle: 'M', lessonTitle: 'L', objective: 'O', lessonNumber: 1, lessonCount: 6 };
    const prompts = [
      outlinePrompt(brief('ADVANCED'), [], 6),
      modulePrompt(brief('ADVANCED'), { title: 'C', summary: null, modules: [] }, 'Topic', [], 3),
      lessonPrompt(lesson, []),
    ];
    for (const prompt of prompts) expect(outsideFences(prompt)).toContain(levelRule('ADVANCED'));
  });

  it('a beginner course prompt has no advanced rule', () => {
    expect(outlinePrompt(brief('BASIC'), [], 6)).not.toContain('The learner is ADVANCED');
  });
});
