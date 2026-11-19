/**
 * Educator Hub — essay / writing assignments shaped by a country curriculum
 * profile (config/curriculumProfiles). Assignment types:
 *   SINGLE        one given topic or work
 *   CHOICE        teacher lists 2–5 works/topics, the student writes on ONE
 *   COMPARATIVE   compare two works / themes
 *   ARGUMENTATIVE a problem statement argued on the basis of a work (NAEC style)
 *   TEXT_ANALYSIS analysis of one text
 * Exports: generateEssayAssignment, gradeEssay, countWords, convertToScale,
 * ESSAY_LANGUAGES, EssayAssignmentInput, EssayGradeInput.
 * Routes: routes/educatorHubEssays.ts. The AI returns per-criterion points;
 * totals and the final mark on the country scale are computed HERE, never
 * trusted from the model.
 */
import { z } from 'zod';
import { callTextModel, InlineImagePart } from '../ai/aiAgentService';
import type { CurriculumProfile } from '../../config/curriculumProfiles';
import { EducatorAiError } from './educatorHubAiService';
import { languageDirective, ESSAY_LANGUAGE_NAME, type EducatorLanguage } from './educatorLanguage';

export const ESSAY_TYPES = ['SINGLE', 'CHOICE', 'COMPARATIVE', 'ARGUMENTATIVE', 'TEXT_ANALYSIS'] as const;
export type EssayType = (typeof ESSAY_TYPES)[number];

export interface EssayWork { title: string; author?: string }
export interface EssayCriterionInput { label: string; points: number; descriptor?: string }

export interface EssayAssignmentInput {
  profile: CurriculumProfile;
  gradeBandLabel: string;
  grade: string;
  subject: string;
  type: EssayType;
  works: EssayWork[];
  topic?: string;
  wordMin: number;
  wordMax: number;
  criteria: EssayCriterionInput[];
  teacherNotes?: string;
  language: EducatorLanguage;
}

const levelSchema = z.object({ points: z.union([z.number(), z.string()]).transform(String), descriptor: z.string().min(1) });
const generatedSchema = z.object({
  title: z.string().min(1),
  studentSheet: z.string().min(1),
  teacherGuide: z.string().min(1),
  rubric: z.array(z.object({ label: z.string().min(1), maxPoints: z.coerce.number(), levels: z.array(levelSchema).min(2) })).min(1),
});
export type GeneratedEssayAssignment = z.infer<typeof generatedSchema> & { totalPoints: number };

function parse<T extends z.ZodTypeAny>(raw: string, schema: T): z.infer<T> {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new EducatorAiError('Gemini returned malformed JSON.'); }
  const result = schema.safeParse(value);
  if (!result.success) throw new EducatorAiError('Gemini returned an unexpected response format.');
  return result.data;
}

const workLine = (work: EssayWork, i: number) => `${i + 1}. ${work.author ? `${work.author} — ` : ''}„${work.title}“`;

function typeInstruction(type: EssayType, works: EssayWork[], topic?: string): string {
  const list = works.map(workLine).join('\n');
  switch (type) {
    case 'CHOICE':
      return `CHOICE task: the student must pick EXACTLY ONE of these works/topics and write only about it:\n${list}\n${topic ? `The guiding question/problem for whichever one they choose: "${topic}".` : 'Write one parallel guiding question that fits every option equally.'} Make the options equally demanding, tell the student clearly to name the work they chose in the first line, and give the teacher key points for EVERY option.`;
    case 'COMPARATIVE':
      return `COMPARATIVE ANALYSIS task: the student compares these two works/themes:\n${list}\n${topic ? `Comparison focus: "${topic}".` : 'Choose a meaningful focus for comparison (theme, character, conflict, values).'} Require similarities AND differences, integrated comparison (not two separate retellings), and evidence from both works.`;
    case 'ARGUMENTATIVE':
      return `ARGUMENTATIVE task based on a work: the student argues about the problem "${topic ?? ''}"${works.length ? ` on the basis of:\n${list}` : ''}. They must analyse the work through that problem, state their own position and discuss why the problem matters today — not retell the plot.`;
    case 'TEXT_ANALYSIS':
      return `TEXT ANALYSIS task${works.length ? ` of:\n${list}` : ''}${topic ? `\nFocus: "${topic}".` : ''} The student analyses meaning, characters, imagery and the author's means of expression with quotations.`;
    default:
      return `SINGLE TOPIC task: "${topic ?? ''}"${works.length ? ` based on:\n${list}` : ''}.`;
  }
}

