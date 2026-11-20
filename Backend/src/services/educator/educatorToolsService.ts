/**
 * Educator Hub tools added 2026-11: complex task (კომპლექსური დავალება),
 * year / thematic plan, worksheet with answer key, and eschool-style journal
 * comments. Each returns structured data plus `markdown` for display, export
 * and the "My materials" library. Exports: generateComplexTask,
 * generateYearPlan, generateWorksheet, generateJournalComments,
 * clampComment, normalizeHours. Routes: routes/educatorHubTools.ts.
 *
 * Complex task structure follows the Georgian National Curriculum (2018–2024
 * new school model): task statement, target concepts, key questions,
 * sub-concepts/issues, supporting activities by stage, product and
 * assessment criteria shown to students before they start
 * (mes.gov.ge ESG 2018–2024; mastsavlebeli.ge/?p=27849).
 */
import { z } from 'zod';
import { callTextModel } from '../ai/aiAgentService';
import type { CurriculumProfile } from '../../config/curriculumProfiles';
import { EducatorAiError } from './educatorHubAiService';
import { languageDirective, type EducatorLanguage } from './educatorLanguage';

function parse<T extends z.ZodTypeAny>(raw: string, schema: T): z.infer<T> {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new EducatorAiError('Gemini returned malformed JSON.'); }
  const result = schema.safeParse(value);
  if (!result.success) throw new EducatorAiError('Gemini returned an unexpected response format.');
  return result.data;
}
const list = (items: string[]) => items.map(item => `- ${item}`).join('\n');
const profileLine = (profile: CurriculumProfile) => `${profile.name} (${profile.subject}; grading: ${profile.scale.label})`;

// ---- Complex task ----

export interface ComplexTaskInput {
  profile: CurriculumProfile; subject: string; grade: string; topic: string; issues?: string; outcomes?: string; product?: string; days?: number; language: EducatorLanguage;
  labels: Record<'task' | 'concepts' | 'keyQuestions' | 'subConcepts' | 'stages' | 'product' | 'criteria' | 'duration', string>;
}
const complexSchema = z.object({
  title: z.string().min(1),
  taskStatement: z.string().min(1),
  targetConcepts: z.array(z.string()).min(1),
  keyQuestions: z.array(z.string()).min(1),
  subConcepts: z.array(z.string()).min(1),
  stages: z.array(z.object({ stage: z.string(), activities: z.array(z.string()).min(1) })).min(2),
  product: z.string().min(1),
  criteria: z.array(z.string()).min(2),
});
export type ComplexTask = z.infer<typeof complexSchema> & { markdown: string };

export async function generateComplexTask(input: ComplexTaskInput): Promise<ComplexTask> {
  const prompt = `You are an experienced ${input.subject} teacher in ${profileLine(input.profile)} writing a COMPLEX TASK (კომპლექსური დავალება, as in Georgia's National Curriculum new school model) for grade ${input.grade}.
Topic: "${input.topic}".${input.issues ? `\nIssues / sub-topics to cover: "${input.issues}".` : ''}${input.outcomes ? `\nTarget outcomes / standard results: "${input.outcomes}".` : ''}${input.product ? `\nDesired student product: "${input.product}".` : ''}
Planned duration: about ${input.days ?? 5} lessons.
A complex task is a real-life, product-oriented task that makes students apply the target concepts. Produce:
- "title";
- "taskStatement": the task as students will read it (context, what to make, for whom, requirements), 80–180 words;
- "targetConcepts": 1–3 target concepts (სამიზნე ცნებები);
- "keyQuestions": 3–5 key questions (საკვანძო შეკითხვები) students answer through the task;
- "subConcepts": sub-concepts / issues (ქვეცნებები / საკითხები) the task practises;
- "stages": 3–4 stages (introducing the task and activating prior ideas; working through supporting activities; presenting the product; reflection), each with concrete supporting activities (მხარდამჭერი აქტივობები);
- "product": what each student or group hands in;
- "criteria": 4–6 assessment criteria written as observable statements, shared with students before they start.
${languageDirective(input.language)}
Respond with strict JSON only: {"title": string, "taskStatement": string, "targetConcepts": string[], "keyQuestions": string[], "subConcepts": string[], "stages": [{"stage": string, "activities": string[]}], "product": string, "criteria": string[]}`;
  const result = parse(await callTextModel(prompt, 0.5), complexSchema);
  const l = input.labels;
  const markdown = [
    `# ${result.title}`, `## ${l.task}`, result.taskStatement, `## ${l.concepts}`, list(result.targetConcepts),
    `## ${l.keyQuestions}`, list(result.keyQuestions), `## ${l.subConcepts}`, list(result.subConcepts),
    `## ${l.stages}`, result.stages.map((s, i) => `### ${i + 1}. ${s.stage}\n${list(s.activities)}`).join('\n\n'),
    `## ${l.product}`, result.product, `## ${l.criteria}`, list(result.criteria),
  ].join('\n\n');
  return { ...result, markdown };
}

