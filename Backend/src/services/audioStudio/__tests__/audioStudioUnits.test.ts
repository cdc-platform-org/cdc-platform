// The small pure parts of the Audio & Karaoke Studio's server side: job tokens (forging, editing, expiry), the environment
// switches (everything is OFF until configured, https only), and the transcription providers' answers turned into word times.
import { audioStudioLimits, lyricsProvider, stemsWorkerConfig } from '../config';
import { WORKER_JOB_ID, signJob, verifyJob, type JobClaims } from '../jobToken';
import { LyricsProviderError, spreadPhrase, transcribeWithWordTimes } from '../lyricsProviders';

const SECRET = 'a'.repeat(40);
const claims: JobClaims = { w: 'job_abc123', u: 'user-1', l: 'ledger-1', e: Date.now() + 60_000 };

describe('job tokens', () => {
  it('round-trips the claims', () => {
    expect(verifyJob(signJob(claims, SECRET), SECRET)).toEqual(claims);
    expect(verifyJob(signJob({ ...claims, l: null }, SECRET), SECRET)).toEqual({ ...claims, l: null });
  });

  it('rejects a token signed with another secret, an edited payload, a cut token and rubbish', () => {
    const token = signJob(claims, SECRET);
    expect(verifyJob(token, 'b'.repeat(40))).toBeNull();
    const [payload, signature] = token.split('.');
    const edited = Buffer.from(JSON.stringify({ ...claims, u: 'someone-else' })).toString('base64url');
    expect(verifyJob(`${edited}.${signature}`, SECRET)).toBeNull();
    expect(verifyJob(`${payload}.${signature.slice(0, -2)}`, SECRET)).toBeNull();
    expect(verifyJob(payload, SECRET)).toBeNull();
    expect(verifyJob('', SECRET)).toBeNull();
    expect(verifyJob('x.y.z', SECRET)).toBeNull();
    expect(verifyJob('a'.repeat(2000), SECRET)).toBeNull();
  });

  it('rejects an expired token', () => {
    const token = signJob({ ...claims, e: 1000 }, SECRET);
    expect(verifyJob(token, SECRET, 999)).not.toBeNull();
    expect(verifyJob(token, SECRET, 1000)).toBeNull();
  });

  it('rejects claims that are not what the server writes (a worker id that is not a plain id cannot reach a URL)', () => {
    for (const w of ['../etc/passwd', 'job/../x', 'a b', 'x', '']) {
      expect(verifyJob(signJob({ ...claims, w }, SECRET), SECRET)).toBeNull();
    }
    expect(WORKER_JOB_ID.test('7f3c9a1e-22b4-4c8d-9d3e-0a1b2c3d4e5f')).toBe(true);
    expect(verifyJob(signJob({ ...claims, u: '' }, SECRET), SECRET)).toBeNull();
    expect(verifyJob(signJob({ ...claims, e: Number.NaN }, SECRET), SECRET)).toBeNull();
  });
});

