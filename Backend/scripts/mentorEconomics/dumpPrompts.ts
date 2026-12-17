// Renders every Course Mentor prompt with a realistic Georgian lesson context and dumps them as JSON (token-counted later with tiktoken).
import * as fs from 'fs';
import * as path from 'path';
import * as P from '../../src/services/courseMentorAgent/prompts/tutorPrompts';

const ka = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../Frontend/public/locales/ka/courseMentor.json'), 'utf8'));
const strings: string[] = [];
(function walk(o: unknown) { if (typeof o === 'string') { if (o.length > 40) strings.push(o); } else if (o && typeof o === 'object') Object.values(o).forEach(walk); })(ka);
const prose = strings.join(' ').repeat(6);
const slice = (n: number, off = 0) => prose.slice(off, off + n);

const ctx: P.LessonContext = {
  courseTitle: 'ბუღალტრული აღრიცხვის საფუძვლები', audience: 'მე-10 კლასის მოსწავლეები, საწყისი დონე', goals: 'მოსწავლემ შეძლოს მარტივი საოპერაციო ჟურნალის წარმოება',
  teacherInstructions: slice(120, 10), lessonNumber: 7, lessonCount: 24, kind: 'LESSON', title: 'დებეტი და კრედიტი: ორმაგი ჩანაწერი',
  summary: slice(260, 300), objectives: [slice(90, 600), slice(90, 700), slice(90, 800)], topics: ['დებეტი', 'კრედიტი', 'ორმაგი ჩანაწერი', 'ბალანსი'],
  flow: [{ step: slice(40, 900), minutes: 10 }, { step: slice(40, 950), minutes: 15 }, { step: slice(40, 1000), minutes: 15 }, { step: slice(40, 1050), minutes: 5 }],
  realWorldExample: slice(220, 1100), practiceIdeas: [{ type: 'QUIZ', description: slice(110, 1300), difficulty: 'easy' }, { type: 'SHORT_ANSWER', description: slice(110, 1400), difficulty: 'medium' }, { type: 'PROBLEM', description: slice(110, 1500), difficulty: 'medium' }],
  homework: { description: slice(180, 1600), deliverable: slice(70, 1800) },
  sources: [0, 1, 2, 3].map((i) => ({ heading: slice(30, 2000 + i * 40), text: slice(1500, 3000 + i * 1500) })),   // 4 chunks at the 1500-char cap (SOURCE_CHARS)
  studentStruggles: [slice(80, 9000), slice(80, 9100)], taskTypes: [], locale: 'ka',
};
const emptyCtx: P.LessonContext = { ...ctx, courseTitle: '', audience: '', goals: '', teacherInstructions: null, title: '', summary: '', objectives: [], topics: [], flow: [], realWorldExample: '', practiceIdeas: [], homework: { description: '', deliverable: '' }, sources: [], studentStruggles: [] };

const out: Record<string, string> = {
  tutor_system: P.buildTutorSystemPrompt(ctx),
  tutor_system_escalated: P.buildTutorSystemPrompt({ ...ctx, sources: ctx.sources.slice(0, 2) }),
  opening: P.OPENING_INSTRUCTION,
  tasks_practice: P.buildTaskGenerationPrompt(ctx, { count: 4, homework: false, difficulty: 'medium', recentMistakes: [slice(60, 9500)] }),
  tasks_homework: P.buildTaskGenerationPrompt(ctx, { count: 2, homework: true, difficulty: 'medium', recentMistakes: [] }),
  test10: P.buildLessonTestPrompt(ctx, [slice(60, 9500)]),
  theory: P.buildTheoryPrompt(ctx),
  remedial: P.buildRemedialPrompt(ctx, { topic: 'დებეტი', count: 3, difficulty: 'easy', mistakes: [{ question: slice(120, 9700), chosen: slice(50, 9800), note: slice(80, 9900) }, { question: slice(120, 9700), chosen: slice(50, 9800), note: slice(80, 9900) }] }),
  grading_short: P.buildGradingPrompt({ locale: 'ka', lessonTitle: ctx.title, objectives: ctx.objectives, taskType: 'SHORT_ANSWER', title: slice(60, 4000), instructions: slice(260, 4100), modelAnswer: slice(300, 4400), rubric: [slice(80, 4700), slice(80, 4800), slice(80, 4900)], answer: slice(600, 5000) }),
  grading_long: P.buildGradingPrompt({ locale: 'ka', lessonTitle: ctx.title, objectives: ctx.objectives, taskType: 'PROJECT', title: slice(60, 4000), instructions: slice(400, 4100), modelAnswer: slice(600, 4400), rubric: [slice(80, 4700), slice(80, 4800), slice(80, 4900), slice(80, 5000)], answer: slice(3500, 5100) }),
  eval: P.buildEvaluationPrompt({ locale: 'ka', lessonTitle: ctx.title, objectives: ctx.objectives, chatExcerpt: Array.from({ length: 30 }, (_, i) => `${i % 2 ? 'MENTOR' : 'STUDENT'}: ${slice(i % 2 ? 600 : 140, 100 * i)}`).join('\n'), taskResults: Array.from({ length: 6 }, (_, i) => ({ title: slice(50, 200 * i), type: 'QUIZ', score: 70, mistakes: [slice(60, 300 * i)] })) }),
  // empty-context renders = the fixed English template, to split template vs Georgian data
  tutor_system_empty: P.buildTutorSystemPrompt(emptyCtx),
  tasks_practice_empty: P.buildTaskGenerationPrompt(emptyCtx, { count: 4, homework: false, difficulty: 'medium', recentMistakes: [] }),
  test10_empty: P.buildLessonTestPrompt(emptyCtx, []),
  theory_empty: P.buildTheoryPrompt(emptyCtx),
  remedial_empty: P.buildRemedialPrompt(emptyCtx, { topic: '', count: 3, difficulty: 'easy', mistakes: [] }),
  // typical one-line student message and mentor reply (Georgian, <=180 words ~ 900-1100 chars)
  student_msg: slice(140, 12000), mentor_reply: slice(900, 12200),
};
fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1), 'utf8');
console.log('dumped', Object.keys(out).length);
