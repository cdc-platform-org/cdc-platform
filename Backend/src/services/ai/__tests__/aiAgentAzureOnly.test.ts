// `azureOnly` on callTextModel: a failing Azure call must fail the request instead of quietly moving
// the text to Gemini (the Aia stage demo promises Azure OpenAI only, billed to the Azure credit).
import { callAzureChatCompletionFull } from '../azureChatCompletionService';
import { callTextModel } from '../aiAgentService';

const mockGenerateContent = jest.fn();

jest.mock('../azureChatCompletionService', () => ({
  ...jest.requireActual('../azureChatCompletionService'),
  callAzureChatCompletionFull: jest.fn(),
  callAzureChatCompletion: jest.fn(),
}));
jest.mock('../azureOpenAiService', () => ({ ...jest.requireActual('../azureOpenAiService'), isAzureOpenAiConfigured: () => true }));
jest.mock('@google/generative-ai', () => ({
  ...jest.requireActual('@google/generative-ai'),
  GoogleGenerativeAI: jest.fn().mockImplementation(() => ({ getGenerativeModel: () => ({ generateContent: mockGenerateContent }) })),
}));

describe('callTextModel azureOnly', () => {
  beforeEach(() => {
    mockGenerateContent.mockReset();
    jest.mocked(callAzureChatCompletionFull).mockReset();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('rejects when Azure fails and never calls Gemini', async () => {
    jest.mocked(callAzureChatCompletionFull).mockRejectedValue(Object.assign(new Error('azure down'), { status: 503 }));
    await expect(callTextModel('hello', 0.5, undefined, { azureOnly: true, onUsage: () => undefined, timeoutMs: 5000 })).rejects.toThrow();
    expect(callAzureChatCompletionFull).toHaveBeenCalled();
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  it('still returns the Azure answer when Azure works', async () => {
    jest.mocked(callAzureChatCompletionFull).mockResolvedValue({ content: '{"ok":true}', usage: { promptTokens: 1, completionTokens: 1 } } as Awaited<ReturnType<typeof callAzureChatCompletionFull>>);
    await expect(callTextModel('hello', 0.5, undefined, { azureOnly: true, onUsage: () => undefined })).resolves.toBe('{"ok":true}');
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });
});