// ---- Year / thematic plan ----

export interface YearPlanInput {
  profile: CurriculumProfile; subject: string; grade: string; weeks: number; hoursPerWeek: number; notes?: string; language: EducatorLanguage;
  labels: Record<'theme' | 'hours' | 'concepts' | 'outcomes' | 'tasks' | 'total', string>;
}
const themeSchema = z.object({ title: z.string().min(1), hours: z.coerce.number().min(0), concepts: z.array(z.string()).default([]), outcomes: z.array(z.string()).default([]), complexTasks: z.array(z.string()).default([]) });
const yearSchema = z.object({ title: z.string().min(1), themes: z.array(themeSchema).min(2).max(20) });
export type YearPlanTheme = z.infer<typeof themeSchema>;
export type YearPlan = { title: string; themes: YearPlanTheme[]; totalHours: number; markdown: string };

/** Makes the theme hours add up exactly to the school-year total (largest remainder). */
export function normalizeHours(themes: YearPlanTheme[], total: number): YearPlanTheme[] {
  const sum = themes.reduce((acc, t) => acc + Math.max(0, t.hours), 0);
  // Zero-hour themes must not gain weight unless the entire draft is zero.
  const raw = themes.map(t => (sum > 0 ? Math.max(0, t.hours) / sum : 1 / themes.length) * total);
  const floors = raw.map(Math.floor);
  let left = total - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - floors[i], i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (left <= 0) break; floors[i] += 1; left -= 1; }
  return themes.map((t, i) => ({ ...t, hours: floors[i] }));
}

export function yearPlanMarkdown(title: string, themes: YearPlanTheme[], labels: YearPlanInput['labels']): string {
  const cell = (items: string[]) => items.join('; ').replace(/\|/g, '/').replace(/\n/g, ' ');
  const total = themes.reduce((a, t) => a + t.hours, 0);
  return [
    `# ${title}`,
    `| # | ${labels.theme} | ${labels.hours} | ${labels.concepts} | ${labels.outcomes} | ${labels.tasks} |`,
    '|---|---|---|---|---|---|',
    ...themes.map((t, i) => `| ${i + 1} | ${t.title.replace(/\|/g, '/')} | ${t.hours} | ${cell(t.concepts)} | ${cell(t.outcomes)} | ${cell(t.complexTasks)} |`),
    `| | **${labels.total}** | **${total}** | | | |`,
  ].join('\n');
}

