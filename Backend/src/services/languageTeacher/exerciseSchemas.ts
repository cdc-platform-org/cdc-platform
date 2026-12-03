/**
 * Zod shapes for everything the model returns to the language teacher, plus the
 * types the rest of the module shares. Model output is untrusted: nothing is
 * stored or sent to the learner before it passes one of these.
 *
 * Language convention in every shape: practice content (script, text,
 * questions, Aia's replies) is in the TARGET language; explanations,
 * translations, hints and feedback are in the learner's SOURCE language.
 */
import { z } from 'zod';

const text = (max: number) => z.string().trim().min(1).max(max);

export const mcqSchema = z.object({
  question: text(300),
  options: z.object({ A: text(200), B: text(200), C: text(200), D: text(200) }),
  correctAnswer: z.enum(['A', 'B', 'C', 'D']),
  explanation: text(400),
});
export type Mcq = z.infer<typeof mcqSchema>;
export type McqOptionKey = keyof Mcq['options'];

export const listeningSchema = z.object({
  title: text(120),
  script: text(1000),
  romanization: z.string().trim().max(1400).nullish(),
  translation: text(1200),
  questions: z.array(mcqSchema).min(3).max(5),
});
export type ListeningContent = z.infer<typeof listeningSchema>;

export const readingSchema = z.object({
  title: text(120),
  text: text(1800),
  romanization: z.string().trim().max(2400).nullish(),
  glossary: z.array(z.object({ term: text(80), reading: z.string().trim().max(120).nullish(), meaning: text(200) })).min(3).max(12),
  contextNotes: text(800),
  questions: z.array(mcqSchema).min(3).max(5),
});
export type ReadingContent = z.infer<typeof readingSchema>;

export const writingTaskSchema = z.object({
  title: text(120),
  /** The assignment, written in the learner's source language. */
  taskText: text(600),
  /** What the learner should write, restated briefly in the target language. */
  targetInstructions: text(300),
  minWords: z.number().int().min(5).max(200),
  hints: z.array(text(200)).max(5),
});
export type WritingTask = z.infer<typeof writingTaskSchema>;

export const MISTAKE_CATEGORIES = ['grammar', 'vocabulary', 'spelling', 'word_order', 'style', 'pronunciation', 'comprehension', 'other'] as const;
export type MistakeCategory = (typeof MISTAKE_CATEGORIES)[number];

export const mistakeSchema = z.object({
  // Models drift on category names; anything unknown is filed under "other"
  // instead of failing the whole grading.
  category: z.string().transform((c): MistakeCategory => ((MISTAKE_CATEGORIES as readonly string[]).includes(c) ? (c as MistakeCategory) : 'other')),
  original: text(300),
  correction: text(300),
  explanation: z.string().trim().max(400).nullish(),
});
export type Mistake = z.infer<typeof mistakeSchema>;

export const writingGradeSchema = z.object({
  score: z.number().min(0).max(100),
  corrected: text(2500),
  summary: text(500),
  grammarFeedback: z.array(text(300)).max(8),
  styleFeedback: z.array(text(300)).max(8),
  strengths: z.array(text(300)).max(5),
  mistakes: z.array(mistakeSchema).max(12),
});
export type WritingGrade = z.infer<typeof writingGradeSchema>;

export const speakingOpeningSchema = z.object({
  /** The situation, in the learner's source language. */
  scenario: text(300),
  opening: text(400),
  romanization: z.string().trim().max(600).nullish(),
});
export type SpeakingOpening = z.infer<typeof speakingOpeningSchema>;

export const dialogueTurnSchema = z.object({
  reply: text(600),
  romanization: z.string().trim().max(800).nullish(),
  /** Short source-language explanation; present when the learner asked in their own language or did not understand. */
  explanation: z.string().trim().max(500).nullish(),
  correction: z.object({ original: text(300), corrected: text(300), note: z.string().trim().max(300).nullish() }).nullish(),
  pronunciationTip: z.string().trim().max(300).nullish(),
  learnerUsedSourceLanguage: z.boolean().nullish(),
});
export type DialogueTurnResult = z.infer<typeof dialogueTurnSchema>;

export const demoReplySchema = z.object({
  /** Aia's answer — in the explanation language (Georgian by default) unless the guest asked for another language. */
  answer: text(900),
  /** Language code of `answer`: the voice that speaks it. Checked against the registry by demoService (never trusted blindly). */
  answerLanguage: z.string().trim().max(8).nullish(),
  /** One short sentence in the explanation language that brings the conversation back after an answer in another language. */
  returnLine: z.string().trim().max(200).nullish(),
  /** Only when the guest asked for a language demo/example: a short TARGET-language sample with its explanation. */
  example: z.object({ text: text(300), romanization: z.string().trim().max(400).nullish(), explanation: text(400) }).nullish(),
  /** The guest is clearly wrapping up or thanking Aia: the UI then plays the closing thanks. */
  wantsToClose: z.boolean().nullish(),
});
export type DemoReply = z.infer<typeof demoReplySchema>;

/** One stored line of a speaking attempt. */
export interface StoredTurn {
  role: 'aia' | 'learner';
  text: string;
  romanization?: string | null;
}

export class LanguageTeacherError extends Error {
  readonly status: number;
  constructor(message: string, status: number = 502) {
    super(message);
    this.name = 'LanguageTeacherError';
    this.status = status;
  }
}
