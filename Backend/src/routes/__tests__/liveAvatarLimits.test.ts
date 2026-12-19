// Aia avatar usage ledger + limits, against the real test DB with Simli / Azure
// mocked at their module boundary. Proves the limits hold ON THE API (429 +
// code + suggest), that video seconds are metered from the server clock, and
// that the three cost components are recorded separately and as a USD total.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import liveAvatarRouter from '../liveAvatar';
import { errorHandler } from '../../middleware/errorHandler';
import { LANGUAGE_TEACHER_LIMITS } from '../../config/languageTeacher';
import { AzureSpeechError, synthesizeSpeech } from '../../services/ai/azureSpeechService';
import { recognizeShortAudio } from '../../services/ai/azureSttService';
import { geminiSpeechWav, transcodeWav } from '../../services/ai/geminiSpeech';
import { GEMINI_TTS_LIVE_MODEL } from '../../services/ai/geminiTtsVoices';
import { PRICING_USD } from '../../config/languageTeacher';
import { createAvatarSession } from '../../services/liveAvatar/simliSession';
import { getDailyRow, getUsageSnapshot, recordUsage } from '../../services/liveAvatar/usageLedger';
import { usageDayKey } from '../../services/liveAvatar/usageCost';
import { endVideoSession, heartbeatVideoSession, settleStaleSessions, startVideoSession } from '../../services/liveAvatar/videoSessions';

jest.mock('../../services/liveAvatar/simliSession', () => ({
  ...jest.requireActual('../../services/liveAvatar/simliSession'),
  isSimliConfigured: () => true,
  createAvatarSession: jest.fn(async (max: number) => ({ sessionToken: 'tok', maxIdleSeconds: 75, maxSessionSeconds: max })),
}));
jest.mock('../../services/ai/azureSpeechService', () => ({
  ...jest.requireActual('../../services/ai/azureSpeechService'),
  isTtsConfigured: () => true,
  synthesizeSpeech: jest.fn(async () => Buffer.from([1, 2, 3, 4])),
}));
let geminiReady = true;
jest.mock('../../services/ai/geminiTtsService', () => ({
  ...jest.requireActual('../../services/ai/geminiTtsService'),
  isGeminiTtsConfigured: () => geminiReady,
}));
jest.mock('../../services/ai/geminiSpeech', () => ({
  geminiSpeechWav: jest.fn(async () => Buffer.from('RIFFwav')),
  transcodeWav: jest.fn(async () => Buffer.from([9, 9, 9, 9])),
}));
jest.mock('../../services/ai/azureSttService', () => ({
  ...jest.requireActual('../../services/ai/azureSttService'),
  recognizeShortAudio: jest.fn(async () => ({ text: 'guten tag' })),
}));

const tts = jest.mocked(synthesizeSpeech);
const geminiWav = jest.mocked(geminiSpeechWav);
const transcode = jest.mocked(transcodeWav);
const stt = jest.mocked(recognizeShortAudio);
const simli = jest.mocked(createAvatarSession);

const ORIGINAL_LIMITS = { ...LANGUAGE_TEACHER_LIMITS };
const users: string[] = [];
let server: Server;
let base: string;
let n = 0;

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/live-avatar', liveAvatarRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  Object.assign(LANGUAGE_TEACHER_LIMITS, ORIGINAL_LIMITS);
  jest.clearAllMocks();
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.user.deleteMany({ where: { id: { in: users } } }); // usage rows + sessions cascade
  await prisma.$disconnect();
});

async function admin() {
  const u = await createUser({ role: 'Student', adminRole: 'MANAGER' });
  users.push(u.id);
  return u;
}
type User = Awaited<ReturnType<typeof admin>>;

