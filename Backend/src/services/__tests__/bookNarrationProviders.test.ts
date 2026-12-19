import { AzureSpeechError } from '../ai/azureSpeechService';

const mockSynthesize = jest.fn();
const mockIsTtsConfigured = jest.fn();
const mockIsBookAiMocked = jest.fn();

jest.mock('../ai/azureSpeechService', () => {
  const actual = jest.requireActual('../ai/azureSpeechService');
  return { ...actual, synthesizeSpeech: (...a: unknown[]) => mockSynthesize(...a), isTtsConfigured: () => mockIsTtsConfigured() };
});
jest.mock('../childrensBook/bookMockConfig', () => ({ isBookAiMocked: () => mockIsBookAiMocked() }));
const mockGeminiReady = jest.fn(() => true);
const mockGeminiWav = jest.fn(async () => Buffer.from('RIFF'));
const mockTranscode = jest.fn(async () => Buffer.from([0x49, 0x44, 0x33, 0x01]));
jest.mock('../ai/geminiTtsService', () => ({ ...jest.requireActual('../ai/geminiTtsService'), isGeminiTtsConfigured: () => mockGeminiReady() }));
jest.mock('../ai/geminiSpeech', () => ({
  geminiSpeechWav: (...a: unknown[]) => (mockGeminiWav as (...x: unknown[]) => unknown)(...a),
  transcodeWav: (...a: unknown[]) => (mockTranscode as (...x: unknown[]) => unknown)(...a),
}));

import {
  AzureBookNarrationProvider,
  GeminiBookNarrationProvider,
  UnconfiguredBookNarrationProvider,
  getBookNarrationProvider,
} from '../childrensBook/bookNarrationProviders';
import { MockBookNarrationProvider } from '../childrensBook/bookNarrationService';

const MP3 = Buffer.from([0x49, 0x44, 0x33]);

beforeEach(() => {
  jest.clearAllMocks();
  mockSynthesize.mockResolvedValue(MP3);
  mockGeminiReady.mockReturnValue(true);
});

describe('GeminiBookNarrationProvider (Georgian pages)', () => {
  it('narrates a KA page with Gemini as MP3 at the book tempo, under the same storage key as before', async () => {
    const result = await new GeminiBookNarrationProvider().generatePageNarration({ bookProjectId: 'b1', pageNumber: 2, language: 'KA', text: ' გამარჯობა ' });
    expect(mockGeminiWav).toHaveBeenCalledWith(expect.objectContaining({ text: 'გამარჯობა', blockKey: 'book' }));
    expect(mockTranscode).toHaveBeenCalledWith(expect.any(Buffer), { to: 'mp3', tempo: 0.96 });
    expect(mockSynthesize).not.toHaveBeenCalled();
    expect(result).toMatchObject({ mimeType: 'audio/mpeg', language: 'KA', artifactKey: 'b1:page:2:0', storageKey: 'books/b1/narration/b1-page-2-0.mp3' });
  });

  it('rejects blank page text without a model call', async () => {
    await expect(new GeminiBookNarrationProvider().generatePageNarration({ bookProjectId: 'b1', pageNumber: 3, language: 'KA', text: ' ' })).rejects.toMatchObject({ status: 400 });
    expect(mockGeminiWav).not.toHaveBeenCalled();
  });
});

