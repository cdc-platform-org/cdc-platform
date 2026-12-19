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

jest.mock('../../middleware/auth', () => ({ authenticate: (req: { user?: unknown }, _res: unknown, next: () => void) => { req.user = { id: 'u1' }; next(); } }));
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
  geminiSpeechWav: (...a: unknown[]) => (geminiWav as (...x: unknown[]) => unknown)(...a),
  transcodeWav: (...a: unknown[]) => (transcode as (...x: unknown[]) => unknown)(...a),
}));

import ttsRouter from '../tts';
import { GEMINI_TTS_LIVE_MODEL } from '../../services/ai/geminiTtsVoices';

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
});