function token(user: User) {
  return jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
}
async function call(user: User | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.20.${++n % 250}`, ...(user ? { Authorization: `Bearer ${token(user)}` } : {}), ...headers },
    ...(body !== undefined ? { body: typeof body === 'string' || Buffer.isBuffer(body) ? (body as never) : JSON.stringify(body) } : {}),
  });
}

// Tbilisi noon of the current usage day: video tests inject their own clock and must stay inside one usage day.
const NOON = new Date(usageDayKey().getTime() + 8 * 3600 * 1000);
const at = (seconds: number) => new Date(NOON.getTime() + seconds * 1000);

function wav(seconds: number, sampleRate = 16000): Buffer {
  const data = Buffer.alloc(Math.round(seconds * sampleRate * 2));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/** A WAV built from explicit chunks, so a test can lie in the header the way a hostile client would. */
function wavFromChunks(chunks: [string, Buffer][]): Buffer {
  const body = Buffer.concat(
    chunks.map(([id, data]) => {
      const head = Buffer.alloc(8);
      head.write(id, 0);
      head.writeUInt32LE(data.length, 4);
      return Buffer.concat([head, data]);
    })
  );
  const riff = Buffer.alloc(12);
  riff.write('RIFF', 0);
  riff.writeUInt32LE(4 + body.length, 4);
  riff.write('WAVE', 8);
  return Buffer.concat([riff, body]);
}
const FMT_16K_MONO = (() => {
  const b = Buffer.alloc(16);
  b.writeUInt16LE(1, 0);
  b.writeUInt16LE(1, 2);
  b.writeUInt32LE(16000, 4);
  b.writeUInt32LE(32000, 8);
  b.writeUInt16LE(2, 12);
  b.writeUInt16LE(16, 14);
  return b;
})();

describe('access', () => {
  it('needs a login and an admin tier', async () => {
    expect((await call(null, 'GET', '/api/live-avatar/config')).status).toBe(401);
    const student = await createUser({ role: 'Student' });
    users.push(student.id);
    expect((await call(student, 'GET', '/api/live-avatar/config')).status).toBe(403);
    expect((await call(student, 'POST', '/api/live-avatar/speech', { text: 'hi', lang: 'en' })).status).toBe(403);
  });
});

describe('POST /speech — Georgian is Gemini TTS only', () => {
  beforeEach(() => { geminiReady = true; geminiWav.mockClear(); transcode.mockClear(); });

  it('speaks ka with the live Gemini model as 16 kHz PCM, never Azure, and bills it at the Gemini rate', async () => {
    const user = await admin();
    const res = await call(user, 'POST', '/api/live-avatar/speech', { text: 'გამარჯობა', lang: 'ka', speed: 'slow' });
    expect(res.status).toBe(200);
    expect(tts).not.toHaveBeenCalled();
    expect(geminiWav.mock.calls[0][0]).toMatchObject({ text: 'გამარჯობა', model: GEMINI_TTS_LIVE_MODEL });
    expect(transcode.mock.calls[0][1]).toMatchObject({ to: 'pcm16k' });
    expect(transcode.mock.calls[0][1].tempo).toBeLessThan(1);
    const chars = (await getUsageSnapshot(user.id)).usage.ttsChars;
    expect(chars).toBe(Math.ceil((9 * PRICING_USD.speech.geminiTtsPerMillionChars) / PRICING_USD.speech.ttsPerMillionChars));
  });

  it('answers 501 for ka without a Gemini key instead of falling back to Azure', async () => {
    geminiReady = false;
    const user = await admin();
    const res = await call(user, 'POST', '/api/live-avatar/speech', { text: 'გამარჯობა', lang: 'ka' });
    expect(res.status).toBe(501);
    expect(tts).not.toHaveBeenCalled();
    expect(geminiWav).not.toHaveBeenCalled();
  });
});

describe('POST /speech — TTS metering and limits', () => {
  it('records characters and the speech cost, separate from the other components', async () => {
    const user = await admin();
    const res = await call(user, 'POST', '/api/live-avatar/speech', { text: 'Guten Tag', lang: 'de' });
    expect(res.status).toBe(200);
    expect(tts.mock.calls[0][0]).toMatchObject({ voiceShortName: 'de-DE-KatjaNeural', voiceLocale: 'de-DE', speed: 1 });
    const usage = await getUsageSnapshot(user.id);
    expect(usage.usage.ttsChars).toBe(9);
    expect(usage.costUsd.speech).toBeGreaterThan(0);
    expect(usage.costUsd.llm).toBe(0);
    expect(usage.costUsd.video).toBe(0);
    expect(usage.costUsd.total).toBe(usage.costUsd.speech);
  });

  it('uses the slow tempo of the target language and bills Chinese characters twice', async () => {
    const user = await admin();
    await call(user, 'POST', '/api/live-avatar/speech', { text: '你好', lang: 'zh', speed: 'slow' });
    expect(tts.mock.calls[0][0]).toMatchObject({ voiceShortName: 'zh-CN-XiaoxiaoNeural', speed: 0.7 });
    expect((await getUsageSnapshot(user.id)).usage.ttsChars).toBe(4);
  });

  it('answers 429 TTS_LIMIT (suggest: text) once the daily character budget is used up — and does not call Azure', async () => {
    LANGUAGE_TEACHER_LIMITS.dailyTtsChars = 20;
    const user = await admin();
    expect((await call(user, 'POST', '/api/live-avatar/speech', { text: 'twelve chars', lang: 'en' })).status).toBe(200);
    const blocked = await call(user, 'POST', '/api/live-avatar/speech', { text: 'twelve chars', lang: 'en' });
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({ code: 'TTS_LIMIT', suggest: 'text' });
    expect(tts).toHaveBeenCalledTimes(1);
    expect((await getUsageSnapshot(user.id)).usage.ttsChars).toBe(12);
  });

  it('gives the budget back when Azure fails', async () => {
    const user = await admin();
    tts.mockRejectedValueOnce(new AzureSpeechError('boom', 503));
    const res = await call(user, 'POST', '/api/live-avatar/speech', { text: 'Hello there', lang: 'en' });
    expect(res.status).toBe(503);
    const usage = await getUsageSnapshot(user.id);
    expect(usage.usage.ttsChars).toBe(0);
    expect(usage.costUsd.total).toBe(0);
  });

  it('answers 429 COST_CAP when the combined daily cost is reached, whichever component caused it', async () => {
    LANGUAGE_TEACHER_LIMITS.maxDailyCostUsdPerUser = 0.0001; // 100 micro-USD
    const user = await admin();
    // 7 000 chars of TTS = $0.112, far over the cap, but the check happens before the next call.
    expect((await call(user, 'POST', '/api/live-avatar/speech', { text: 'x'.repeat(1400), lang: 'en' })).status).toBe(200);
    const blocked = await call(user, 'POST', '/api/live-avatar/speech', { text: 'hello', lang: 'en' });
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({ code: 'COST_CAP', suggest: 'text' });
  });

  it('rejects an unsupported language and an over-long text with 400', async () => {
    const user = await admin();
    expect((await call(user, 'POST', '/api/live-avatar/speech', { text: 'hi', lang: 'xx' })).status).toBe(400);
    expect((await call(user, 'POST', '/api/live-avatar/speech', { text: 'x'.repeat(LANGUAGE_TEACHER_LIMITS.maxSpeechCharsPerRequest + 1), lang: 'en' })).status).toBe(400);
  });
});

describe('POST /stt', () => {
  const sttPost = (user: User, lang: string, body: Buffer, type = 'audio/wav') => call(user, 'POST', `/api/live-avatar/stt?lang=${lang}`, body, { 'Content-Type': type });

  it('returns the transcript and records the audio seconds', async () => {
    const user = await admin();
    const res = await sttPost(user, 'de', wav(2.2));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { text: 'guten tag' } });
    expect(stt.mock.calls[0][0].locale).toBe('de-DE');
    const usage = await getUsageSnapshot(user.id);
    expect(usage.usage.sttSeconds).toBe(3);
    expect(usage.costUsd.speech).toBeGreaterThan(0);
  });

  it('rejects wrong format, garbage bytes, unsupported language and too-long clips without calling Azure', async () => {
    const user = await admin();
    expect((await sttPost(user, 'de', wav(1, 44100))).status).toBe(400);
    expect((await sttPost(user, 'de', Buffer.from('not a wav at all, definitely not'))).status).toBe(400);
    // Too long: the body parser already refuses it (413) before Azure is ever involved.
    expect((await sttPost(user, 'de', wav(LANGUAGE_TEACHER_LIMITS.sttMaxClipSeconds + 5))).status).toBe(413);
    expect((await sttPost(user, 'xx', wav(1))).status).toBe(400);
    expect(stt).not.toHaveBeenCalled();
  });
});

describe('POST /stt - what is billed is what is forwarded', () => {
  const sttPost = (user: User, body: Buffer) => call(user, 'POST', '/api/live-avatar/stt?lang=de', body, { 'Content-Type': 'audio/wav' });

  it('forwards only the measured PCM under a fresh header: a data chunk that understates its size cannot smuggle extra audio to Azure', async () => {
    const user = await admin();
    // Header says 0.1 s of audio (3200 bytes) but 5 s of PCM follow it.
    const sneaky = wavFromChunks([['fmt ', FMT_16K_MONO], ['data', Buffer.alloc(160_000)]]);
    sneaky.writeUInt32LE(3200, sneaky.indexOf('data') + 4);
    const res = await sttPost(user, sneaky);
    expect(res.status).toBe(200);
    const forwarded = stt.mock.calls[0][0].wav;
    expect(forwarded.length).toBe(44 + 3200);
    expect(forwarded.toString('ascii', 0, 4)).toBe('RIFF');
    expect((await getUsageSnapshot(user.id)).usage.sttSeconds).toBe(1); // 0.1 s, rounded up to a second
  });

  it('rejects an empty recording and a second fmt chunk (which could make the header lie about the format)', async () => {
    const user = await admin();
    expect((await sttPost(user, wavFromChunks([['fmt ', FMT_16K_MONO], ['data', Buffer.alloc(0)]]))).status).toBe(400);
    expect((await sttPost(user, wavFromChunks([['fmt ', FMT_16K_MONO], ['fmt ', FMT_16K_MONO], ['data', Buffer.alloc(32000)]]))).status).toBe(400);
    expect(stt).not.toHaveBeenCalled();
  });
});

describe('video metering (server clock)', () => {
  it('counts active seconds from heartbeats and the end, and prices them in USD', async () => {
    const user = await admin();
    const { sessionId, maxSeconds } = await startVideoSession(user.id, at(0));
    expect(maxSeconds).toBe(LANGUAGE_TEACHER_LIMITS.videoMaxSessionSeconds);

    expect(await heartbeatVideoSession(user.id, sessionId, at(15))).toMatchObject({ stop: null });
    await heartbeatVideoSession(user.id, sessionId, at(30));
    expect((await getDailyRow(user.id, at(31)))?.videoSeconds).toBe(30);

    await endVideoSession(user.id, sessionId, 'idle', at(45));
    await endVideoSession(user.id, sessionId, 'idle', at(90)); // idempotent: no extra seconds
    const row = await getDailyRow(user.id, at(100));
    expect(row?.videoSeconds).toBe(45);
    expect(row?.videoCostMicroUsd).toBe(37_500); // 45 s * $0.05/min
    expect(row?.totalCostMicroUsd).toBe(37_500);
    expect(await prisma.avatarVideoSession.findUnique({ where: { id: sessionId } })).toMatchObject({ endReason: 'idle', countedSeconds: 45 });
  });

  it('bills the WHOLE token when a session goes silent without an end - skipping heartbeats is not a way to stream for free', async () => {
    const user = await admin();
    const { sessionId, maxSeconds } = await startVideoSession(user.id, at(0));
    await heartbeatVideoSession(user.id, sessionId, at(15));
    await settleStaleSessions(user.id, at(3000)); // an hour later, nothing ever came
    const row = await getDailyRow(user.id, at(3001));
    expect(row?.videoSeconds).toBe(maxSeconds);
    expect(await prisma.avatarVideoSession.findUnique({ where: { id: sessionId } })).toMatchObject({ endReason: 'stale', countedSeconds: maxSeconds });
  });

  it('caps the session length to what is left of the daily minutes (the Simli token carries it)', async () => {
    LANGUAGE_TEACHER_LIMITS.dailyVideoMinutes = 2;
    const user = await admin();
    const first = await startVideoSession(user.id, at(0));
    expect(first.maxSeconds).toBe(120);
    await endVideoSession(user.id, first.sessionId, 'user', at(30));
    // Once the first token's lifetime is over (120 s + the start grace) nothing of it can still be streaming.
    const second = await startVideoSession(user.id, at(190));
    expect(second.maxSeconds).toBe(90);
  });

  it('refuses a new session when the daily minutes are used up (VIDEO_LIMIT, suggest: light)', async () => {
    LANGUAGE_TEACHER_LIMITS.dailyVideoMinutes = 1;
    const user = await admin();
    const { sessionId } = await startVideoSession(user.id, at(0));
    await endVideoSession(user.id, sessionId, 'limit', at(60));
    await expect(startVideoSession(user.id, at(70))).rejects.toMatchObject({ code: 'VIDEO_LIMIT', suggest: 'light', status: 429 });
  });

  it('keeps open sessions reserved, so two tabs cannot together exceed the minutes', async () => {
    LANGUAGE_TEACHER_LIMITS.dailyVideoMinutes = 1;
    const user = await admin();
    await startVideoSession(user.id, at(0));
    // Minutes remain, but the first token still holds them: temporary (BUSY), not "used up".
    await expect(startVideoSession(user.id, at(5))).rejects.toMatchObject({ code: 'VIDEO_BUSY', suggest: 'light' });
    // Simultaneous starts: exactly one wins.
    const other = await admin();
    const results = await Promise.allSettled([startVideoSession(other.id, at(0)), startVideoSession(other.id, at(0))]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('does not give time back to a client that CLAIMS to have hung up: the token stays reserved until it would expire', async () => {
    LANGUAGE_TEACHER_LIMITS.dailyVideoMinutes = 2;
    const user = await admin();
    const { sessionId } = await startVideoSession(user.id, at(0)); // token: 120 s
    await endVideoSession(user.id, sessionId, 'user', at(5)); // "I am done" after 5 s - the browser may still hold the token
    await expect(startVideoSession(user.id, at(6))).rejects.toMatchObject({ code: 'VIDEO_BUSY', suggest: 'light' });
    // After the token's lifetime the provider cannot stream any more: what was really used (5 s) is all that counted.
    const later = await startVideoSession(user.id, at(200));
    expect(later.maxSeconds).toBe(115);
  });

  it('refuses a session when the cost budget cannot pay for the minimum (COST_CAP)', async () => {
    LANGUAGE_TEACHER_LIMITS.maxDailyCostUsdPerUser = 0.01; // 12 s of video
    const user = await admin();
    await expect(startVideoSession(user.id, at(0))).rejects.toMatchObject({ code: 'COST_CAP' });
  });

  it('tells the browser to hang up when the limit is reached mid-session, and ignores other users', async () => {
    LANGUAGE_TEACHER_LIMITS.dailyVideoMinutes = 1;
    const user = await admin();
    const { sessionId } = await startVideoSession(user.id, at(0));
    expect((await heartbeatVideoSession(user.id, sessionId, at(60))).stop).not.toBeNull();
    const stranger = await admin();
    await expect(heartbeatVideoSession(stranger.id, sessionId, at(61))).rejects.toMatchObject({ status: 404 });
    await expect(endVideoSession(stranger.id, sessionId, 'user', at(61))).rejects.toMatchObject({ status: 404 });
  });
});

describe('video metering: races and reservations', () => {
  it('an end that races a heartbeat is never lost (the session always ends, nothing is double counted)', async () => {
    const user = await admin();
    for (let i = 0; i < 12; i++) {
      const { sessionId } = await startVideoSession(user.id, at(i * 400));
      await Promise.all([heartbeatVideoSession(user.id, sessionId, at(i * 400 + 20)), endVideoSession(user.id, sessionId, 'idle', at(i * 400 + 21))]);
      const row = await prisma.avatarVideoSession.findUnique({ where: { id: sessionId } });
      expect(row?.endedAt).not.toBeNull();
      expect(row?.countedSeconds).toBeLessThanOrEqual(21);
    }
    const total = (await prisma.avatarVideoSession.aggregate({ where: { userId: user.id }, _sum: { countedSeconds: true } }))._sum.countedSeconds ?? 0;
    expect((await getDailyRow(user.id, at(5000)))?.videoSeconds).toBe(total); // session counters and the daily ledger agree
  });

  it('two tabs cannot together overshoot the cost cap: seconds already promised to an open session are money already spent', async () => {
    LANGUAGE_TEACHER_LIMITS.maxDailyCostUsdPerUser = 0.1; // exactly 120 s of video
    const user = await admin();
    const first = await startVideoSession(user.id, at(0));
    expect(first.maxSeconds).toBe(120);
    await expect(startVideoSession(user.id, at(5))).rejects.toMatchObject({ code: 'VIDEO_BUSY' }); // the promised 120 s already use up the cap
  });

  it('books seconds on the day they were used, even if the dead session is only settled the next day', async () => {
    const user = await admin();
    const yesterday = (seconds: number) => new Date(NOON.getTime() - 24 * 3600 * 1000 + seconds * 1000);
    const { maxSeconds } = await startVideoSession(user.id, yesterday(0));
    await settleStaleSessions(user.id, at(0)); // the next day
    expect((await getDailyRow(user.id, yesterday(1)))?.videoSeconds).toBe(maxSeconds);
    expect((await getDailyRow(user.id, at(1)))?.videoSeconds ?? 0).toBe(0);
  });

  it('books a dead session on the day it was last alive, also across the Tbilisi midnight', async () => {
    const user = await admin();
    const beforeMidnight = new Date(NOON.getTime() + (11 * 60 + 58) * 60 * 1000); // 23:58 Tbilisi (19:58Z)
    const { maxSeconds } = await startVideoSession(user.id, beforeMidnight);
    await heartbeatVideoSession(user.id, (await prisma.avatarVideoSession.findFirstOrThrow({ where: { userId: user.id } })).id, new Date(beforeMidnight.getTime() + 15_000));
    await settleStaleSessions(user.id, new Date(NOON.getTime() + 24 * 3600 * 1000 + 3600_000)); // next day, 13:00
    expect((await getDailyRow(user.id, beforeMidnight))?.videoSeconds).toBe(maxSeconds);
    expect((await getDailyRow(user.id, new Date(NOON.getTime() + 24 * 3600 * 1000)))?.videoSeconds ?? 0).toBe(0);
  });

  it('a video token the user holds counts against the cost cap of the OTHER paid calls too', async () => {
    LANGUAGE_TEACHER_LIMITS.maxDailyCostUsdPerUser = 0.2;
    const user = await admin();
    await startVideoSession(user.id); // promises 180 s = $0.15 of the $0.20
    await recordUsage(user.id, { llmPromptTokens: 400_000 }); // $0.06 booked: fine alone, over the cap together with the promise
    const res = await call(user, 'POST', '/api/live-avatar/speech', { text: 'Hello', lang: 'en' });
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ code: 'COST_CAP' });
    expect(tts).not.toHaveBeenCalled();
  });

  it('a burst of simultaneous starts never starves the connection pool (each start holds one connection)', async () => {
    const users = await Promise.all(Array.from({ length: 48 }, () => admin()));
    const results = await Promise.allSettled(users.map((u) => startVideoSession(u.id, at(0))));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(48);
  });
});

describe('video HTTP routes', () => {
  it('mints a token limited to the remaining minutes, heartbeats and ends', async () => {
    LANGUAGE_TEACHER_LIMITS.dailyVideoMinutes = 3;
    const user = await admin();
    const res = await call(user, 'POST', '/api/live-avatar/session');
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as { data: { sessionToken: string; sessionId: string; maxSessionSeconds: number; heartbeatSeconds: number } };
    expect(simli).toHaveBeenCalledWith(180);
    expect(data).toMatchObject({ sessionToken: 'tok', maxSessionSeconds: 180, heartbeatSeconds: 15 });

    const beat = await call(user, 'POST', `/api/live-avatar/session/${data.sessionId}/heartbeat`);
    expect(beat.status).toBe(200);
    expect(((await beat.json()) as { data: { stop: string | null } }).data.stop).toBeNull();
    const end = await call(user, 'POST', `/api/live-avatar/session/${data.sessionId}/end`, { reason: 'tab_change' });
    expect(end.status).toBe(200);
    expect((await prisma.avatarVideoSession.findUnique({ where: { id: data.sessionId } }))?.endReason).toBe('tab_change');
    expect((await call(user, 'POST', '/api/live-avatar/session/not-a-uuid/heartbeat')).status).toBe(400);
  });

  it('answers 429 VIDEO_LIMIT with suggest "light" and mints NO Simli token once the minutes are gone', async () => {
    LANGUAGE_TEACHER_LIMITS.dailyVideoMinutes = 1;
    const user = await admin();
    const { sessionId } = await startVideoSession(user.id);
    await endVideoSession(user.id, sessionId, 'limit', new Date(Date.now() + 61_000));
    const res = await call(user, 'POST', '/api/live-avatar/session');
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ code: 'VIDEO_LIMIT', suggest: 'light' });
    expect(simli).not.toHaveBeenCalled();
  });

  it('frees the reserved capacity when no Simli token could be minted (nothing can be streaming)', async () => {
    LANGUAGE_TEACHER_LIMITS.dailyVideoMinutes = 1;
    const user = await admin();
    simli.mockRejectedValueOnce(Object.assign(new Error('Simli session request failed (HTTP 500).'), { name: 'SimliError', status: 502 }));
    expect((await call(user, 'POST', '/api/live-avatar/session')).status).toBeGreaterThanOrEqual(500);
    expect((await call(user, 'POST', '/api/live-avatar/session')).status).toBe(200);
  });

  it('GET /config reports the three cost components, the limits and what is left', async () => {
    const user = await admin();
    await call(user, 'POST', '/api/live-avatar/speech', { text: 'Hello', lang: 'en' });
    const res = await call(user, 'GET', '/api/live-avatar/config');
    const { data } = (await res.json()) as { data: { maxIdleSeconds: number; usage: Awaited<ReturnType<typeof getUsageSnapshot>> } };
    expect(data.maxIdleSeconds).toBe(75);
    expect(data.usage.costUsd).toMatchObject({ llm: 0, video: 0 });
    expect(data.usage.costUsd.speech).toBeGreaterThan(0);
    expect(data.usage.limits).toMatchObject({ videoSeconds: 600, ttsChars: 20000, practiceRounds: 40, maxCostUsd: 1.5 });
    expect(data.usage.remaining.ttsChars).toBe(19995);
  });
});