describe('AzureBookNarrationProvider', () => {
  const provider = new AzureBookNarrationProvider({ voiceKa: 'ka-GE-GiorgiNeural', voiceEn: 'en-US-JennyNeural' });

  it('synthesizes Georgian pages with the configured KA voice and its locale', async () => {
    const result = await provider.generatePageNarration({ bookProjectId: 'b1', pageNumber: 2, language: 'KA', text: ' გამარჯობა ' });
    expect(mockSynthesize).toHaveBeenCalledWith(expect.objectContaining({ text: 'გამარჯობა', voiceShortName: 'ka-GE-GiorgiNeural', voiceLocale: 'ka-GE', speed: 0.96, narration: true }));
    expect(result.buffer).toBe(MP3);
    expect(result.mimeType).toBe('audio/mpeg');
    expect(result.language).toBe('KA');
    expect(result.artifactKey).toBe('b1:page:2:0');
    expect(result.storageKey).toBe('books/b1/narration/b1-page-2-0.mp3');
  });

  it('uses the EN voice for English books and tracks revision versions in the key', async () => {
    const result = await provider.generatePageNarration({ bookProjectId: 'b1', pageNumber: 1, revisionVersion: 1, language: 'EN', text: 'Once upon a time' });
    expect(mockSynthesize).toHaveBeenCalledWith(expect.objectContaining({ voiceShortName: 'en-US-JennyNeural', voiceLocale: 'en-US' }));
    expect(result.storageKey).toBe('books/b1/narration/b1-page-1-1.mp3');
  });

  it('rejects blank page text without calling Azure', async () => {
    await expect(provider.generatePageNarration({ bookProjectId: 'b1', pageNumber: 3, language: 'KA', text: '   ' })).rejects.toMatchObject({ status: 400 });
    expect(mockSynthesize).not.toHaveBeenCalled();
  });

  it('propagates Azure errors unchanged', async () => {
    mockSynthesize.mockRejectedValue(new AzureSpeechError('boom', 429));
    await expect(provider.generatePageNarration({ bookProjectId: 'b1', pageNumber: 1, language: 'EN', text: 'hi' })).rejects.toMatchObject({ status: 429 });
  });
});

describe('getBookNarrationProvider', () => {
  it('returns the mock when book AI is mocked (dev/tests)', () => {
    mockIsBookAiMocked.mockReturnValue(true);
    mockIsTtsConfigured.mockReturnValue(true);
    expect(getBookNarrationProvider()).toBeInstanceOf(MockBookNarrationProvider);
  });

  it('sends Georgian pages to Gemini and English pages to Azure when real', async () => {
    mockIsBookAiMocked.mockReturnValue(false);
    mockIsTtsConfigured.mockReturnValue(true);
    const p = getBookNarrationProvider();
    await p.generatePageNarration({ bookProjectId: 'b', pageNumber: 1, language: 'KA', text: 'ზღაპარი' });
    expect(mockGeminiWav).toHaveBeenCalledTimes(1);
    expect(mockSynthesize).not.toHaveBeenCalled();
    await p.generatePageNarration({ bookProjectId: 'b', pageNumber: 1, language: 'EN', text: 'Once' });
    expect(mockSynthesize).toHaveBeenCalledTimes(1);
  });

  it('never narrates Georgian with Azure: without Gemini a KA page fails with a clear 501, an EN page still works', async () => {
    mockIsBookAiMocked.mockReturnValue(false);
    mockIsTtsConfigured.mockReturnValue(true);
    mockGeminiReady.mockReturnValue(false);
    const p = getBookNarrationProvider();
    await expect(p.generatePageNarration({ bookProjectId: 'b', pageNumber: 1, language: 'KA', text: 'ზღაპარი' })).rejects.toMatchObject({ status: 501, message: expect.stringContaining('GEMINI_API_KEY') });
    expect(mockSynthesize).not.toHaveBeenCalled();
    await p.generatePageNarration({ bookProjectId: 'b', pageNumber: 1, language: 'EN', text: 'Once' });
    expect(mockSynthesize).toHaveBeenCalledTimes(1);
  });

  it('fails English pages with a clear 501 when Azure is not configured', async () => {
    mockIsBookAiMocked.mockReturnValue(false);
    mockIsTtsConfigured.mockReturnValue(false);
    await expect(getBookNarrationProvider().generatePageNarration({ bookProjectId: 'b', pageNumber: 1, language: 'EN', text: 'x' } as never)).rejects.toMatchObject({
      status: 501,
      message: expect.stringContaining('AZURE_SPEECH_KEY'),
    });
    expect(new UnconfiguredBookNarrationProvider('azure')).toBeInstanceOf(UnconfiguredBookNarrationProvider);
  });
});
