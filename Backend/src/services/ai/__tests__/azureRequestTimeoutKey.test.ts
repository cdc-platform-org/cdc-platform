// openai 7.x throws "timeout must be an integer" when the request options HAVE a `timeout` key that is not an integer - `timeout: undefined`
// included. That made every Azure chat call without a per-request timeout fail (and fall to Gemini). The key must only exist when asked for.
const mockCreate = jest.fn();
jest.mock('../../../utils/azureOpenai', () => ({ getAzureOpenaiClient: () => ({ chat: { completions: { create: mockCreate } } }) }));
jest.mock('../../../utils/env', () => ({ ...jest.requireActual('../../../utils/env'), AZURE_OPENAI_KEY_SECONDARY: '', AZURE_OPENAI_ENDPOINT_SECONDARY: '' }));

import { callAzureChatCompletionFull } from '../azureChatCompletionService';

const messages = [{ role: 'user' as const, content: 'hi' }];
beforeEach(() => mockCreate.mockReset().mockResolvedValue({ choices: [{ message: { content: 'ok' } }] }));

describe('Azure request options', () => {
  it('has no timeout key when the caller set none', async () => {
    await callAzureChatCompletionFull({ messages });
    const reqOptions = mockCreate.mock.calls[0][1];
    expect('timeout' in reqOptions).toBe(false);
  });

  it('passes an integer timeout when the caller asked for one', async () => {
    await callAzureChatCompletionFull({ messages, requestTimeoutMs: 230_000 });
    expect(mockCreate.mock.calls[0][1].timeout).toBe(230_000);
  });
});
