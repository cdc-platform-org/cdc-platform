/**
 * Shared plumbing for every LLM-backed teacher step (attempts, demo Q&A):
 * the prompt context from a language pair, and the metering wrapper that
 * reserves a practice round, releases it when the model fails, and books the
 * tokens the call really used. Kept apart from attemptsService.ts so the
 * attempt logic and the demo logic cannot drift in how they bill.
 */
import { CefrLevel, getSourceLanguage, getTargetLanguage } from '../../config/languageTeacher';
import { TextModelUsage } from '../ai/aiAgentService';
import { recordUsage, reservePracticeRound } from '../liveAvatar/usageLedger';
import { LanguageTeacherError } from './exerciseSchemas';
import { PromptContext } from './prompts';

export function promptContextFor(input: { sourceLanguage: string; targetLanguage: string; level: string | null; topic?: string | null }): PromptContext {
  const source = getSourceLanguage(input.sourceLanguage);
  const target = getTargetLanguage(input.targetLanguage);
  if (!source || !target) throw new LanguageTeacherError('Unsupported language pair.', 400);
  return { source, target, level: (input.level ?? 'A2') as CefrLevel, topic: input.topic ?? undefined };
}

/**
 * Runs one LLM-backed step: reserve a round (throws LimitError past the daily
 * round limit or cost cap), release it if the call fails, and ALWAYS book the
 * tokens the call really consumed (a failed or malformed response is still
 * billed by the provider).
 */
export async function meteredLlm<T>(userId: string, work: (onUsage: (u: TextModelUsage) => void) => Promise<T>): Promise<T> {
  const release = await reservePracticeRound(userId);
  let promptTokens = 0;
  let completionTokens = 0;
  try {
    return await work((u) => {
      promptTokens += u.promptTokens;
      completionTokens += u.completionTokens;
    });
  } catch (err) {
    await release().catch((e) => console.error('[languageTeacher] could not release practice round:', e));
    throw err;
  } finally {
    if (promptTokens || completionTokens) {
      await recordUsage(userId, { llmPromptTokens: promptTokens, llmCompletionTokens: completionTokens }).catch((e) => console.error('[languageTeacher] could not record LLM usage:', e));
    }
  }
}
