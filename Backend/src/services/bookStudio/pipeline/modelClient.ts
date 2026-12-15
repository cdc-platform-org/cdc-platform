/**
 * Book Studio — text model port + the Azure-backed implementation (plan §9A.3: Azure only, no second processor).
 * Exports: TextModel, ModelResult, ModelCallError, azureTextModel.
 *
 * The pipeline depends on the TextModel interface so tests use a fake and a later phase can swap the provider. The default goes
 * through the platform's callTextModel with `azureOnly: true`: Bible text and manuscripts are never sent to Gemini. callTextModel
 * returns validated JSON text; token usage is captured through onUsage, because a response the JSON check later rejects is still billed.
 */
import { callTextModel } from '../../ai/aiAgentService';

export interface ModelResult { text: string; promptTokens: number; completionTokens: number }
export interface TextModel {
  complete(prompt: string, opts: { maxOutputTokens: number; temperature: number; timeoutMs?: number }): Promise<ModelResult>;
}

/** The call failed but the provider may already have billed tokens: `usage` carries what we saw. */
export class ModelCallError extends Error {
  constructor(message: string, readonly usage: { promptTokens: number; completionTokens: number }) {
    super(message);
    this.name = 'ModelCallError';
  }
}

export const azureTextModel: TextModel = {
  async complete(prompt, opts) {
    const usage = { promptTokens: 0, completionTokens: 0 };
    try {
      const text = await callTextModel(prompt, opts.temperature, undefined, {
        maxOutputTokens: opts.maxOutputTokens,
        timeoutMs: opts.timeoutMs ?? 180_000,
        azureOnly: true,
        onUsage: (u) => { usage.promptTokens += u.promptTokens; usage.completionTokens += u.completionTokens; },
      });
      return { text, ...usage };
    } catch (err) {
      throw new ModelCallError(err instanceof Error ? err.message.slice(0, 200) : 'model call failed', usage);
    }
  },
};
