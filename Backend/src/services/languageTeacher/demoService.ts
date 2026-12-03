/**
 * Aia's presentation/demo Q&A: a jury member asks a question (usually in
 * Georgian), Aia answers in the explanation language and — when asked for a
 * language example — adds a short sample in the target language with the
 * explanation brought back in the explanation language.
 *
 * The scripted parts (self-introduction, closing thanks) are NOT generated:
 * they are fixed copy (config/languageTeacher/demoScripts.ts), so a live demo
 * can never go off-script. Only free-form questions reach the
 * model, each metered as one practice round (meteredLlm.ts), with the guest's
 * words fenced as data (prompts.ts -> demoPrompt).
 */
import { SPEECH_LANGUAGE_CODES } from '../../config/languageTeacher';
import { callTextModel } from '../ai/aiAgentService';
import { DemoReply, LanguageTeacherError, demoReplySchema } from './exerciseSchemas';
import { meteredLlm, promptContextFor } from './meteredLlm';
import { DemoGuestTurn, demoPrompt } from './prompts';

export interface AskAiaInput {
  question: string;
  history: DemoGuestTurn[];
  sourceLanguage: string;
  targetLanguage: string;
  /** One-shot quick switch of the answer language (this question only). */
  replyLanguage?: string;
  /** Light humour allowed (default on). */
  humor?: boolean;
}

export async function askAia(userId: string, input: AskAiaInput): Promise<DemoReply> {
  const ctx = promptContextFor({ sourceLanguage: input.sourceLanguage, targetLanguage: input.targetLanguage, level: 'A1' });
  const prompt = demoPrompt(ctx, input.history, input.question, { replyLanguage: input.replyLanguage, humor: input.humor });

  return meteredLlm(userId, async (onUsage) => {
    let raw: string;
    try {
      raw = await callTextModel(prompt, 0.6, undefined, { maxOutputTokens: 1200, timeoutMs: 45_000, onUsage });
    } catch (err) {
      console.error('[languageTeacher] demo answer failed:', err instanceof Error ? err.message : err);
      throw new LanguageTeacherError('Aia cannot answer right now. Please try again in a moment.', 503);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new LanguageTeacherError('Aia: the AI returned malformed JSON.');
    }
    const result = demoReplySchema.safeParse(parsed);
    if (!result.success) throw new LanguageTeacherError('Aia: the AI returned an unexpected format.');
    return withVerifiedLanguage(result.data, input);
  });
}

/**
 * `answerLanguage` picks the VOICE that speaks the answer, so it is never taken on trust: an explicit request wins,
 * a code outside the registry falls back to the explanation language, and the "back in Georgian" line exists only
 * when the answer really was in another language. After one answer in another language the conversation is back in
 * the explanation language by construction - the next question carries no replyLanguage.
 */
function withVerifiedLanguage(reply: DemoReply, input: AskAiaInput): DemoReply {
  const declared = reply.answerLanguage?.trim().toLowerCase();
  const answerLanguage = input.replyLanguage ?? (declared && SPEECH_LANGUAGE_CODES.includes(declared) ? declared : input.sourceLanguage);
  return { ...reply, answerLanguage, returnLine: answerLanguage === input.sourceLanguage ? null : reply.returnLine ?? null };
}
