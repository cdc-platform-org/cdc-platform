/**
 * Flagship "Startup English" course - turns curriculum data into the text the database holds:
 * the lesson notes the learner reads (Markdown, Georgian and English; no tables - the site renderer has no GFM),
 * the AI teacher's lesson plan, the knowledge-hub document of each source and the quiz bank of each module.
 */
import type { CourseSource, CurriculumLesson, CurriculumModule } from './types';
import { sourceByKey } from './sources';

export function sourcesOf(lesson: CurriculumLesson): CourseSource[] {
  return lesson.sources.map((key) => {
    const source = sourceByKey.get(key);
    if (!source) throw new Error(`Lesson ${lesson.slug} names an unknown source "${key}".`);
    return source;
  });
}

const stamp = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const segmentUrl = (url: string, start: number) => `${url}${url.includes('?') ? '&' : '?'}t=${start}s`;

function materialLines(sources: CourseSource[]): string[] {
  return sources.flatMap((s) => [
    `- [${s.title}](${s.url})${s.licence ? ` (${s.licence})` : ''} - ${s.note}`,
    ...(s.segments ?? []).map((seg) => `  - [${stamp(seg.start)} ${seg.label}](${segmentUrl(s.url!, seg.start)})`),
  ]);
}

/** The lesson notes. `usable` = the sources that passed the link check (a broken link is never shown). */
export function lessonNotes(lesson: CurriculumLesson, lang: 'ka' | 'en', usable: CourseSource[]): string {
  const ka = lang === 'ka';
  return [
    `## ${ka ? lesson.titleKa : lesson.titleEn}`,
    '',
    `**${ka ? 'სასწავლო მიზანი' : 'Learning goal'}:** ${ka ? lesson.goalKa : lesson.goalEn}`,
    '',
    `**${ka ? 'პრაქტიკული შედეგი' : 'Practical outcome'}:** ${ka ? lesson.outcomeKa : lesson.outcomeEn}`,
    '',
    `### ${ka ? 'Investor-grade Business English: საკვანძო ფრაზები' : 'Investor-grade Business English: key phrases'}`,
    ...lesson.phrases.map((p) => `- ${p}`),
    '',
    `### ${ka ? 'როგორ არ ვთქვათ → როგორ ვთქვათ უკეთ' : 'Weak → stronger'}`,
    ...lesson.antiPatterns.flatMap((a) => [`- ❌ *${a.weak}*`, `  - ✅ **${a.strong}**`, `  - ${ka ? a.whyKa : a.whyEn}`]),
    '',
    `### ${ka ? 'წყაროები და მასალები' : 'Sources and materials'}`,
    ...materialLines(usable),
    '',
    `### ${ka ? 'პრაქტიკული დავალება (მოკლე ღია პასუხი)' : 'Practical task (short open answer)'}`,
    ka ? lesson.taskKa : lesson.taskEn,
    '',
    `*${ka ? 'მაგალითების კომპანიები და ციფრები საილუსტრაციოა.' : 'Example companies and figures are illustrative.'}*`,
  ].join('\n');
}

/** MentorLesson.plan: what the AI teacher, the self-check quiz and the voice practice read. */
export function lessonPlan(module: CurriculumModule, lesson: CurriculumLesson, usable: CourseSource[]) {
  return {
    seedKey: lesson.slug,
    moduleSlug: module.slug,
    summary: lesson.goalEn,
    flow: [
      { step: 'Key phrases and weak-to-strong rewrites', minutes: 8 },
      { step: 'Example from the sources', minutes: 7 },
      { step: 'Learner speaks or writes; three-part feedback', minutes: 10 },
      { step: 'Quiz and short open task', minutes: 5 },
    ],
    realWorldExample: lesson.antiPatterns[0] ? `Weak: "${lesson.antiPatterns[0].weak}" Stronger: "${lesson.antiPatterns[0].strong}"` : lesson.goalEn,
    practiceIdeas: [
      { type: 'QUIZ', description: lesson.quiz[0].q, difficulty: 'easy' },
      { type: 'SHORT_ANSWER', description: lesson.taskEn, difficulty: 'medium' },
    ],
    homework: { description: lesson.taskEn, deliverable: lesson.outcomeEn },
    sourceHeadings: usable.map((s) => s.title),
    selfCheck: { quiz: lesson.quiz, taskKa: lesson.taskKa, taskEn: lesson.taskEn },
    voice: { ...lesson.voice, phrases: lesson.phrases },
  };
}

/** The knowledge-hub document (and the AI teacher's source text) of one source. Starts with the citation. */
export function sourceDocumentText(source: CourseSource, lessons: CurriculumLesson[]): string {
  const used = lessons.filter((l) => l.sources.includes(source.key));
  return [
    `# ${source.title}`,
    '',
    `Cite as: ${source.title} - ${source.url}${source.licence ? ` (${source.licence})` : ''}`,
    '',
    source.note,
    ...(source.segments ? ['', 'Fragments:', ...source.segments.map((s) => `- ${stamp(s.start)} ${s.label}: ${segmentUrl(source.url!, s.start)}`)] : []),
    '',
    '## Business English practised with this source',
    ...used.flatMap((l) => [`### ${l.titleEn}`, ...l.phrases.map((p) => `- ${p}`), ...l.antiPatterns.map((a) => `- Weak: "${a.weak}" -> Stronger: "${a.strong}"`)]),
  ].join('\n');
}

/** The quiz bank of one module as a source of its own (internal: no URL). */
export function quizBank(module: CurriculumModule): { source: CourseSource; text: string } {
  const source: CourseSource = {
    key: `quiz-${module.slug}`, moduleSlug: module.slug, sourceType: 'quiz_bank', url: null,
    title: `Quiz and investor-question bank: ${module.titleEn}`,
    note: 'CDC question bank for this module.',
  };
  const text = [
    `# ${source.title}`,
    '',
    ...module.lessons.flatMap((l) => [
      `## ${l.titleEn}`,
      ...l.quiz.map((q) => `- ${q.q} Answer: ${q.options[q.answer]} (${q.whyEn})`),
      `- Open task: ${l.taskEn}`,
    ]),
  ].join('\n');
  return { source, text };
}
