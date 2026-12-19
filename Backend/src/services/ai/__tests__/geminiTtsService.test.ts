/** Gemini TTS narration: voice allowlist, PCM -> WAV, cache-first (no model call on a hit), key kept out of the URL. All network calls are mocked. */
jest.mock('../../../utils/env', () => ({ GEMINI_API_KEY: 'test-key', BACKEND_URL: 'http://localhost:5000', BUNNY_CDN_URL: '', BUNNY_STORAGE_ZONE_NAME: '', BUNNY_STORAGE_API_KEY: '' }));
jest.mock('../../integrations/bunnyStorage', () => ({ isBunnyStorageConfigured: () => false }));
const uploadImage = jest.fn(async () => 'http://localhost:5000/uploads/tts-cache/x.wav');
jest.mock('../../integrations/imageStorage', () => ({ uploadImage: (...a: unknown[]) => (uploadImage as (...x: unknown[]) => unknown)(...a) }));

import { synthesizeGeminiSpeech, pcmToWav, ttsCacheFile, GeminiTtsError, audioToWav, describeQuota } from '../geminiTtsService';
import { DEFAULT_GEMINI_TTS_MODEL, NARRATION_VOICE_IDS, resolveGeminiTtsModel, resolveNarrationVoice, narrationVoiceSchema } from '../geminiTtsVoices';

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

// Google's real 429 body for the per-day limit (trimmed), as the 2.5 preview model returns it on Tier 1.
const dailyQuota = {
  error: {
    code: 429, status: 'RESOURCE_EXHAUSTED',
    details: [
      { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel', quotaValue: '100', quotaDimensions: { model: 'gemini-2.5-flash-tts' } }] },
      { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '53042s' },
    ],
  },
};

describe('model, audio format and quota errors', () => {
  afterEach(() => jest.restoreAllMocks());

  it('takes the model from the allowlist only', () => {
    expect(resolveGeminiTtsModel(undefined)).toBe(DEFAULT_GEMINI_TTS_MODEL);
    expect(resolveGeminiTtsModel(' gemini-3.8-flash-tts ')).toBe('gemini-3.8-flash-tts');
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(resolveGeminiTtsModel('../../v1/files?x=')).toBe(DEFAULT_GEMINI_TTS_MODEL);
  });

  it('keeps a WAV answer as it is and wraps PCM at the rate the answer names', () => {
    const wav = pcmToWav(pcm, 24000);
    expect(audioToWav(wav, 'audio/wav')).toBe(wav);
    expect(audioToWav(pcm, 'audio/L16;codec=pcm;rate=24000').readUInt32LE(24)).toBe(24000);
    expect(audioToWav(pcm, 'audio/L16;codec=pcm;rate=16000').readUInt32LE(24)).toBe(16000);
    expect(audioToWav(pcm, '').readUInt32LE(24)).toBe(24000);
  });

  it('names a used-up daily quota with its limit and the wait, and a per-minute limit as such', () => {
    const daily = describeQuota(dailyQuota);
    expect(daily.daily).toBe(true);
    expect(daily.message).toMatch(/100 requests a day for gemini-2\.5-flash-tts/);
    expect(daily.message).toMatch(/about 14\.7 h/);
    expect(describeQuota({ error: { details: [{ violations: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel' }] }] } }).daily).toBe(false);
    // A short retryDelay on a daily quota reads in minutes, never "0 h"; a broken details list is ignored.
    const soon = describeQuota({ error: { details: [null, { violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel', quotaValue: '100' }] }, { retryDelay: '41s' }] } });
    expect(soon.message).toMatch(/resets in about 1 min/);
    expect(soon.message).not.toMatch(/0 h/);
    expect(describeQuota(null).daily).toBe(false);
  });

  it('a used-up daily quota fails at once with that message, without retrying', async () => {
    const f = jest.spyOn(global, 'fetch').mockImplementation((async (url: string) =>
      String(url).includes('generativelanguage') ? { ok: false, status: 429, json: async () => dailyQuota } : miss()) as never);
    const run = synthesizeGeminiSpeech({ text: 'ქვოტა', voice: 'Aoede', blockKey: 'slide0', language: 'ka' });
    await expect(run).rejects.toMatchObject({ status: 429, message: expect.stringMatching(/daily quota is used up/) });
    expect(f.mock.calls.filter((c) => String(c[0]).includes('generativelanguage'))).toHaveLength(1);
  });

  it('accepts the WAV that the 3.x models return', async () => {
    const wav = pcmToWav(pcm, 24000);
    jest.spyOn(global, 'fetch').mockImplementation((async (url: string) =>
      String(url).includes('generativelanguage')
        ? { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/wav', data: wav.toString('base64') } }] } }] }) }
        : miss()) as never);
    const r = await synthesizeGeminiSpeech({ text: 'ვავ', voice: 'Aoede', blockKey: 'slide0', language: 'ka' });
    expect(r.wav.equals(wav)).toBe(true);
  });
});

describe('deadline for callers that answer an HTTP request (Media Studio)', () => {
  afterEach(() => jest.restoreAllMocks());
  const geminiCalls = (f: jest.SpyInstance) => f.mock.calls.filter((c) => String(c[0]).includes('generativelanguage'));

  it('makes no model call when the deadline leaves no time for one', async () => {
    const f = jest.spyOn(global, 'fetch').mockImplementation((async (url: string) => (String(url).includes('generativelanguage') ? geminiOk() : miss())) as never);
    const run = synthesizeGeminiSpeech({ text: 'დრო', voice: 'Aoede', blockKey: 'media-studio', language: 'ka', deadlineAt: Date.now() + 5_000 });
    await expect(run).rejects.toMatchObject({ status: 503, message: expect.stringMatching(/deadline/) });
    expect(geminiCalls(f)).toHaveLength(0);
  });

  it('stops retrying (and does not pause) once another try would not fit before the deadline', async () => {
    // 11 s: the first try fits (>= 10 s), but after its 1.5 s pause fewer than 10 s would be left for a second one.
    const f = jest.spyOn(global, 'fetch').mockImplementation((async (url: string) =>
      String(url).includes('generativelanguage') ? { ok: false, status: 503, json: async () => ({}) } : miss()) as never);
    const started = Date.now();
    const run = synthesizeGeminiSpeech({ text: 'ხელახლა', voice: 'Aoede', blockKey: 'media-studio', language: 'ka', deadlineAt: Date.now() + 11_000 });
    await expect(run).rejects.toMatchObject({ status: 503, message: expect.stringMatching(/after 1 attempt \(HTTP 503\)/) });
    expect(geminiCalls(f)).toHaveLength(1);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
