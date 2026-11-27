/**
 * Aia's presentation/demo Q&A: a jury member asks a question (usually in
 * Georgian), Aia answers in the explanation language and — when asked for a
 * language example — adds a short sample in the target language with the
 * explanation brought back in the explanation language.
 *
 * The scripted parts (self-introduction, closing thanks) are NOT generated:
 * they are fixed copy in Frontend locales (languageTeacher.json -> demo.*), so
 * a live demo can never go off-script. Only free-form questions reach the
 * model, each metered as one practice round (meteredLlm.ts), with the guest's
 * words fenced as data (prompts.ts -> demoPrompt).
 */
import { callTextModel } from '../ai/aiAgentService';
import { DemoReply, LanguageTeacherError, demoReplySchema } from './exerciseSchemas';
import { meteredLlm, promptContextFor } from './meteredLlm';
import { DemoGuestTurn, demoPrompt } from './prompts';

export interface AskAiaInput {
  question: string;
  history: DemoGuestTurn[];
  sourceLanguage: string;
  targetLanguage: string;
}

export async function askAia(userId: string, input: AskAiaInput): Promise<DemoReply> {
  const ctx = promptContextFor({ sourceLanguage: input.sourceLanguage, targetLanguage: input.targetLanguage, level: 'A1' });
  const prompt = demoPrompt(ctx, input.history, input.question);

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
    return result.data;
  });
}
