// An Azure response with EMPTY text is billed (prompt tokens) but the client rejects it and retries. Its usage must still reach the caller's
// `onUsage` (the mentor token ledger reads it), otherwise a loop of such responses costs money, shows nowhere and gets its daily unit refunded.
// The provider is faked; the secondary region is switched off so no real network call can happen.
const mockCreate = jest.fn();
jest.mock('../../../utils/azureOpenai', () => ({ getAzureOpenaiClient: () => ({ chat: { completions: { create: mockCreate } } }) }));
jest.mock('../../../utils/env', () => ({ ...jest.requireActual('../../../utils/env'), AZURE_OPENAI_KEY_SECONDARY: '', AZURE_OPENAI_ENDPOINT_SECONDARY: '' }));

import { callAzureChatCompletionFull } from '../azureChatCompletionService';

const reply = (content: string, prompt = 120, completion = 0) => ({ choices: [{ message: { content } }], usage: { prompt_tokens: prompt, completion_tokens: completion } });
const messages = [{ role: 'user' as const, content: 'hi' }];

beforeEach(() => {
  mockCreate.mockReset();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('callAzureChatCompletionFull - onUsage', () => {
  it('reports a billed response that is rejected as empty, and still throws', async () => {
    mockCreate.mockResolvedValue(reply(''));
    const onUsage = jest.fn();
    await expect(callAzureChatCompletionFull({ messages, maxRounds: 1, onUsage })).rejects.toThrow(/empty response/);
    expect(onUsage).toHaveBeenCalledTimes(1);
    expect(onUsage).toHaveBeenCalledWith({ promptTokens: 120, completionTokens: 0 });
  });

  it('a failure that produced no response reports nothing; the retried good response is reported exactly once', async () => {
    mockCreate.mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 500 })).mockResolvedValueOnce(reply('an answer', 120, 40));
    const onUsage = jest.fn();
    const result = await callAzureChatCompletionFull({ messages, maxRounds: 2, onUsage });
    expect(result).toEqual({ content: 'an answer', usage: { promptTokens: 120, completionTokens: 40 } });
    expect(onUsage.mock.calls.map((c) => c[0])).toEqual([{ promptTokens: 120, completionTokens: 40 }]);
  });

  it('a response without a usage object reports nothing (there is nothing to book)', async () => {
    mockCreate.mockResolvedValue({ choices: [{ message: { content: 'ok' } }] });
    const onUsage = jest.fn();
    await expect(callAzureChatCompletionFull({ messages, onUsage })).resolves.toEqual({ content: 'ok', usage: undefined });
    expect(onUsage).not.toHaveBeenCalled();
  });

  it('works without the hook exactly as before', async () => {
    mockCreate.mockResolvedValue(reply('fine', 10, 5));
    await expect(callAzureChatCompletionFull({ messages })).resolves.toEqual({ content: 'fine', usage: { promptTokens: 10, completionTokens: 5 } });
  });
});