export async function generateYearPlan(input: YearPlanInput): Promise<YearPlan> {
  const total = input.weeks * input.hoursPerWeek;
  const prompt = `You are an experienced ${input.subject} teacher in ${profileLine(input.profile)} writing the school-year (thematic) plan for grade ${input.grade}.
School year: ${input.weeks} teaching weeks × ${input.hoursPerWeek} hours = ${total} hours.${input.notes ? `\nTeacher notes / required themes: "${input.notes}".` : ''}
Split the year into 5–10 themes in teaching order. For each theme: "title", "hours" (all hours together must equal ${total}), "concepts" (2–4 key concepts), "outcomes" (2–4 expected learning outcomes), "complexTasks" (1–2 complex tasks / summative products, one line each).
${languageDirective(input.language)}
Respond with strict JSON only: {"title": string, "themes": [{"title": string, "hours": number, "concepts": string[], "outcomes": string[], "complexTasks": string[]}]}`;
  const result = parse(await callTextModel(prompt, 0.4), yearSchema);
  const themes = normalizeHours(result.themes, total);
  return { title: result.title, themes, totalHours: total, markdown: yearPlanMarkdown(result.title, themes, input.labels) };
}

// ---- Worksheet ----

export const WORKSHEET_EXERCISES = ['FILL_BLANK', 'MATCHING', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'SHORT_ANSWER', 'ORDERING', 'OPEN'] as const;
const EXERCISE_LABEL: Record<(typeof WORKSHEET_EXERCISES)[number], string> = {
  FILL_BLANK: 'fill in the blanks', MATCHING: 'matching', MULTIPLE_CHOICE: 'multiple choice', TRUE_FALSE: 'true / false',
  SHORT_ANSWER: 'short answer', ORDERING: 'put in the right order', OPEN: 'open / creative question',
};
export interface WorksheetInput {
  profile: CurriculumProfile; subject: string; grade: string; topic: string; exerciseTypes: (typeof WORKSHEET_EXERCISES)[number][];
  count: number; difficulty: 'EASY' | 'MEDIUM' | 'HARD' | 'MIXED'; sourceText?: string; language: EducatorLanguage;
}
const worksheetSchema = z.object({ title: z.string().min(1), studentSheet: z.string().min(1), answerKey: z.string().min(1) });
export type Worksheet = z.infer<typeof worksheetSchema>;

export async function generateWorksheet(input: WorksheetInput): Promise<Worksheet> {
  const prompt = `You are an experienced ${input.subject} teacher in ${profileLine(input.profile)} making a printable worksheet for grade ${input.grade} on "${input.topic}".${input.sourceText ? `\nBase it on this material:\n${input.sourceText.slice(0, 8000)}` : ''}
Exercise types: ${input.exerciseTypes.map(t => EXERCISE_LABEL[t]).join(', ')}. Exactly ${input.count} numbered exercises in total, difficulty: ${input.difficulty.toLowerCase()}.
"studentSheet": Markdown for students — a name/date line, short instructions per exercise block, and visible answer space (underscores or empty lines). No answers on this sheet.
"answerKey": Markdown for the teacher — the answer to every exercise by number, with one-line explanations for anything non-obvious.
Formatting rules (the sheet is printed and exported to Word, which cannot render LaTeX):
- Never use LaTeX or \\( \\) / $ math. Write fractions as 2/5, powers as x², roots as √, multiplication as ×, division as :.
- Matching exercises: number the left column (1, 2, 3...) and letter the right column (ა, ბ, გ... or A, B, C... in the output language) in SHUFFLED order so the answers are not on the same row; the student fills an empty line 1–__, 2–__ (never show real pairs as an example).
- Multiple choice: options labelled with letters, exactly one correct, plausible distractors.
- Use grammatically correct, natural imperative instructions for students.
${languageDirective(input.language)}
Respond with strict JSON only: {"title": string, "studentSheet": string, "answerKey": string}`;
  const draft = parse(await callTextModel(prompt, 0.5), worksheetSchema);
  return reviewWorksheet(draft, input);
}

