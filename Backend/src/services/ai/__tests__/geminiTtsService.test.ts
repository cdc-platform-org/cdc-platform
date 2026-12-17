/** Gemini TTS narration: voice allowlist, PCM -> WAV, cache-first (no model call on a hit), key kept out of the URL. All network calls are mocked. */
jest.mock('../../../utils/env', () => ({ GEMINI_API_KEY: 'test-key', BACKEND_URL: 'http://localhost:5000', BUNNY_CDN_URL: '', BUNNY_STORAGE_ZONE_NAME: '', BUNNY_STORAGE_API_KEY: '' }));
jest.mock('../../integrations/bunnyStorage', () => ({ isBunnyStorageConfigured: () => false }));
const uploadImage = jest.fn(async () => 'http://localhost:5000/uploads/tts-cache/x.wav');
jest.mock('../../integrations/imageStorage', () => ({ uploadImage: (...a: unknown[]) => (uploadImage as (...x: unknown[]) => unknown)(...a) }));

import { synthesizeGeminiSpeech, pcmToWav, ttsCacheFile, GeminiTtsError } from '../geminiTtsService';
import { NARRATION_VOICE_IDS, resolveNarrationVoice, narrationVoiceSchema } from '../geminiTtsVoices';

const pcm = Buffer.alloc(4800, 1);
const geminiOk = () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { data: pcm.toString('base64') } }] } }] }) });
const miss = () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) });

describe('voices', () => {
  it('offers only the confirmed voices and defaults to Aoede', () => {
    expect([...NARRATION_VOICE_IDS]).toEqual(['Aoede', 'Kore', 'Sulafat', 'Charon']);
    expect(resolveNarrationVoice(undefined)).toBe('Aoede');
    expect(resolveNarrationVoice('Leda')).toBe('Aoede');
    expect(resolveNarrationVoice('../../etc')).toBe('Aoede');
    expect(narrationVoiceSchema.safeParse('Kore').success).toBe(true);
  });
});

describe('pcmToWav', () => {
  it('wraps 24 kHz 16-bit mono PCM in a valid header', () => {
    const wav = pcmToWav(pcm);
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.readUInt32LE(24)).toBe(24000);
    expect(wav.readUInt32LE(40)).toBe(pcm.length);
    expect(wav.length).toBe(44 + pcm.length);
  });
});

describe('synthesizeGeminiSpeech', () => {
  beforeEach(() => { uploadImage.mockClear(); });
  afterEach(() => jest.restoreAllMocks());

  it('rejects a voice that is not allowlisted before any network call', async () => {
    const f = jest.spyOn(global, 'fetch');
    await expect(synthesizeGeminiSpeech({ text: 'hi', voice: 'Leda', blockKey: 'slide0', language: 'ka' })).rejects.toBeInstanceOf(GeminiTtsError);
    expect(f).not.toHaveBeenCalled();
  });

  it('on a cache miss calls Gemini once (key in a header, not the URL) and stores the WAV', async () => {
    const f = jest.spyOn(global, 'fetch').mockImplementation((async (url: string) => (String(url).includes('generativelanguage') ? geminiOk() : miss())) as never);
    const r = await synthesizeGeminiSpeech({ text: 'გამარჯობა', voice: 'Aoede', blockKey: 'slide0', language: 'ka' });
    expect(r.cached).toBe(false);
    expect(r.wav.toString('ascii', 0, 4)).toBe('RIFF');
    const call = f.mock.calls.find((c) => String(c[0]).includes('generativelanguage'))!;
    expect(String(call[0])).not.toContain('test-key');
    // Owner's pick after a Georgian listening test (2026-12-17): the Pro TTS model, not Flash.
    expect(String(call[0])).toContain('/models/gemini-2.5-pro-preview-tts:generateContent');
    expect((call[1] as { headers: Record<string, string> }).headers['x-goog-api-key']).toBe('test-key');
    expect(JSON.parse((call[1] as { body: string }).body).generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe('Aoede');
    expect(uploadImage).toHaveBeenCalledWith(expect.objectContaining({ folderName: 'tts-cache', mimetype: 'audio/wav' }));
  });

  it('on a cache hit makes no model call', async () => {
    const stored = pcmToWav(pcm);
    const f = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, status: 200, arrayBuffer: async () => stored.buffer.slice(stored.byteOffset, stored.byteOffset + stored.length) } as never);
    const r = await synthesizeGeminiSpeech({ text: 'გამარჯობა', voice: 'Kore', blockKey: 'slide0', language: 'ka' });
    expect(r.cached).toBe(true);
    expect(f.mock.calls.every((c) => !String(c[0]).includes('generativelanguage'))).toBe(true);
  });

  it('keys the cache by voice, block and text', () => {
    const base = { text: 'a', voice: 'Aoede' as const, blockKey: 'slide0', language: 'ka' };
    const names = [base, { ...base, voice: 'Kore' as const }, { ...base, blockKey: 'slide1' }, { ...base, text: 'b' }].map(ttsCacheFile);
    expect(new Set(names).size).toBe(4);
    expect(ttsCacheFile(base)).toBe(ttsCacheFile({ ...base }));
  });
});