describe('what is switched on by the environment', () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; });

  const set = (values: Record<string, string>) => { for (const key of ['AUDIO_STEMS_WORKER_URL', 'AUDIO_STEMS_WORKER_KEY', 'AUDIO_STUDIO_JOB_SECRET']) delete process.env[key]; Object.assign(process.env, values); };

  it('the stem worker needs the URL, the key and a long secret, and https', () => {
    set({});
    expect(stemsWorkerConfig()).toBeNull();
    set({ AUDIO_STEMS_WORKER_URL: 'https://w.example.com/', AUDIO_STEMS_WORKER_KEY: 'k', AUDIO_STUDIO_JOB_SECRET: SECRET });
    expect(stemsWorkerConfig()).toEqual({ url: 'https://w.example.com', key: 'k', secret: SECRET });
    set({ AUDIO_STEMS_WORKER_URL: 'https://w.example.com', AUDIO_STEMS_WORKER_KEY: 'k', AUDIO_STUDIO_JOB_SECRET: 'short' });
    expect(stemsWorkerConfig()).toBeNull();
    set({ AUDIO_STEMS_WORKER_URL: 'https://w.example.com', AUDIO_STUDIO_JOB_SECRET: SECRET });
    expect(stemsWorkerConfig()).toBeNull();
  });

  it('plain http is refused except for a worker on this machine', () => {
    set({ AUDIO_STEMS_WORKER_URL: 'http://w.example.com', AUDIO_STEMS_WORKER_KEY: 'k', AUDIO_STUDIO_JOB_SECRET: SECRET });
    expect(stemsWorkerConfig()).toBeNull();
    set({ AUDIO_STEMS_WORKER_URL: 'http://localhost:8080', AUDIO_STEMS_WORKER_KEY: 'k', AUDIO_STUDIO_JOB_SECRET: SECRET });
    expect(stemsWorkerConfig()).not.toBeNull();
    set({ AUDIO_STEMS_WORKER_URL: 'http://localhost.evil.com', AUDIO_STEMS_WORKER_KEY: 'k', AUDIO_STUDIO_JOB_SECRET: SECRET });
    expect(stemsWorkerConfig()).toBeNull();
  });

  it('limits have sensible defaults and are clamped', () => {
    delete process.env.AUDIO_STUDIO_MAX_UPLOAD_MB;
    expect(audioStudioLimits().stemsUploadBytes).toBe(40 * 1024 * 1024);
    process.env.AUDIO_STUDIO_MAX_UPLOAD_MB = '100000';
    expect(audioStudioLimits().stemsUploadBytes).toBe(200 * 1024 * 1024);
    process.env.AUDIO_STUDIO_MAX_UPLOAD_MB = 'nonsense';
    expect(audioStudioLimits().stemsUploadBytes).toBe(40 * 1024 * 1024);
  });

  it('a job token ends before the worker forgets the results (the worker keeps them 45 minutes after the job finished)', () => {
    expect(audioStudioLimits().jobTtlMs).toBeLessThan(45 * 60 * 1000);
  });

  it('picks the lyrics provider: explicit choice, else Whisper, else Speech, else none', () => {
    for (const key of ['AZURE_OPENAI_ENDPOINT', 'AZURE_OPENAI_API_KEY', 'AUDIO_STUDIO_WHISPER_DEPLOYMENT', 'AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION', 'AUDIO_STUDIO_LYRICS_PROVIDER']) delete process.env[key];
    expect(lyricsProvider()).toBeNull();
    Object.assign(process.env, { AZURE_SPEECH_KEY: 'k', AZURE_SPEECH_REGION: 'westeurope' });
    expect(lyricsProvider()).toBe('speech');
    Object.assign(process.env, { AZURE_OPENAI_ENDPOINT: 'https://x.openai.azure.com', AZURE_OPENAI_API_KEY: 'k', AUDIO_STUDIO_WHISPER_DEPLOYMENT: 'whisper' });
    expect(lyricsProvider()).toBe('whisper');
    process.env.AUDIO_STUDIO_LYRICS_PROVIDER = 'speech';
    expect(lyricsProvider()).toBe('speech');
    delete process.env.AZURE_SPEECH_KEY;
    expect(lyricsProvider()).toBeNull(); // asked for Speech, which is not configured: not silently another service
  });
});

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
const wav = Buffer.alloc(64);

