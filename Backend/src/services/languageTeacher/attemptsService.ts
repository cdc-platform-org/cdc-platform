/**
 * Language-teacher attempts: start an exercise for a (sourceLanguage ->
 * targetLanguage) pair, run speaking turns, grade a submission, and report
 * progress — all persisted in PostgreSQL (LanguageSkillAttempt).
 *
 * This is where paid work meets the daily limits: every LLM-backed step first
 * RESERVES a practice round (usageLedger.reservePracticeRound, which also
 * refuses once the daily cost cap is reached), releases it if the model call
 * fails, and books the real token counts after the call whether it worked or
 * not. Multiple-choice grading and speaking scores are deterministic code; the
 * answer key never leaves the server (see exerciseService.sanitize*).
 *
 * Not here: model prompts/calls (prompts.ts, exerciseService.ts), HTTP (routes/languageTeacher.ts).
 */
import { LanguageSkill, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { CefrLevel, SkillId } from '../../config/languageTeacher';
import {
  DialogueTurnResult,
  LanguageTeacherError,
  Mistake,
  StoredTurn,
  WritingTask,
  listeningSchema,
  mistakeSchema,
  readingSchema,
  writingTaskSchema,
} from './exerciseSchemas';
import { meteredLlm, promptContextFor } from './meteredLlm';
import {
  dialogueReply,
  generateListening,
  generateReading,
  generateSpeakingOpening,
  generateWritingTask,
  gradeQuestions,
  gradeWriting,
  sanitizeListening,
  sanitizeReading,
} from './exerciseService';

const SKILL_TO_ENUM: Record<SkillId, LanguageSkill> = { speaking: 'SPEAKING', listening: 'LISTENING', reading: 'READING', writing: 'WRITING' };
// A practice conversation is a few minutes long; the cap also bounds the
// prompt history and the row size.
const MAX_LEARNER_TURNS = 30;
// Attempts with a model call in flight in this process. A second request for the same attempt (double click, a typed
// and a spoken message at once) would pay for the model twice and, for dialogue, overwrite the other turn's state.
const busyAttempts = new Set<string>();

async function exclusive<T>(attemptId: string, work: () => Promise<T>): Promise<T> {
  if (busyAttempts.has(attemptId)) throw new LanguageTeacherError('Aia is still working on the previous step. Please wait a moment.', 409);
  busyAttempts.add(attemptId);
  try {
    return await work();
  } finally {
    busyAttempts.delete(attemptId);
  }
}

export interface StartAttemptInput {
  skill: SkillId;
  sourceLanguage: string;
  targetLanguage: string;
  level: CefrLevel;
  topic?: string;
}

async function getOwnedAttempt(userId: string, attemptId: string) {
  const attempt = await prisma.languageSkillAttempt.findFirst({ where: { id: attemptId, userId } });
  if (!attempt) throw new LanguageTeacherError('Attempt not found.', 404);
  return attempt;
}

const asJson = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;

export async function startAttempt(userId: string, input: StartAttemptInput) {
  const ctx = promptContextFor(input);
  const skill = SKILL_TO_ENUM[input.skill];

  let content: Record<string, unknown>;
  let client: Record<string, unknown>;
  let response: Prisma.InputJsonValue | undefined;

  if (skill === 'LISTENING') {
    const data = await meteredLlm(userId, (onUsage) => generateListening(ctx, onUsage));
    content = data;
    client = sanitizeListening(data);
  } else if (skill === 'READING') {
    const data = await meteredLlm(userId, (onUsage) => generateReading(ctx, onUsage));
    content = data;
    client = sanitizeReading(data);
  } else if (skill === 'WRITING') {
    const data = await meteredLlm(userId, (onUsage) => generateWritingTask(ctx, onUsage));
    content = data;
    client = data;
  } else {
    const data = await meteredLlm(userId, (onUsage) => generateSpeakingOpening(ctx, onUsage));
    content = data;
    client = data;
    response = asJson({ turns: [{ role: 'aia', text: data.opening, romanization: data.romanization ?? null }] satisfies StoredTurn[] });
  }

  const attempt = await prisma.languageSkillAttempt.create({
    data: { userId, sourceLanguage: input.sourceLanguage, targetLanguage: input.targetLanguage, skill, level: input.level, topic: input.topic ?? null, content: asJson(content), response },
  });
  return { attemptId: attempt.id, skill: input.skill, sourceLanguage: attempt.sourceLanguage, targetLanguage: attempt.targetLanguage, level: input.level, content: client };
}

// ---------- speaking ----------

interface SpeakingState {
  turns: (StoredTurn & { viaSpeech?: boolean; corrected?: boolean })[];
  corrections: { original: string; corrected: string; note?: string | null }[];
}

function readSpeakingState(response: unknown): SpeakingState {
  const r = (response ?? {}) as Partial<SpeakingState>;
  return { turns: Array.isArray(r.turns) ? r.turns : [], corrections: Array.isArray(r.corrections) ? r.corrections : [] };
}

export interface DialogueInput {
  message?: string;
  needsHelp: boolean;
  viaSpeech: boolean;
}

export function dialogueTurn(userId: string, attemptId: string, input: DialogueInput): Promise<DialogueTurnResult> {
  return exclusive(attemptId, () => runDialogueTurn(userId, attemptId, input));
}

async function runDialogueTurn(userId: string, attemptId: string, input: DialogueInput): Promise<DialogueTurnResult> {
  const attempt = await getOwnedAttempt(userId, attemptId);
  if (attempt.skill !== 'SPEAKING') throw new LanguageTeacherError('This attempt is not a speaking session.', 400);
  if (attempt.status === 'COMPLETED') throw new LanguageTeacherError('This speaking session is already finished.', 409);
  if (!input.message && !input.needsHelp) throw new LanguageTeacherError('Say or write something first.', 400);

  const state = readSpeakingState(attempt.response);
  if (state.turns.filter((t) => t.role === 'learner').length >= MAX_LEARNER_TURNS) {
    throw new LanguageTeacherError('This conversation is long enough — finish it to see your result and start a new one.', 400);
  }

  const ctx = promptContextFor(attempt);
  const result = await meteredLlm(userId, (onUsage) => dialogueReply(ctx, state.turns, { text: input.message, needsHelp: input.needsHelp, viaSpeech: input.viaSpeech }, onUsage));

  if (input.message) {
    state.turns.push({ role: 'learner', text: input.message, viaSpeech: input.viaSpeech, corrected: Boolean(result.correction) });
    if (result.correction) state.corrections.push({ original: result.correction.original, corrected: result.correction.corrected, note: result.correction.note ?? null });
  }
  state.turns.push({ role: 'aia', text: result.reply, romanization: result.romanization ?? null });
  await prisma.languageSkillAttempt.update({ where: { id: attempt.id }, data: { response: asJson(state) } });
  return result;
}

// ---------- submit / grade ----------

export interface SubmitInput {
  answers?: Record<string, string>;
  text?: string;
}

export interface SubmitResult {
  score: number;
  feedback: Record<string, unknown>;
  mistakes: Mistake[];
}

export function submitAttempt(userId: string, attemptId: string, input: SubmitInput): Promise<SubmitResult> {
  return exclusive(attemptId, () => runSubmit(userId, attemptId, input));
}

async function runSubmit(userId: string, attemptId: string, input: SubmitInput): Promise<SubmitResult> {
  const attempt = await getOwnedAttempt(userId, attemptId);
  if (attempt.status === 'COMPLETED') throw new LanguageTeacherError('This attempt is already graded.', 409);

  let outcome: SubmitResult;
  let response: Prisma.InputJsonValue | undefined;

  if (attempt.skill === 'LISTENING' || attempt.skill === 'READING') {
    const parsed = (attempt.skill === 'LISTENING' ? listeningSchema : readingSchema).safeParse(attempt.content);
    if (!parsed.success) throw new LanguageTeacherError('Stored exercise is unreadable.', 500);
    const graded = input.answers ? gradeQuestions(parsed.data.questions, input.answers) : null;
    if (!graded) throw new LanguageTeacherError('Answer every question first.', 400);
    outcome = { score: graded.score, feedback: { results: graded.results }, mistakes: graded.mistakes };
    response = asJson({ answers: input.answers });
  } else if (attempt.skill === 'WRITING') {
    if (!input.text) throw new LanguageTeacherError('Write your answer first.', 400);
    const task: WritingTask = writingTaskSchema.parse(attempt.content);
    const ctx = promptContextFor(attempt);
    const grade = await meteredLlm(userId, (onUsage) => gradeWriting(ctx, task, input.text as string, onUsage));
    const { score, mistakes, ...feedback } = grade;
    outcome = { score, feedback, mistakes };
    response = asJson({ text: input.text });
  } else {
    const state = readSpeakingState(attempt.response);
    const learnerTurns = state.turns.filter((t) => t.role === 'learner');
    if (learnerTurns.length === 0) throw new LanguageTeacherError('Say something to Aia before finishing.', 400);
    // Deterministic: the share of the learner's turns that needed no correction.
    const clean = learnerTurns.filter((t) => !t.corrected).length;
    const mistakes: Mistake[] = state.corrections.map((c) => ({ category: 'grammar' as const, original: c.original, correction: c.corrected, explanation: c.note ?? null }));
    outcome = { score: Math.round((100 * clean) / learnerTurns.length), feedback: { learnerTurns: learnerTurns.length, correctedTurns: learnerTurns.length - clean }, mistakes };
  }

  // updateMany + status guard: a second grade can never be stored (exclusive() above already stopped the second model call).
  const done = await prisma.languageSkillAttempt.updateMany({
    where: { id: attempt.id, status: 'IN_PROGRESS' },
    data: { status: 'COMPLETED', completedAt: new Date(), score: outcome.score, feedback: asJson(outcome.feedback), mistakes: asJson(outcome.mistakes), ...(response ? { response } : {}) },
  });
  if (done.count === 0) throw new LanguageTeacherError('This attempt is already graded.', 409);
  return outcome;
}

// ---------- progress ----------

export interface ProgressFilter {
  sourceLanguage?: string;
  targetLanguage?: string;
}

export async function getProgress(userId: string, filter: ProgressFilter) {
  const where: Prisma.LanguageSkillAttemptWhereInput = {
    userId,
    status: 'COMPLETED',
    ...(filter.sourceLanguage ? { sourceLanguage: filter.sourceLanguage } : {}),
    ...(filter.targetLanguage ? { targetLanguage: filter.targetLanguage } : {}),
  };
  const [bySkill, recent] = await Promise.all([
    prisma.languageSkillAttempt.groupBy({ by: ['skill'], where, _count: { _all: true }, _avg: { score: true }, _max: { score: true } }),
    prisma.languageSkillAttempt.findMany({
      where,
      orderBy: { completedAt: 'desc' },
      take: 20,
      select: { id: true, skill: true, sourceLanguage: true, targetLanguage: true, level: true, score: true, mistakes: true, completedAt: true },
    }),
  ]);
  const recentMistakes = recent
    .flatMap((a) => {
      const parsed = mistakeSchema.array().safeParse(a.mistakes);
      return parsed.success ? parsed.data.map((m) => ({ ...m, skill: a.skill, targetLanguage: a.targetLanguage })) : [];
    })
    .slice(0, 12);
  return {
    skills: bySkill.map((s) => ({ skill: s.skill, attempts: s._count._all, averageScore: s._avg.score === null ? null : Math.round(s._avg.score), bestScore: s._max.score })),
    recent: recent.map(({ mistakes: _mistakes, ...a }) => a),
    recentMistakes,
  };
}
