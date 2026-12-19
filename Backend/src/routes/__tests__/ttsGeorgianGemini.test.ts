// Georgian TTS outside the videos is Gemini only (owner rule 2026-12-19): the public read-aloud endpoint and Media Studio never send a
// Georgian text to Azure, and refuse with 501 when Gemini is missing instead of falling back. Providers and auth are mocked.
import express from 'express';
import 'express-async-errors';
import { Server } from 'http';
import { AddressInfo } from 'net';

let geminiReady = true;
let azureReady = true;
const azureSynth = jest.fn(async () => Buffer.from('azure-mp3'));
const azureVoices = jest.fn(async () => [
  { shortName: 'ka-GE-EkaNeural', locale: 'ka-GE', displayName: 'Eka', localName: 'ეკა', gender: 'Female', styles: [] },
  { shortName: 'en-US-JennyNeural', locale: 'en-US', displayName: 'Jenny', localName: 'Jenny', gender: 'Female', styles: [] },
]);
const geminiSynth = jest.fn(async () => ({ wav: Buffer.from('RIFF-ka'), cached: false }));
const geminiWav = jest.fn(async (_p: Record<string, unknown>) => Buffer.from('RIFF-long'));
const transcode = jest.fn(async (_wav: Buffer, _opts: Record<string, unknown>) => Buffer.from('ka-mp3'));

// The signed-in user is u1 unless a test names another one in x-test-user (per-user read-aloud share).
jest.mock('../../middleware/auth', () => ({ authenticate: (req: { user?: unknown; headers: Record<string, unknown> }, _res: unknown, next: () => void) => { req.user = { id: (req.headers['x-test-user'] as string | undefined) ?? 'u1' }; next(); } }));
jest.mock('../../services/marketplace/digitalToolAccessService', () => ({ requireDigitalToolAccess: () => (_req: unknown, _res: unknown, next: () => void) => next() }));
jest.mock('../../middleware/rateLimit', () => ({ rateLimit: () => (_req: unknown, _res: unknown, next: () => void) => next() }));
jest.mock('../../services/ai/azureSpeechService', () => ({
  ...jest.requireActual('../../services/ai/azureSpeechService'),
  isTtsConfigured: () => azureReady,
  synthesizeSpeech: (...a: unknown[]) => (azureSynth as (...x: unknown[]) => unknown)(...a),
  listVoices: () => azureVoices(),
}));
jest.mock('../../services/ai/geminiTtsService', () => ({
  ...jest.requireActual('../../services/ai/geminiTtsService'),
  isGeminiTtsConfigured: () => geminiReady,
  synthesizeGeminiSpeech: (...a: unknown[]) => (geminiSynth as (...x: unknown[]) => unknown)(...a),
}));
jest.mock('../../services/ai/geminiSpeech', () => ({
  // The real GEMINI_PIECE_LIMIT: routes/tts.ts takes its Georgian Media Studio cap from it.
  ...jest.requireActual('../../services/ai/geminiSpeech'),
  geminiSpeechWav: (...a: unknown[]) => (geminiWav as (...x: unknown[]) => unknown)(...a),
  transcodeWav: (...a: unknown[]) => (transcode as (...x: unknown[]) => unknown)(...a),
}));

import ttsRouter, { GEORGIAN_STUDIO_GEMINI_MS, MAX_GEORGIAN_STUDIO_TEXT, MIN_GEORGIAN_SHARE, READ_ALOUD_USER_DAILY_CALLS, createDailyCallBudget, createPerUserDailyCap, georgianShare } from '../tts';
import { GEMINI_TTS_LIVE_MODEL } from '../../services/ai/geminiTtsVoices';
import { GEMINI_PIECE_LIMIT } from '../../services/ai/geminiSpeech';

let server: Server;
let base: string;
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/tts', ttsRouter);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/tts`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => { geminiReady = true; azureReady = true; [azureSynth, azureVoices, geminiSynth, geminiWav, transcode].forEach((m) => m.mockClear()); });

const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

