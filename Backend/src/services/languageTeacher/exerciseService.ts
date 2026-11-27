/**
 * The model-facing half of the Aia language teacher: generate a listening /
 * reading / writing / speaking exercise, grade a writing answer, produce one
 * dialogue turn — each call validated against a Zod shape before anything is
 * stored — plus the deterministic grading of multiple-choice answers and the
 * "sanitize for the client" step that strips answer keys.
 *
 * Prisma-free on purpose (same boundary as englishTutorService.ts): ledger
 * reservation, persistence and access live in attemptsService.ts; prompt text
 * in prompts.ts; Zod shapes in exerciseSchemas.ts. All AI goes through
 * aiAgentService.callTextModel (the multi-vendor fallback), which reports token
 * usage via `onUsage` for the ledger.
 */
import { z } from 'zod';
import { callTextModel, isAiAgentConfigured, TextModelUsage } from '../ai/aiAgentService';
import {
  DialogueTurnResult,
  LanguageTeacherError,
  ListeningContent,
  Mcq,
  McqOptionKey,
  Mistake,
  ReadingContent,
  SpeakingOpening,
  StoredTurn,
  WritingGrade,
  WritingTask,
  dialogueTurnSchema,
  listeningSchema,
  readingSchema,
  speakingOpeningSchema,
  writingGradeSchema,
  writingTaskSchema,
} from './exerciseSchemas';
import { LatestLearnerMessage, PromptContext, dialoguePrompt, listeningPrompt, readingPrompt, speakingOpeningPrompt, writingGradePrompt, writingTaskPrompt } from './prompts';

export const isLanguageTeacherAiConfigured = isAiAgentConfigured;

type OnUsage = (usage: TextModelUsage) => void;

// Bounded on purpose: one practice step must not be able to run away with
// tokens or time (REVIEW.md: cap attempts and tokens on every AI endpoint).
const MAX_OUTPUT_TOKENS = 2200;
const MODEL_TIMEOUT_MS = 60_000;

// Input type is `unknown`: some shapes transform their input (e.g. unknown mistake categories become "other").
async function callAndValidate<T>(prompt: string, temperature: number, schema: z.ZodType<T, z.ZodTypeDef, unknown>, label: string, onUsage: OnUsage): Promise<T> {
  let raw: string;
  try {
    raw = await callTextModel(prompt, temperature, undefined, { maxOutputTokens: MAX_OUTPUT_TOKENS, timeoutMs: MODEL_TIMEOUT_MS, onUsage });
  } catch (err) {
    // The provider's own error text must not reach the learner.
    console.error(`[languageTeacher] ${label} failed:`, err instanceof Error ? err.message : err);
    throw new LanguageTeacherError(`${label} is temporarily unavailable. Please try again in a moment.`, 503);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new LanguageTeacherError(`${label}: the AI returned malformed JSON.`);
  }
  const result = schema.safeParse(parsed);
  if (!result.success) throw new LanguageTeacherError(`${label}: the AI returned an unexpected format.`);
  return result.data;
}

export const generateListening = (ctx: PromptContext, onUsage: OnUsage): Promise<ListeningContent> => callAndValidate(listeningPrompt(ctx), 0.7, listeningSchema, 'Listening exercise', onUsage);
export const generateReading = (ctx: PromptContext, onUsage: OnUsage): Promise<ReadingContent> => callAndValidate(readingPrompt(ctx), 0.7, readingSchema, 'Reading exercise', onUsage);
export const generateWritingTask = (ctx: PromptContext, onUsage: OnUsage): Promise<WritingTask> => callAndValidate(writingTaskPrompt(ctx), 0.7, writingTaskSchema, 'Writing task', onUsage);
export const generateSpeakingOpening = (ctx: PromptContext, onUsage: OnUsage): Promise<SpeakingOpening> => callAndValidate(speakingOpeningPrompt(ctx), 0.8, speakingOpeningSchema, 'Speaking session', onUsage);

export async function gradeWriting(ctx: PromptContext, task: WritingTask, learnerText: string, onUsage: OnUsage): Promise<WritingGrade> {
  const grade = await callAndValidate(writingGradePrompt(ctx, task, learnerText), 0.2, writingGradeSchema, 'Writing feedback', onUsage);
  // The model drafts the feedback; the stored score is always a clean 0-100 integer.
  return { ...grade, score: Math.round(Math.max(0, Math.min(100, grade.score))) };
}

export function dialogueReply(ctx: PromptContext, turns: StoredTurn[], latest: LatestLearnerMessage, onUsage: OnUsage): Promise<DialogueTurnResult> {
  return callAndValidate(dialoguePrompt(ctx, turns, latest), 0.7, dialogueTurnSchema, 'Dialogue reply', onUsage);
}

// ---------- multiple choice (listening + reading): graded here, never by the model ----------

export interface QuestionResult {
  index: number;
  correct: boolean;
  correctAnswer: McqOptionKey;
  explanation: string;
}

export interface QuestionGrade {
  score: number;
  results: QuestionResult[];
  mistakes: Mistake[];
}

const OPTION_KEYS: readonly McqOptionKey[] = ['A', 'B', 'C', 'D'];

/** Every question must have an answer in `answers` (keyed by question index). Returns null when one is missing/invalid. */
export function gradeQuestions(questions: Mcq[], answers: Record<string, string>): QuestionGrade | null {
  const results: QuestionResult[] = [];
  const mistakes: Mistake[] = [];
  for (let i = 0; i < questions.length; i++) {
    const given = answers[String(i)];
    if (!OPTION_KEYS.includes(given as McqOptionKey)) return null;
    const q = questions[i];
    const correct = given === q.correctAnswer;
    results.push({ index: i, correct, correctAnswer: q.correctAnswer, explanation: q.explanation });
    if (!correct) {
      mistakes.push({ category: 'comprehension', original: q.options[given as McqOptionKey], correction: q.options[q.correctAnswer], explanation: q.explanation });
    }
  }
  const right = results.filter((r) => r.correct).length;
  return { score: Math.round((100 * right) / questions.length), results, mistakes };
}

// ---------- what the browser may see ----------

const stripAnswers = (questions: Mcq[]) => questions.map(({ question, options }) => ({ question, options }));

export const sanitizeListening = (c: ListeningContent) => ({ title: c.title, script: c.script, romanization: c.romanization ?? null, translation: c.translation, questions: stripAnswers(c.questions) });
export const sanitizeReading = (c: ReadingContent) => ({ title: c.title, text: c.text, romanization: c.romanization ?? null, glossary: c.glossary, contextNotes: c.contextNotes, questions: stripAnswers(c.questions) });