describe('transcription providers', () => {
  const saved = { ...process.env };
  beforeEach(() => {
    Object.assign(process.env, { AZURE_OPENAI_ENDPOINT: 'https://x.openai.azure.com/', AZURE_OPENAI_API_KEY: 'secret-key', AUDIO_STUDIO_WHISPER_DEPLOYMENT: 'whisper-1', AZURE_SPEECH_KEY: 'speech-key', AZURE_SPEECH_REGION: 'westeurope' });
  });
  afterEach(() => { process.env = { ...saved }; });

  it('Whisper: word times, with the key in the header and the language from the locale', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fake = ((url: string, init: RequestInit) => { calls.push({ url, init }); return json({ words: [{ word: ' Hello', start: 1, end: 1.4 }, { word: 'world', start: 1.5, end: 2 }] }); }) as unknown as typeof fetch;
    const result = await transcribeWithWordTimes('whisper', wav, 'ka-GE', fake);
    expect(result.words).toEqual([{ text: 'Hello', start: 1, end: 1.4 }, { text: 'world', start: 1.5, end: 2 }]);
    expect(calls[0].url).toBe('https://x.openai.azure.com/openai/deployments/whisper-1/audio/transcriptions?api-version=2024-06-01');
    expect((calls[0].init.headers as Record<string, string>)['api-key']).toBe('secret-key');
    const form = calls[0].init.body as FormData;
    expect(form.get('language')).toBe('ka');
    expect(form.get('response_format')).toBe('verbose_json');
    expect(form.get('timestamp_granularities[]')).toBe('word');
    expect(calls[0].init.redirect).toBe('error');
  });

  it('Whisper: segments only (an old API version) are spread over their time', async () => {
    const fake = (() => json({ segments: [{ text: ' one two', start: 10, end: 12 }] })) as unknown as typeof fetch;
    const result = await transcribeWithWordTimes('whisper', wav, null, fake);
    expect(result.words.map((w) => w.text)).toEqual(['one', 'two']);
    expect(result.words[0].start).toBe(10);
    expect(result.words[1].end).toBeCloseTo(12, 5);
  });

  it('Speech: word offsets in milliseconds become seconds, and the phrase is spread when a phrase has no words', async () => {
    let seen = '';
    const fake = ((url: string) => {
      seen = url;
      return json({ phrases: [
        { offsetMilliseconds: 1000, durationMilliseconds: 1000, text: 'a b', words: [{ text: 'a', offsetMilliseconds: 1000, durationMilliseconds: 400 }, { text: 'b', offsetMilliseconds: 1500, durationMilliseconds: 500 }] },
        { offsetMilliseconds: 5000, durationMilliseconds: 2000, text: 'no words here' },
      ] });
    }) as unknown as typeof fetch;
    const result = await transcribeWithWordTimes('speech', wav, 'en-US', fake);
    expect(seen).toContain('westeurope.api.cognitive.microsoft.com/speechtotext/transcriptions:transcribe');
    expect(result.words.slice(0, 2)).toEqual([{ text: 'a', start: 1, end: 1.4 }, { text: 'b', start: 1.5, end: 2 }]);
    expect(result.words.slice(2).map((w) => w.text)).toEqual(['no', 'words', 'here']);
    expect(result.words[2].start).toBe(5);
    expect(result.words[4].end).toBeCloseTo(7, 5);
  });

  it('nothing recognised is NO_SPEECH; a provider error is PROVIDER_FAILED and does not leak its answer', async () => {
    const empty = (() => json({ phrases: [] })) as unknown as typeof fetch;
    await expect(transcribeWithWordTimes('speech', wav, null, empty)).rejects.toMatchObject({ code: 'NO_SPEECH' });
    const failing = (() => json({ error: { message: 'the key sk-123 is wrong' } }, 401)) as unknown as typeof fetch;
    const error = await transcribeWithWordTimes('whisper', wav, null, failing).catch((e) => e);
    expect(error).toBeInstanceOf(LyricsProviderError);
    expect(error.code).toBe('PROVIDER_FAILED');
    expect(error.message).not.toContain('sk-123');
    const unreachable = (() => Promise.reject(new Error('ECONNRESET'))) as unknown as typeof fetch;
    await expect(transcribeWithWordTimes('whisper', wav, null, unreachable)).rejects.toMatchObject({ code: 'PROVIDER_FAILED' });
  });

  it('drops empty words and caps the number of words', async () => {
    const many = Array.from({ length: 7000 }, (_, i) => ({ word: `w${i}`, start: i, end: i + 0.5 }));
    const fake = (() => json({ words: [{ word: '  ', start: 0, end: 1 }, ...many] })) as unknown as typeof fetch;
    const result = await transcribeWithWordTimes('whisper', wav, null, fake);
    expect(result.words).toHaveLength(6000);
    expect(result.words[0].text).toBe('w0');
  });

  it('word times are kept inside the recording: negative and too-late times are clamped, end is never before start', async () => {
    const odd = [{ word: 'early', start: -5, end: -2 }, { word: 'fine', start: 2, end: 3 }, { word: 'late', start: 59, end: 400 }, { word: 'past', start: 90, end: 95 }];
    const fake = (() => json({ words: odd })) as unknown as typeof fetch;
    const result = await transcribeWithWordTimes('whisper', wav, null, fake, 60);
    expect(result.words).toEqual([
      { text: 'early', start: 0, end: 0 }, { text: 'fine', start: 2, end: 3 }, { text: 'late', start: 59, end: 60 }, { text: 'past', start: 60, end: 60 },
    ]);
  });

  it('spreadPhrase never makes a word shorter than the minimum and fills the span', () => {
    const words = spreadPhrase('aa bbbb', 1, 1.01);
    expect(words[words.length - 1].end).toBeGreaterThanOrEqual(1 + 0.08 * 2 - 1e-9);
    expect(spreadPhrase('   ', 0, 1)).toEqual([]);
  });
});
