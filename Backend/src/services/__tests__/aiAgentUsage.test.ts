// callTextModel's optional `onUsage` hook (feeds the Aia usage ledger): token
// counts must reach the caller from BOTH providers, and callers that do not
// pass the hook must keep using exactly the old Azure entry point.
const mockGenerateContent = jest.fn();
jest.mock('@google/generative-ai', () => ({
  GoogleGenerativeAI: jest.fn(() => ({ getGenerativeModel: jest.fn(() => ({ generateContent: mockGenerateContent })) })),
}));
const mockAzureConfigured = jest.fn();
jest.mock('../ai/azureOpenAiService', () => ({ isAzureOpenAiConfigured: () => mockAzureConfigured() }));
jest.mock('../ai/azureChatCompletionService', () => ({
  callAzureChatCompletion: jest.fn(),
  callAzureChatCompletionFull: jest.fn(),
  pingPrimaryAzure: jest.fn(),
  pingSecondaryAzure: jest.fn(),
}));
jest.mock('../integrations/imageStorage', () => ({ uploadImage: jest.fn() }));
jest.mock('@sentry/node', () => ({ captureException: jest.fn() }));

import { callTextModel } from '../ai/aiAgentService';
import { callAzureChatCompletion, callAzureChatCompletionFull } from '../ai/azureChatCompletionService';

const azurePlain = jest.mocked(callAzureChatCompletion);
const azureFull = jest.mocked(callAzureChatCompletionFull);

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('Gemini path', () => {
  beforeEach(() => mockAzureConfigured.mockReturnValue(false));

  it('reports prompt and completion tokens', async () => {
    mockGenerateContent.mockResolvedValue({ response: { text: () => '{"a":1}', usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30 } } });
    const onUsage = jest.fn();
    await expect(callTextModel('hi', 0.2, undefined, { onUsage })).resolves.toBe('{"a":1}');
    expect(onUsage).toHaveBeenCalledTimes(1);
    expect(onUsage).toHaveBeenCalledWith({ promptTokens: 120, completionTokens: 30 });
  });

  it('counts the reasoning ("thoughts") tokens of the model as output, because Google bills them as output', async () => {
    mockGenerateContent.mockResolvedValue({ response: { text: () => '{"a":1}', usageMetadata: { promptTokenCount: 800, candidatesTokenCount: 300, thoughtsTokenCount: 1500 } } });
    const onUsage = jest.fn();
    await callTextModel('hi', 0.2, undefined, { onUsage });
    expect(onUsage).toHaveBeenCalledWith({ promptTokens: 800, completionTokens: 1800 });
  });

  it('is silent when the response carries no usage metadata, and works without the hook', async () => {
    mockGenerateContent.mockResolvedValue({ response: { text: () => '{"a":1}' } });
    const onUsage = jest.fn();
    await callTextModel('hi', 0.2, undefined, { onUsage });
    expect(onUsage).not.toHaveBeenCalled();
    await expect(callTextModel('hi', 0.2)).resolves.toBe('{"a":1}');
  });
});

describe('Azure path', () => {
  beforeEach(() => mockAzureConfigured.mockReturnValue(true));

  it('uses the usage-returning call only when the caller asked for usage', async () => {
    azureFull.mockResolvedValue({ content: '{"a":1}', usage: { promptTokens: 7, completionTokens: 3 } });
    const onUsage = jest.fn();
    await expect(callTextModel('hi', 0.2, undefined, { onUsage })).resolves.toBe('{"a":1}');
    expect(onUsage).toHaveBeenCalledWith({ promptTokens: 7, completionTokens: 3 });
    expect(azurePlain).not.toHaveBeenCalled();
  });

  it('keeps the original entry point for callers that do not pass the hook', async () => {
    azurePlain.mockResolvedValue('{"a":1}');
    await expect(callTextModel('hi', 0.2)).resolves.toBe('{"a":1}');
    expect(azureFull).not.toHaveBeenCalled();
  });
});