// Second pass: a cold-temperature proofread. Live tests showed the first
// draft can repeat an option, leave matching columns in order or misuse a
// subject term; a reviewer pass fixes these. If the review fails, keep the
// draft rather than losing the teacher's generation.
async function reviewWorksheet(draft: z.infer<typeof worksheetSchema>, input: WorksheetInput) {
  const prompt = `You are a meticulous ${input.subject} teacher proofreading a grade ${input.grade} worksheet and its answer key before printing.
Fix every problem you find, otherwise keep the content:
- each answer in the key must be mathematically/factually correct and match the exercise on the student sheet;
- multiple choice: options must all be different, exactly one correct;
- matching: the right column must be shuffled (no item paired with the option on its own row); the student sheet must show an empty answer line such as 1–__, 2–__, never real pairs as a "format example";
- correct subject terminology and grammar in ${input.language === 'ka' ? 'Georgian (e.g. მრიცხველი / მნიშვნელი for numerator / denominator)' : 'the output language'};
- no LaTeX; no answers on the student sheet; keep exactly ${input.count} exercises.
${languageDirective(input.language)}
Worksheet JSON:
${JSON.stringify(draft)}
Respond with the corrected worksheet as strict JSON only: {"title": string, "studentSheet": string, "answerKey": string}`;
  try {
    return parse(await callTextModel(prompt, 0.1), worksheetSchema);
  } catch {
    return draft;
  }
}

// ---- eschool journal comments ----

export const JOURNAL_COMMENT_MAX = 300;

/** Trims to the last full sentence (or word) within the eschool limit. */
export function clampComment(text: string, max = JOURNAL_COMMENT_MAX): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const sentence = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (sentence > max * 0.5) return cut.slice(0, sentence + 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${cut.slice(0, lastSpace > 0 ? lastSpace : Math.max(0, max - 1)).replace(/[,;:\s]+$/, '')}…`;
}

export interface JournalInput {
  profile: CurriculumProfile; subject?: string; assignment?: string; tone: 'WARM' | 'NEUTRAL' | 'FORMAL';
  students: { name: string; score?: string; note?: string }[]; language: EducatorLanguage;
}
const journalSchema = z.object({ comments: z.array(z.object({ name: z.string(), comment: z.string().min(1) })).min(1) });

export async function generateJournalComments(input: JournalInput): Promise<{ name: string; comment: string }[]> {
  const rows = input.students.map((s, i) => `${i + 1}. ${s.name}${s.score ? ` — score ${s.score}` : ''}${s.note ? ` — teacher note: ${s.note}` : ''}`).join('\n');
  const prompt = `You are a teacher in ${input.profile.name} writing short comments for the school electronic journal (e.g. eschool.ge) — one per student, ready to paste.
${input.subject ? `Subject: ${input.subject}. ` : ''}${input.assignment ? `Assignment: "${input.assignment}". ` : ''}Grading scale: ${input.profile.scale.label}.
Tone: ${input.tone === 'WARM' ? 'warm and encouraging' : input.tone === 'FORMAL' ? 'formal and concise' : 'neutral and clear'}.
Rules for EVERY comment: at most ${JOURNAL_COMMENT_MAX} characters; address the parent/student naturally; mention one concrete strength and one concrete next step based on the score and note; no grades invented beyond the given score; no emojis; no student name repeated more than once.
Students:
${rows}
${languageDirective(input.language)}
Respond with strict JSON only: {"comments": [{"name": string, "comment": string}]} in the same order as the list.`;
  const result = parse(await callTextModel(prompt, 0.5), journalSchema);
  // Never assign another student's feedback when the model omits or renames a
  // row. Consume each match once, including students with identical names.
  if (result.comments.length !== input.students.length) throw new EducatorAiError('AI returned incomplete student comments. Please try again.');
  const remaining = [...result.comments];
  return input.students.map(s => {
    const index = remaining.findIndex(c => c.name.trim() === s.name.trim());
    if (index < 0 || !remaining[index].comment.trim()) throw new EducatorAiError('AI returned mismatched student comments. Please try again.');
    const [row] = remaining.splice(index, 1);
    return { name: s.name, comment: clampComment(row.comment) };
  });
}