describe('POST /read-aloud (Georgian read-aloud, public)', () => {
  it('speaks the text with Gemini (live model, cached by text) and returns a WAV', async () => {
    const res = await post('/read-aloud', { text: 'გამარჯობა, მე ვარ აია.' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('audio/mpeg');
    expect(geminiSynth).toHaveBeenCalledWith(expect.objectContaining({ text: 'გამარჯობა, მე ვარ აია.', language: 'ka', blockKey: 'read-aloud', model: GEMINI_TTS_LIVE_MODEL, voice: 'Aoede' }));
    expect(azureSynth).not.toHaveBeenCalled();
  });

  it('refuses text that is too long or empty, and answers 501 without Gemini', async () => {
    expect((await post('/read-aloud', { text: 'ა'.repeat(1600) })).status).toBe(400);
    expect((await post('/read-aloud', { text: '   ' })).status).toBe(400);
    // Not Georgian: refused, so the endpoint is no free TTS for any language.
    expect((await post('/read-aloud', { text: 'Hello there, read this for free please.' })).status).toBe(400);
    geminiReady = false;
    expect((await post('/read-aloud', { text: 'გამარჯობა' })).status).toBe(501);
    expect(geminiSynth).not.toHaveBeenCalled();
  });

  it('speaks a Georgian chunk full of English terms and code, but still refuses barely-Georgian text', async () => {
    // A tutor answer about React: about a third of its letters are Georgian. The old 50% rule answered 400 here.
    const mixed = 'ფუნქცია useState აბრუნებს state-ს და setState ფუნქციას: const [count, setCount] = useState(0);';
    expect(georgianShare(mixed)).toBeGreaterThanOrEqual(MIN_GEORGIAN_SHARE);
    expect(georgianShare(mixed)).toBeLessThan(0.5);
    expect((await post('/read-aloud', { text: mixed })).status).toBe(200);
    // One Georgian word in an English paragraph is not a Georgian text: the endpoint stays no free TTS for other languages.
    const english = 'Please read this whole English paragraph aloud for me, და thanks a lot for doing it.';
    expect(georgianShare(english)).toBeLessThan(MIN_GEORGIAN_SHARE);
    expect((await post('/read-aloud', { text: english })).status).toBe(400);
  });
});

describe('createDailyCallBudget (read-aloud budget: per instance, in memory)', () => {
  it('counts only calls that returned audio, holds running calls, and starts again each day', () => {
    let day = '2026-12-19';
    const budget = createDailyCallBudget(2, () => day);
    budget.reserve();
    budget.release(false); // the Gemini call failed: the day keeps its budget
    expect(budget.snapshot()).toMatchObject({ used: 0, inFlight: 0 });
    budget.reserve();
    budget.reserve(); // two calls running at once hold the whole day: "busy", not "tomorrow", since they may still fail
    expect(() => budget.reserve()).toThrow(expect.objectContaining({ status: 429, message: expect.stringMatching(/busy right now/) }));
    budget.release(true);
    budget.release(true);
    expect(budget.snapshot()).toMatchObject({ used: 2, inFlight: 0 });
    expect(() => budget.reserve()).toThrow(/today's limit/);
    day = '2026-12-20';
    expect(() => budget.reserve()).not.toThrow();
    expect(budget.snapshot()).toMatchObject({ day: '2026-12-20', used: 0, inFlight: 1 });
  });
});

describe('POST /read-aloud: a failed Gemini call does not use up the day', () => {
  it('with a cap of 2, a failed call is free, while a call that returned audio counts even if ffmpeg fails after it', async () => {
    const previous = process.env.READ_ALOUD_DAILY_CALLS;
    process.env.READ_ALOUD_DAILY_CALLS = '2';
    let router: express.Router | undefined;
    let FreshGeminiTtsError: typeof import('../../services/ai/geminiTtsService').GeminiTtsError | undefined;
    // A fresh copy of the route reads the cap of 1 and starts with an empty budget; its error class is the one it checks against.
    jest.isolateModules(() => {
      // The fresh copy of express needs the async-error patch too, or a thrown ffmpeg error would leave the request hanging.
      require('express-async-errors');
      router = require('../tts').default;
      FreshGeminiTtsError = require('../../services/ai/geminiTtsService').GeminiTtsError;
    });
    if (previous === undefined) delete process.env.READ_ALOUD_DAILY_CALLS;
    else process.env.READ_ALOUD_DAILY_CALLS = previous;

    const app = express();
    app.use(express.json());
    app.use('/api/tts', router!);
    const fresh = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const url = `http://127.0.0.1:${(fresh.address() as AddressInfo).port}/api/tts/read-aloud`;
    const send = (text: string) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
    try {
      geminiSynth.mockImplementationOnce((async (p: { onCacheMiss?: () => void }) => {
        p.onCacheMiss?.();
        throw new FreshGeminiTtsError!('Gemini TTS failed after 3 attempts (timed out).', 503);
      }) as never);
      expect((await send('პირველი ტექსტი')).status).toBe(503);
      geminiSynth.mockImplementation((async (p: { onCacheMiss?: () => void }) => {
        p.onCacheMiss?.();
        return { wav: Buffer.from('RIFF'), cached: false };
      }) as never);
      expect((await send('მეორე ტექსტი')).status).toBe(200);
      transcode.mockImplementationOnce(async () => { throw new Error('ffmpeg could not convert the speech (exit 1)'); });
      expect((await send('მესამე ტექსტი')).status).toBe(500);
      const refused = await send('მეოთხე ტექსტი');
      expect(refused.status).toBe(429);
      expect(((await refused.json()) as { message: string }).message).toMatch(/today's limit/);
    } finally {
      await new Promise<void>((resolve) => fresh.close(() => resolve()));
    }
  });
});

describe('createPerUserDailyCap (one user\'s share of the read-aloud day)', () => {
  it('is off by default, so nothing changes until READ_ALOUD_USER_DAILY_CALLS is set', () => {
    expect(READ_ALOUD_USER_DAILY_CALLS).toBe(0);
    const off = createPerUserDailyCap(0);
    for (let i = 0; i < 100; i++) { off.reserve('u1'); off.release('u1', true); }
    expect(off.snapshot('u1')).toMatchObject({ used: 0, inFlight: 0 });
  });

  it('caps each user separately, counts only calls that returned audio, holds running calls, and starts again each day', () => {
    let day = '2026-12-19';
    const cap = createPerUserDailyCap(2, () => day);
    cap.reserve('u1');
    cap.release('u1', false); // Gemini failed: the user keeps the share
    cap.reserve('u1');
    cap.reserve('u1');
    expect(() => cap.reserve('u1')).toThrow(expect.objectContaining({ status: 429, message: expect.stringMatching(/still being prepared/) }));
    cap.release('u1', true);
    cap.release('u1', true);
    expect(() => cap.reserve('u1')).toThrow(/today's Georgian read-aloud/);
    expect(() => cap.reserve('u2')).not.toThrow(); // another reader still has a full share
    day = '2026-12-20';
    expect(() => cap.reserve('u1')).not.toThrow();
    expect(cap.snapshot('u1')).toMatchObject({ day: '2026-12-20', used: 0, inFlight: 1 });
  });
});

describe('POST /read-aloud per-user share', () => {
  it('refuses a user past the share without spending a global slot, so other readers still get the day', async () => {
    const previous = { day: process.env.READ_ALOUD_DAILY_CALLS, user: process.env.READ_ALOUD_USER_DAILY_CALLS };
    process.env.READ_ALOUD_DAILY_CALLS = '2';
    process.env.READ_ALOUD_USER_DAILY_CALLS = '1';
    let router: express.Router | undefined;
    jest.isolateModules(() => {
      require('express-async-errors');
      router = require('../tts').default;
    });
    for (const [key, value] of [['READ_ALOUD_DAILY_CALLS', previous.day], ['READ_ALOUD_USER_DAILY_CALLS', previous.user]] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }

    const app = express();
    app.use(express.json());
    app.use('/api/tts', router!);
    const fresh = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const url = `http://127.0.0.1:${(fresh.address() as AddressInfo).port}/api/tts/read-aloud`;
    const send = (user: string, text: string) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-test-user': user }, body: JSON.stringify({ text }) });
    geminiSynth.mockImplementation((async (p: { onCacheMiss?: () => void; text: string }) => {
      if (p.text === 'ქეში') return { wav: Buffer.from('RIFF'), cached: true };
      p.onCacheMiss?.();
      return { wav: Buffer.from('RIFF'), cached: false };
    }) as never);
    try {
      expect((await send('u1', 'პირველი ტექსტი')).status).toBe(200);
      const own = await send('u1', 'მეორე ტექსტი');
      expect(own.status).toBe(429);
      expect(((await own.json()) as { message: string }).message).toMatch(/today's Georgian read-aloud/);
      expect((await send('u1', 'ქეში')).status).toBe(200); // cached audio is free
      // The refused call gave its global slot back: the second of the 2 global calls still goes to another reader.
      expect((await send('u2', 'მესამე ტექსტი')).status).toBe(200);
      const global = await send('u3', 'მეოთხე ტექსტი');
      expect(global.status).toBe(429);
      expect(((await global.json()) as { message: string }).message).toMatch(/reached today's limit/);
    } finally {
      geminiSynth.mockReset();
      geminiSynth.mockImplementation(async () => ({ wav: Buffer.from('RIFF-ka'), cached: false }));
      await new Promise<void>((resolve) => fresh.close(() => resolve()));
    }
  });
});

describe('POST /read-aloud daily budget', () => {
  it('refuses uncached texts past the daily cap but still serves cached ones', async () => {
    const { READ_ALOUD_DAILY_CALLS } = jest.requireActual('../tts') as { READ_ALOUD_DAILY_CALLS: number };
    let calls = 0;
    geminiSynth.mockImplementation((async (p: { onCacheMiss?: () => void; text: string }) => {
      if (p.text === 'ქეში') return { wav: Buffer.from('RIFF'), cached: true };
      p.onCacheMiss?.();
      calls += 1;
      return { wav: Buffer.from('RIFF'), cached: false };
    }) as never);
    const statuses: number[] = [];
    for (let i = 0; i <= READ_ALOUD_DAILY_CALLS + 1; i++) statuses.push((await post('/read-aloud', { text: `ტექსტი ${i}` })).status);
    expect(calls).toBeLessThanOrEqual(READ_ALOUD_DAILY_CALLS);
    expect(statuses.at(-1)).toBe(429);
    expect((await post('/read-aloud', { text: 'ქეში' })).status).toBe(200);
  });
});

describe('Media Studio', () => {
  it('lists the Gemini voices for Georgian instead of the Azure ka-GE voices', async () => {
    const { data } = (await (await fetch(base + '/voices')).json()) as { data: { shortName: string; locale: string }[] };
    const ka = data.filter((v) => v.locale === 'ka-GE').map((v) => v.shortName);
    expect(ka).toEqual(['gemini-Aoede', 'gemini-Kore', 'gemini-Sulafat', 'gemini-Charon']);
    expect(data.some((v) => v.shortName === 'en-US-JennyNeural')).toBe(true);
  });

  it('still lists the Gemini Georgian voices when Azure is not configured', async () => {
    azureReady = false;
    const res = await fetch(base + '/voices');
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: unknown[] }).data).toHaveLength(4);
  });

  it('speaks a Georgian voice (also a stale ka-GE Azure one) with Gemini as MP3 at the asked speed', async () => {
    for (const voiceShortName of ['gemini-Kore', 'ka-GE-EkaNeural']) {
      const res = await post('/synthesize', { text: 'ქართული ტექსტი.', voiceShortName, voiceLocale: 'ka-GE', speed: 1.25 });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('audio/mpeg');
    }
    expect(geminiWav.mock.calls[0][0]).toMatchObject({ text: 'ქართული ტექსტი.', voice: 'Kore', blockKey: 'media-studio' });
    expect(geminiWav.mock.calls[1][0]).toMatchObject({ voice: 'Aoede' });
    expect(transcode.mock.calls[0][1]).toEqual({ to: 'mp3', tempo: 1.25 });
    expect(azureSynth).not.toHaveBeenCalled();
  });

  it('keeps other languages on Azure, caps Georgian text, and answers 501 for Georgian without Gemini', async () => {
    expect((await post('/synthesize', { text: 'Hello.', voiceShortName: 'en-US-JennyNeural', voiceLocale: 'en-US' })).status).toBe(200);
    expect(azureSynth).toHaveBeenCalledTimes(1);
    expect((await post('/synthesize', { text: 'ა'.repeat(3001), voiceShortName: 'gemini-Aoede', voiceLocale: 'ka-GE' })).status).toBe(400);
    geminiReady = false;
    expect((await post('/synthesize', { text: 'ტექსტი', voiceShortName: 'gemini-Aoede', voiceLocale: 'ka-GE' })).status).toBe(501);
    expect(geminiWav).not.toHaveBeenCalled();
  });

  it('caps Georgian narration at one Gemini piece, so a request is one Pro call and not three in a row', async () => {
    expect(MAX_GEORGIAN_STUDIO_TEXT).toBe(GEMINI_PIECE_LIMIT);
    const over = await post('/synthesize', { text: 'ა'.repeat(MAX_GEORGIAN_STUDIO_TEXT + 1), voiceShortName: 'gemini-Aoede', voiceLocale: 'ka-GE' });
    expect(over.status).toBe(400);
    expect(((await over.json()) as { message: string }).message).toContain(String(MAX_GEORGIAN_STUDIO_TEXT));
    expect(geminiWav).not.toHaveBeenCalled();
    const before = Date.now();
    expect((await post('/synthesize', { text: 'ა'.repeat(MAX_GEORGIAN_STUDIO_TEXT), voiceShortName: 'gemini-Aoede', voiceLocale: 'ka-GE' })).status).toBe(200);
    expect(geminiWav).toHaveBeenCalledTimes(1);
    // The model call's retries are bounded so the answer comes before the client's 180 s timeout.
    const { deadlineAt } = geminiWav.mock.calls[0][0] as { deadlineAt: number };
    expect(GEORGIAN_STUDIO_GEMINI_MS).toBeLessThan(180_000);
    expect(deadlineAt).toBeGreaterThanOrEqual(before + GEORGIAN_STUDIO_GEMINI_MS);
    expect(deadlineAt).toBeLessThanOrEqual(Date.now() + GEORGIAN_STUDIO_GEMINI_MS);
  });
});
