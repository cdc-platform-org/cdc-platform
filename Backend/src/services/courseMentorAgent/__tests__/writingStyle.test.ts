/**
 * Course mentor writing quality: every prompt that writes learner- or teacher-facing text carries the clean-Markdown rules,
 * and a Georgian ("ka") course also gets the Georgian style rules (natural literary Georgian, no calques, `HTML`-ის suffixes).
 * Pure prompt builders: no database, no network, no model. The rules themselves live in prompts/writingStyle.ts.
 */
import {
  LessonContext,
  buildEvaluationPrompt,
  buildGradingPrompt,
  buildLessonTestPrompt,
  buildRemedialPrompt,
  buildTaskGenerationPrompt,
  buildTheoryPrompt,
  buildTutorSystemPrompt,
} from '../prompts/tutorPrompts';
import { buildCurriculumPrompt, buildModuleLessonsPrompt } from '../prompts/plannerPrompts';
import { writingRules } from '../prompts/writingStyle';
import type { CourseBrief } from '../types';

const GEORGIAN = 'GEORGIAN LANGUAGE QUALITY';
const MARKDOWN = 'WRITING QUALITY';

function lessonContext(locale: string): LessonContext {
  return {
    courseTitle: 'Web basics',
    audience: 'adults',
    goals: 'build a page',
    teacherInstructions: null,
    lessonNumber: 1,
    lessonCount: 8,
    kind: 'LESSON',
    title: 'HTML document',
    summary: 'doctype, head, body',
    objectives: ['write a valid HTML page'],
    topics: ['doctype'],
    flow: [{ step: 'explain', minutes: 10 }],
    realWorldExample: 'a landing page',
    practiceIdeas: [{ type: 'SHORT_ANSWER', description: 'name the parts', difficulty: 'easy' }],
    homework: { description: 'build a page', deliverable: 'an HTML file' },
    sources: [],
    studentStruggles: [],
    taskTypes: [],
    locale,
  };
}

function allPrompts(locale: string): Record<string, string> {
  const ctx = lessonContext(locale);
  return {
    tutor: buildTutorSystemPrompt(ctx),
    tasks: buildTaskGenerationPrompt(ctx, { count: 3, homework: false, difficulty: 'easy', recentMistakes: [] }),
    homework: buildTaskGenerationPrompt(ctx, { count: 1, homework: true, difficulty: 'medium', recentMistakes: [] }),
    test: buildLessonTestPrompt(ctx, []),
    theory: buildTheoryPrompt(ctx),
    remedial: buildRemedialPrompt(ctx, { topic: 'doctype', count: 2, difficulty: 'easy', mistakes: [] }),
    grading: buildGradingPrompt({ locale, lessonTitle: 'HTML', objectives: ['x'], taskType: 'SHORT_ANSWER', title: 't', instructions: 'i', modelAnswer: 'm', rubric: ['r'], answer: 'a' }),
    evaluation: buildEvaluationPrompt({ locale, lessonTitle: 'HTML', objectives: ['x'], chatExcerpt: 'hi', taskResults: [] }),
  };
}

describe('writing-quality rules in course mentor prompts', () => {
  it.each(Object.entries(allPrompts('ka')))('Georgian %s prompt has the Georgian style and Markdown rules', (_name, prompt) => {
    expect(prompt).toContain(GEORGIAN);
    expect(prompt).toContain('სუფთა, გამართული, ბუნებრივი ქართული');
    expect(prompt).toContain('`HTML`-ის');
    expect(prompt).toContain('`<!DOCTYPE html>`-ით');
    expect(prompt).toContain(MARKDOWN);
    expect(prompt).toContain('Close every fence');
  });

  it.each(Object.entries(allPrompts('en')))('English %s prompt keeps the Markdown rules but not the Georgian ones', (_name, prompt) => {
    expect(prompt).toContain(MARKDOWN);
    expect(prompt).not.toContain(GEORGIAN);
  });

  it('the curriculum and lesson-plan prompts (lesson titles, homework) carry the rules too', () => {
    const brief = (teachingLocale: string): CourseBrief => ({ title: 'T', audience: 'a', goals: 'g', instructions: null, teachingLocale, minutesPerLesson: 30, taskTypes: [], totalLessons: 8, startDate: '2026-01-01', endDate: '2026-02-01' });
    const module = { moduleNumber: 1, moduleCount: 1, title: 'M', summary: 's', skills: [], previousModules: [], nextModule: null, firstLessonNumber: 1, lessonCount: 1, moduleLessonTotal: 1, alreadyPlanned: [], excerpts: [] };
    for (const prompt of [buildCurriculumPrompt(brief('ka'), []), buildModuleLessonsPrompt(brief('ka'), module)]) {
      expect(prompt).toContain(GEORGIAN);
      expect(prompt).toContain('One-line fields');
    }
    expect(buildModuleLessonsPrompt(brief('de'), module)).not.toContain(GEORGIAN);
  });

  it('reuses the Book Studio calque lexicon instead of a second copy', () => {
    expect(writingRules('ka', 'markdown')).toContain('"აქვს ადგილი"');
  });

  it('tells JSON prompts how line breaks and one-line fields must look', () => {
    const json = writingRules('ka', 'json');
    expect(json).toContain('the JSON escape \\n; never escape it twice');
    expect(json).toContain('One-line fields (title, options, optionNotes');
    expect(writingRules('ka', 'markdown')).not.toContain('JSON escape');
  });

  it('keeps topics plain: they are matching keys, so no backticks are asked for there', () => {
    expect(writingRules('ka', 'json')).toContain('"topic" / "topics" are matching keys');
  });

  it('falls back to the Georgian rules for an unknown locale, like languageName() does', () => {
    expect(writingRules('xx', 'markdown')).toContain(GEORGIAN);
  });

  it('puts the rules after the untrusted-data fences, never inside one', () => {
    const tutor = buildTutorSystemPrompt({ ...lessonContext('ka'), sources: [{ heading: 'h', text: 'doc' }] });
    expect(tutor.indexOf(GEORGIAN)).toBeGreaterThan(tutor.lastIndexOf('</source>'));
  });
});