export async function generateEssayAssignment(input: EssayAssignmentInput): Promise<GeneratedEssayAssignment> {
  const { profile } = input;
  const total = input.criteria.reduce((sum, c) => sum + c.points, 0);
  const criteria = input.criteria.map(c => `- ${c.label} (${c.points} points)${c.descriptor ? `: ${c.descriptor}` : ''}`).join('\n');
  const prompt = `You are an experienced ${input.subject} teacher in ${profile.name} (${profile.id}) preparing a written assignment for grade ${input.grade} (${input.gradeBandLabel}).
Follow this country's practice:
- Grading scale: ${profile.scale.label}. ${profile.scale.note}
- Usual written genres: ${profile.genres.map(g => g.label).join('; ')}.
- Exams with written tasks: ${profile.exams.join(' ')}
- Conventions: ${profile.conventions.join(' ')}

${typeInstruction(input.type, input.works, input.topic)}
Length: ${input.wordMin}–${input.wordMax} words.${input.teacherNotes ? `\nTeacher's extra requirements: "${input.teacherNotes}"` : ''}

Rubric criteria (keep these exact labels and point values, total ${total}):
${criteria}

Produce:
1. "title": a short assignment title.
2. "studentSheet": the printable task for students in Markdown — the task statement, the list of options or works, clear requirements (length, structure with paragraphs, use of quotations/examples, what will not be credited such as retelling instead of analysis), and the criteria with points so students know how they are assessed.
3. "teacherGuide": Markdown for the teacher only — for each work/option: the key ideas a strong answer should cover, possible arguments, 2–3 useful quotation directions (do not invent exact quotations you are not sure of — describe the episode instead), and typical mistakes.
4. "rubric": for each criterion above, its label, maxPoints and 3–4 performance levels (points or point range + an observable descriptor).

${languageDirective(input.language)}
Respond with strict JSON only:
{"title": string, "studentSheet": string, "teacherGuide": string, "rubric": [{"label": string, "maxPoints": number, "levels": [{"points": string, "descriptor": string}]}]}`;
  const raw = await callTextModel(prompt, 0.5);
  const result = parse(raw, generatedSchema);
  return { ...result, totalPoints: result.rubric.reduce((sum, r) => sum + (Number.isFinite(r.maxPoints) ? r.maxPoints : 0), 0) };
}

// ---- grading ----

export interface EssayGradeInput {
  profile: CurriculumProfile;
  language: EducatorLanguage;
  type: EssayType;
  title: string;
  task: string;
  works: EssayWork[];
  wordMin: number;
  wordMax: number;
  rubric: { label: string; maxPoints: number; descriptor?: string }[];
  studentText?: string;
  studentImage?: InlineImagePart;
}

const gradedSchema = z.object({
  chosenWork: z.string().optional().nullable(),
  estimatedWordCount: z.coerce.number().optional().nullable(),
  criteria: z.array(z.object({ label: z.string(), points: z.coerce.number(), comment: z.string() })).min(1),
  flags: z.array(z.string()).optional().default([]),
  strengths: z.string(),
  improvements: z.string(),
  feedbackToStudent: z.string(),
});

export interface GradedEssay {
  chosenWork: string | null;
  wordCount: number | null;
  criteria: { label: string; points: number; maxPoints: number; comment: string }[];
  totalPoints: number;
  maxPoints: number;
  percent: number;
  mark: string;
  passed: boolean;
  flags: string[];
  strengths: string;
  improvements: string;
  feedbackToStudent: string;
}

export function countWords(text: string): number {
  return (text.trim().match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) ?? []).length;
}

/** Deterministic points -> country mark (never left to the model). */
export function convertToScale(percent: number, profile: CurriculumProfile): { mark: string; passed: boolean } {
  const p = Math.max(0, Math.min(100, percent));
  const { scale } = profile;
  if (scale.letters) {
    const letter = p >= 90 ? 'A' : p >= 80 ? 'B' : p >= 70 ? 'C' : p >= 60 ? 'D' : 'F';
    return { mark: `${letter} (${Math.round(p)}%)`, passed: p >= scale.pass };
  }
  const span = scale.max - scale.min;
  if (!scale.higherIsBetter) {
    // e.g. Germany 1 (best) – 6: 100% -> 1.0, 0% -> 6.0, one decimal like school practice.
    const mark = Math.round((scale.max - (p / 100) * span) * 10) / 10;
    return { mark: mark.toFixed(1), passed: mark <= scale.pass };
  }
  // Scales starting at 0/1 (GE 1–10, UA 1–12, ES 0–10, FR /20, TR /100) read as
  // "share of the maximum" (50% of 10 = 5); offset scales like AZ 2–5 are linear.
  const mark = scale.min <= 1
    ? Math.max(scale.min, Math.round((p / 100) * scale.max))
    : Math.round(scale.min + (p / 100) * span);
  return { mark: `${mark} / ${scale.max}`, passed: mark >= scale.pass };
}

export async function gradeEssay(input: EssayGradeInput): Promise<GradedEssay> {
  if (!input.studentText?.trim() && !input.studentImage) throw new EducatorAiError('No student work was provided to grade.', 400);
  const wordCount = input.studentText ? countWords(input.studentText) : null;
  const rubric = input.rubric.map(r => `- ${r.label}: 0–${r.maxPoints} points${r.descriptor ? ` (${r.descriptor})` : ''}`).join('\n');
  const work = input.studentImage
    ? 'The student\'s handwritten or printed work is attached as an image. Read it carefully; transcribe nothing back, but estimate its word count.'
    : `Student's work (${wordCount} words):\n"""\n${input.studentText!.slice(0, 20000)}\n"""`;
  const prompt = `You are a fair, experienced teacher in ${input.profile.name} grading one student's written work.
Country practice: ${input.profile.scale.note} Conventions: ${input.profile.conventions.join(' ')}
Assignment "${input.title}" (${input.type}). Task given to students:
"""
${input.task.slice(0, 6000)}
"""
${input.works.length ? `Works in the task:\n${input.works.map(workLine).join('\n')}` : ''}
Required length: ${input.wordMin}–${input.wordMax} words.${input.type === 'CHOICE' ? ' This was a choice task: identify which ONE work the student chose ("chosenWork") and grade only against that work.' : ''}${input.type === 'COMPARATIVE' ? ' This is a comparison: penalise answers that only discuss one work or write two separate retellings.' : ''}

Score each rubric criterion with an integer between 0 and its maximum, citing concrete evidence from the student's text in the comment:
${rubric}

Flags (include only those that apply): "TOO_SHORT", "TOO_LONG", "RETELLING" (plot summary instead of analysis), "OFF_TOPIC", "NO_EVIDENCE", "WRONG_WORK", "ILLEGIBLE".
${work}

Then write "strengths" and "improvements" for the teacher, and "feedbackToStudent": warm, honest, specific feedback addressed to the student with one concrete next step.
${languageDirective(input.language)}
Respond with strict JSON only:
{"chosenWork": string | null, "estimatedWordCount": number | null, "criteria": [{"label": string, "points": number, "comment": string}], "flags": string[], "strengths": string, "improvements": string, "feedbackToStudent": string}`;

  const raw = await callTextModel(prompt, 0.3, input.studentImage ? [input.studentImage] : undefined);
  const parsed = parse(raw, gradedSchema);
  // Map the model's rows back onto the teacher's rubric by order, clamping to each maximum.
  const criteria = input.rubric.map((r, i) => {
    const row = parsed.criteria.find(c => c.label.trim() === r.label.trim()) ?? parsed.criteria[i];
    const points = Math.max(0, Math.min(r.maxPoints, Math.round(Number(row?.points) || 0)));
    return { label: r.label, points, maxPoints: r.maxPoints, comment: row?.comment ?? '' };
  });
  const totalPoints = criteria.reduce((sum, c) => sum + c.points, 0);
  const maxPoints = criteria.reduce((sum, c) => sum + c.maxPoints, 0);
  const percent = maxPoints ? Math.round((totalPoints / maxPoints) * 1000) / 10 : 0;
  const words = wordCount ?? (parsed.estimatedWordCount ? Math.round(parsed.estimatedWordCount) : null);
  const flags = new Set(parsed.flags.filter(f => /^[A-Z_]{3,20}$/.test(f)));
  if (words != null && words < input.wordMin) flags.add('TOO_SHORT');
  if (words != null && words > input.wordMax * 1.3) flags.add('TOO_LONG');
  const { mark, passed } = convertToScale(percent, input.profile);
  return {
    chosenWork: parsed.chosenWork ?? null, wordCount: words, criteria, totalPoints, maxPoints, percent, mark, passed,
    flags: [...flags], strengths: parsed.strengths, improvements: parsed.improvements, feedbackToStudent: parsed.feedbackToStudent,
  };
}

export { ESSAY_LANGUAGE_NAME };
