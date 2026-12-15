// Audio & Karaoke Studio's AI helpers over HTTP, against a fake stem worker (a real local HTTP server speaking the worker's
// contract) and the test database for credits: off until configured, consent, credits taken first and given back on every
// failure (once), a worker that is down costs nothing, tokens that cannot be forged or used by someone else, one submission at a
// time per user, streaming of the stems, and lyrics transcription with a faked provider.
import 'express-async-errors';
import express from 'express';
import http, { IncomingMessage, Server, ServerResponse } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import audioStudioRouter from '../audioStudio';
import { errorHandler } from '../../middleware/errorHandler';
import * as creditService from '../../services/aiCredits/creditService';
import { getCreditStatus } from '../../services/aiCredits/creditService';
import { resetWorkerHealthCache } from '../../services/audioStudio/stemsWorker';
import { transcribeWithWordTimes, LyricsProviderError } from '../../services/audioStudio/lyricsProviders';

jest.mock('../../services/audioStudio/lyricsProviders', () => ({ ...jest.requireActual('../../services/audioStudio/lyricsProviders'), transcribeWithWordTimes: jest.fn() }));

type User = Awaited<ReturnType<typeof createUser>>;
const SECRET = 'worker-job-secret-0123456789abcdef0123456789';
const KEY = 'worker-key';
const STEMS_COST = 12;
const LYRICS_COST = 8;
const FLAC = Buffer.concat([Buffer.from('fLaC'), Buffer.alloc(2000, 7)]);

// ---- the fake worker ----
interface WorkerState {
  up: boolean;
  /** What POST /jobs answers: 202 with an id, or this status. */
  submit: 202 | 429 | 422 | 413 | 500;
  submitDelayMs: number;
  /** What GET /jobs/:id answers for every job. */
  job: { status: string; progress?: number; stems?: string[]; error?: { code: string } } | 'missing';
  submitted: number;
  deleted: string[];
  authFailures: number;
  lastUploadSize: number;
  /** How often GET /health was called: it wakes a scaled-to-zero GPU worker, so capabilities must not call it. */
  healthCalls: number;
}
const worker: WorkerState = { up: true, submit: 202, submitDelayMs: 0, job: { status: 'queued' }, submitted: 0, deleted: [], authFailures: 0, lastUploadSize: 0, healthCalls: 0 };
let workerServer: Server;
let apiServer: Server;
let base = '';
let n = 0;
const users: string[] = [];

function handleWorker(req: IncomingMessage, res: ServerResponse) {
  const send = (status: number, body?: unknown, headers: Record<string, string> = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(body === undefined ? undefined : JSON.stringify(body)); };
  if (req.headers.authorization !== `Bearer ${KEY}`) { worker.authFailures += 1; return send(401, {}); }
  const url = req.url ?? '';
  if (url === '/health') worker.healthCalls += 1;
  if (url === '/health') return worker.up ? send(200, { ok: true, busy: false, maxMinutes: 8 }) : send(503, { ok: false });
  if (req.method === 'POST' && url === '/jobs') {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      worker.submitted += 1;
      worker.lastUploadSize = Buffer.concat(chunks).length;
      setTimeout(() => (worker.submit === 202 ? send(202, { id: `job-${worker.submitted}-abcdef` }) : send(worker.submit, { code: worker.submit === 422 ? 'TOO_LONG' : 'BUSY' })), worker.submitDelayMs);
    });
    return undefined;
  }
  const job = /^\/jobs\/([\w-]+)(?:\/stems\/(\w+))?$/u.exec(url);
  if (!job) return send(404, {});
  if (req.method === 'DELETE') { worker.deleted.push(job[1]); return send(204); }
  if (worker.job === 'missing') return send(404, {});
  if (job[2]) return worker.job.status === 'done' ? (res.writeHead(200, { 'Content-Type': 'audio/flac', 'Content-Length': String(FLAC.length) }), res.end(FLAC)) : send(409, {});
  return send(200, worker.job);
}

beforeAll(async () => {
  workerServer = await new Promise<Server>((resolve) => { const s = http.createServer(handleWorker).listen(0, '127.0.0.1', () => resolve(s)); });
  const app = express(); app.set('trust proxy', true); app.use(express.json());
  app.use('/api/audio-studio', audioStudioRouter); app.use(errorHandler);
  apiServer = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`;
});
beforeEach(() => {
  Object.assign(worker, { up: true, submit: 202, submitDelayMs: 0, job: { status: 'queued' }, submitted: 0, deleted: [], authFailures: 0, lastUploadSize: 0, healthCalls: 0 });
  Object.assign(process.env, { AUDIO_STEMS_WORKER_URL: `http://127.0.0.1:${(workerServer.address() as AddressInfo).port}`, AUDIO_STEMS_WORKER_KEY: KEY, AUDIO_STUDIO_JOB_SECRET: SECRET, AZURE_SPEECH_KEY: 'speech-key', AZURE_SPEECH_REGION: 'westeurope' });
  delete process.env.AZURE_OPENAI_ENDPOINT; delete process.env.AUDIO_STUDIO_WHISPER_DEPLOYMENT; delete process.env.AUDIO_STUDIO_LYRICS_PROVIDER;
  resetWorkerHealthCache();
  jest.mocked(transcribeWithWordTimes).mockReset();
});
afterAll(async () => {
  await new Promise<void>((resolve) => workerServer.close(() => resolve()));
  await new Promise<void>((resolve) => apiServer.close(() => resolve()));
  await prisma.aiCreditLedger.deleteMany({ where: { userId: { in: users } } });
  await prisma.aiCreditWallet.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } }).catch(() => undefined);
  await prisma.$disconnect();
});

const bearer = (u: User) => `Bearer ${jwt.sign({ userId: u.id, role: u.role, email: u.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' })}`;
const ip = () => ({ 'X-Forwarded-For': `198.18.14.${++n % 250}` });

async function member(credits: number, overrides: Parameters<typeof createUser>[0] = {}): Promise<User> {
  const user = await createUser(overrides); users.push(user.id);
  if (credits > 0) await prisma.aiCreditWallet.upsert({ where: { userId: user.id }, update: { topupBalance: credits }, create: { userId: user.id, topupBalance: credits } });
  return user;
}
const balance = async (u: User) => (await getCreditStatus(u.id)).totalAvailable;

function postForm(path: string, user: User | null, fields: Record<string, string>, file: { data: Buffer; name: string; type: string } | null) {
  const form = new FormData();
  if (file) form.append('audio', new Blob([new Uint8Array(file.data)], { type: file.type }), file.name);
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return fetch(`${base}${path}`, { method: 'POST', headers: { ...ip(), ...(user ? { Authorization: bearer(user) } : {}) }, body: form });
}
const song = { data: Buffer.alloc(5000, 1), name: 'song.mp3', type: 'audio/mpeg' };
const startStems = (user: User | null, extra: Record<string, string> = { consent: 'true' }, file: typeof song | null = song) => postForm('/api/audio-studio/stems', user, extra, file);
const get = (path: string, user: User | null) => fetch(`${base}${path}`, { headers: { ...ip(), ...(user ? { Authorization: bearer(user) } : {}) } });

function wavOf(seconds: number): Buffer {
  const frames = Math.round(seconds * 16000);
  const out = Buffer.alloc(44 + frames * 2);
  out.write('RIFF', 0); out.writeUInt32LE(36 + frames * 2, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(16000, 24); out.writeUInt32LE(32000, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(frames * 2, 40);
  return out;
}

describe('capabilities', () => {
  it('needs a login', async () => {
    expect((await get('/api/audio-studio/capabilities', null)).status).toBe(401);
  });

  it('reports what is on, what it costs, and the caller\'s credits', async () => {
    const user = await member(30);
    const body = (await (await get('/api/audio-studio/capabilities', user)).json() as any).data;
    expect(body.stems).toMatchObject({ available: true, reason: null, credits: STEMS_COST, maxMinutes: 8 });
    expect(body.lyrics).toMatchObject({ available: true, credits: LYRICS_COST });
    expect(body.balance).toEqual({ free: false, totalAvailable: 30 });
  });

  it('says why the stem service is off: not configured, or (seen on a real job) down', async () => {
    const user = await member(30);
    delete process.env.AUDIO_STEMS_WORKER_URL;
    expect((await (await get('/api/audio-studio/capabilities', user)).json() as any).data.stems).toMatchObject({ available: false, reason: 'NOT_CONFIGURED' });
    process.env.AUDIO_STEMS_WORKER_URL = `http://127.0.0.1:${(workerServer.address() as AddressInfo).port}`;
    worker.up = false; resetWorkerHealthCache();
    expect((await startStems(user)).status).toBe(503); // a real attempt finds the worker down...
    expect((await (await get('/api/audio-studio/capabilities', user)).json() as any).data.stems).toMatchObject({ available: false, reason: 'WORKER_DOWN' }); // ...and the page is told
  });

  it('never calls the worker itself: opening the studio must not wake (and bill) a scaled-to-zero GPU', async () => {
    const user = await member(0);
    for (let i = 0; i < 3; i += 1) expect((await (await get('/api/audio-studio/capabilities', user)).json() as any).data.stems).toMatchObject({ available: true, reason: null });
    expect(worker.healthCalls).toBe(0);
  });

  it('lyrics are off without a provider', async () => {
    const user = await member(0);
    delete process.env.AZURE_SPEECH_KEY;
    expect((await (await get('/api/audio-studio/capabilities', user)).json() as any).data.lyrics).toMatchObject({ available: false, reason: 'NOT_CONFIGURED' });
  });

  it('the team is shown as free', async () => {
    const admin = await member(0, { role: 'SuperAdmin' });
    expect((await (await get('/api/audio-studio/capabilities', admin)).json() as any).data.balance.free).toBe(true);
  });
});

describe('starting AI stem separation', () => {
  it('needs a login, consent and an audio file, and nothing is charged for a bad form', async () => {
    const user = await member(50);
    expect((await startStems(null)).status).toBe(401);
    const noConsent = await startStems(user, {});
    expect(noConsent.status).toBe(400);
    expect(await noConsent.json()).toMatchObject({ code: 'CONSENT_REQUIRED' });
    expect((await startStems(user, { consent: 'true' }, null)).status).toBe(400);
    expect((await startStems(user, { consent: 'true' }, { data: Buffer.from('hello'), name: 'notes.txt', type: 'text/plain' })).status).toBe(400);
    expect(await balance(user)).toBe(50);
    expect(worker.submitted).toBe(0);
  });

  it('is a clean 501 while no worker is configured, and costs nothing', async () => {
    const user = await member(50);
    delete process.env.AUDIO_STUDIO_JOB_SECRET;
    const res = await startStems(user);
    expect(res.status).toBe(501);
    expect(await res.json()).toMatchObject({ code: 'AI_UNAVAILABLE' });
    expect(await balance(user)).toBe(50);
  });

  it('while not configured even a malformed form is a 501, before any upload is read', async () => {
    const user = await member(50);
    delete process.env.AUDIO_STUDIO_JOB_SECRET;
    expect((await startStems(user, {}, null)).status).toBe(501);
  });

  it('a form stuffed with extra fields is refused, costs nothing and never reaches the worker', async () => {
    const user = await member(50);
    const flood: Record<string, string> = { consent: 'true' };
    for (let i = 0; i < 40; i += 1) flood[`junk${i}`] = 'x'.repeat(1000);
    const res = await startStems(user, flood);
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    expect(await balance(user)).toBe(50);
    expect(worker.submitted).toBe(0);
  });

  it('a worker that is down costs nothing and says so', async () => {
    const user = await member(50);
    worker.up = false;
    const res = await startStems(user);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: 'WORKER_DOWN' });
    expect(await balance(user)).toBe(50);
    expect(worker.submitted).toBe(0);
  });

  it('too few credits: 429 with the numbers, and the worker is not called - not even to ask if it is awake', async () => {
    const user = await member(5);
    const res = await startStems(user);
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ code: 'CREDITS_EXHAUSTED', needed: STEMS_COST, available: 5 });
    expect(worker.healthCalls).toBe(0); // somebody who cannot pay must not be able to wake the billed GPU
    expect(worker.submitted).toBe(0);
    expect(await balance(user)).toBe(5);
  });

  it('takes the credits, hands the song to the worker with the key, and returns a token', async () => {
    const user = await member(30);
    const res = await startStems(user);
    expect(res.status).toBe(202);
    const data = (await res.json() as any).data;
    expect(data).toMatchObject({ status: 'queued', credits: STEMS_COST });
    expect(typeof data.token).toBe('string');
    expect(await balance(user)).toBe(30 - STEMS_COST);
    expect(worker.submitted).toBe(1);
    expect(worker.lastUploadSize).toBeGreaterThan(5000);
    expect(worker.authFailures).toBe(0);
  });

  it('a busy worker, a too-long song and a worker error all give the credits back', async () => {
    const user = await member(30);
    for (const [status, code, http] of [[429, 'WORKER_BUSY', 503], [422, 'TOO_LONG', 422], [500, 'WORKER_DOWN', 503]] as const) {
      worker.submit = status; resetWorkerHealthCache();
      const res = await startStems(user);
      expect(res.status).toBe(http);
      expect(await res.json()).toMatchObject({ code });
      expect(await balance(user)).toBe(30);
    }
  });

  it('the team is never charged', async () => {
    const admin = await member(0, { role: 'SuperAdmin' });
    const res = await startStems(admin);
    expect(res.status).toBe(202);
    expect((await res.json() as any).data.credits).toBe(0);
    expect(await balance(admin)).toBe(0);
  });

  it('a second submission while one is on its way is refused, so a double click is charged once', async () => {
    const user = await member(60);
    worker.submitDelayMs = 400;
    const [a, b] = await Promise.all([startStems(user), startStems(user)]);
    expect([a.status, b.status].sort()).toEqual([202, 429]);
    const refused = a.status === 429 ? a : b;
    expect(await refused.json()).toMatchObject({ code: 'ALREADY_RUNNING' });
    expect(await balance(user)).toBe(60 - STEMS_COST);
    expect(worker.submitted).toBe(1);
  });
});

describe('a browser that hangs up while its song is on the way', () => {
  /** Starts a submission and hangs up `ms` later, before the answer. */
  async function hangUpAfter(user: User, ms: number) {
    const controller = new AbortController();
    const form = new FormData();
    form.append('audio', new Blob([new Uint8Array(song.data)], { type: song.type }), song.name);
    form.append('consent', 'true');
    const sent = fetch(`${base}/api/audio-studio/stems`, { method: 'POST', headers: { ...ip(), Authorization: bearer(user) }, body: form, signal: controller.signal }).catch(() => null);
    setTimeout(() => controller.abort(), ms);
    await sent;
  }
  const until = async (done: () => boolean) => { for (let i = 0; i < 60 && !done(); i += 1) await new Promise((resolve) => setTimeout(resolve, 50)); };

  it('a job still waiting in the queue is cancelled and paid back; the slot stays taken until the server is done with the upload', async () => {
    const user = await member(30);
    worker.submitDelayMs = 500;
    const hungUp = hangUpAfter(user, 150);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect((await startStems(user)).status).toBe(429); // the first upload is still being handled
    await hungUp;
    await until(() => worker.deleted.length === 1);
    expect(worker.deleted).toHaveLength(1);
    for (let i = 0; i < 60 && (await balance(user)) !== 30; i += 1) await new Promise((resolve) => setTimeout(resolve, 50)); // the refund follows the delete
    expect(await balance(user)).toBe(30);
    expect((await startStems(user)).status).toBe(202); // free again once the handler has finished
  });

  it('a job the GPU has already started cannot be stopped, so its credits stay (no free GPU time by hanging up)', async () => {
    const user = await member(30);
    worker.submitDelayMs = 400;
    worker.job = { status: 'running', progress: 0.1 };
    await hangUpAfter(user, 100);
    await until(() => worker.deleted.length === 1);
    expect(worker.deleted).toHaveLength(1); // the worker's copy is still removed
    expect(await balance(user)).toBe(30 - STEMS_COST);
  });
});

describe('following a job and fetching the stems', () => {
  async function started(user: User): Promise<string> {
    const res = await startStems(user);
    expect(res.status).toBe(202);
    return (await res.json() as any).data.token as string;
  }

  it('reports progress, then the finished stems', async () => {
    const user = await member(30);
    const token = await started(user);
    worker.job = { status: 'running', progress: 0.4 };
    expect((await (await get(`/api/audio-studio/stems/${token}`, user)).json() as any).data).toMatchObject({ status: 'running', progress: 0.4, stems: [] });
    worker.job = { status: 'done', stems: ['vocals', 'drums', 'bass', 'other', 'guitar', 'piano', 'evil'] };
    const done = (await (await get(`/api/audio-studio/stems/${token}`, user)).json() as any).data;
    expect(done.status).toBe('done');
    expect(done.stems).toEqual(['vocals', 'drums', 'bass', 'other', 'guitar', 'piano']); // only names the studio knows
  });

  it('streams a finished stem as FLAC, and refuses unknown names and unfinished jobs', async () => {
    const user = await member(30);
    const token = await started(user);
    expect((await get(`/api/audio-studio/stems/${token}/files/vocals`, user)).status).toBe(409); // not done yet
    worker.job = { status: 'done', stems: ['vocals'] };
    const file = await get(`/api/audio-studio/stems/${token}/files/vocals`, user);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('audio/flac');
    expect(file.headers.get('cache-control')).toBe('private, no-store');
    expect(Buffer.from(await file.arrayBuffer()).equals(FLAC)).toBe(true);
    expect((await get(`/api/audio-studio/stems/${token}/files/..%2F..%2Fetc`, user)).status).toBe(404);
    expect((await get(`/api/audio-studio/stems/${token}/files/secret`, user)).status).toBe(404);
  });

  it('a failed job gives the credits back once, however often it is asked', async () => {
    const user = await member(30);
    const token = await started(user);
    expect(await balance(user)).toBe(30 - STEMS_COST);
    worker.job = { status: 'failed', error: { code: 'UNREADABLE' } };
    for (let i = 0; i < 3; i += 1) {
      expect((await (await get(`/api/audio-studio/stems/${token}`, user)).json() as any).data).toEqual({ status: 'failed', error: 'UNREADABLE', refunded: true });
      expect(await balance(user)).toBe(30);
    }
  });

  it('a refund that errors is told to the browser as "ask again" (503), not as the end of the job; the next ask returns the credits', async () => {
    const user = await member(30);
    const token = await started(user);
    worker.job = { status: 'failed', error: { code: 'UNREADABLE' } };
    const spy = jest.spyOn(creditService, 'refundCredits').mockRejectedValueOnce(new Error('database hiccup'));
    const first = await get(`/api/audio-studio/stems/${token}`, user);
    expect(first.status).toBe(503);
    expect(await first.json()).toMatchObject({ code: 'REFUND_PENDING' });
    expect(await balance(user)).toBe(30 - STEMS_COST);
    spy.mockRestore();
    expect((await (await get(`/api/audio-studio/stems/${token}`, user)).json() as any).data).toEqual({ status: 'failed', error: 'UNREADABLE', refunded: true });
    expect(await balance(user)).toBe(30);
  });

  it('a failed job of the team (never charged) does not claim credits were returned', async () => {
    const admin = await member(0, { role: 'SuperAdmin' });
    const token = await started(admin);
    worker.job = { status: 'failed', error: { code: 'UNREADABLE' } };
    expect((await (await get(`/api/audio-studio/stems/${token}`, admin)).json() as any).data).toEqual({ status: 'failed', error: 'UNREADABLE', refunded: false });
  });

  it('a job the worker no longer knows is "expired" and is NOT refunded (so finished jobs cannot be refunded after download)', async () => {
    const user = await member(30);
    const token = await started(user);
    worker.job = 'missing';
    const res = await get(`/api/audio-studio/stems/${token}`, user);
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({ code: 'JOB_EXPIRED' });
    expect(await balance(user)).toBe(30 - STEMS_COST);
  });

  it('a worker that stops answering mid-job is a 503, and the credits stay with the job', async () => {
    const user = await member(30);
    const token = await started(user);
    await new Promise<void>((resolve) => workerServer.close(() => resolve()));
    const res = await get(`/api/audio-studio/stems/${token}`, user);
    expect(res.status).toBe(503);
    expect(await balance(user)).toBe(30 - STEMS_COST);
    // bring the fake worker back (new port) for the tests that follow
    workerServer = await new Promise<Server>((resolve) => { const s = http.createServer(handleWorker).listen(0, '127.0.0.1', () => resolve(s)); });
  });

  it('a token is useless to anybody else, forged or edited', async () => {
    const owner = await member(30);
    const other = await member(30);
    const token = await started(owner);
    worker.job = { status: 'done', stems: ['vocals'] };
    expect((await get(`/api/audio-studio/stems/${token}`, other)).status).toBe(404);
    expect((await get(`/api/audio-studio/stems/${token}/files/vocals`, other)).status).toBe(404);
    expect((await get(`/api/audio-studio/stems/${token}x`, owner)).status).toBe(404);
    expect((await get('/api/audio-studio/stems/not-a-token', owner)).status).toBe(404);
    expect((await get(`/api/audio-studio/stems/${token}`, null)).status).toBe(401);
    expect((await fetch(`${base}/api/audio-studio/stems/${token}`, { method: 'DELETE', headers: { ...ip(), Authorization: bearer(other) } })).status).toBe(404);
    expect(worker.deleted).toEqual([]);
  });

  it('the owner can free the worker\'s copy', async () => {
    const user = await member(30);
    const token = await started(user);
    const res = await fetch(`${base}/api/audio-studio/stems/${token}`, { method: 'DELETE', headers: { ...ip(), Authorization: bearer(user) } });
    expect(res.status).toBe(204);
    expect(worker.deleted).toHaveLength(1);
  });
});

describe('automatic lyrics timing', () => {
  const words = [{ text: 'Hello', start: 1, end: 1.4 }, { text: 'world', start: 1.5, end: 2 }];
  const lyricsAudio = (seconds = 3) => ({ data: wavOf(seconds), name: 'song.wav', type: 'audio/wav' });
  const transcribe = (user: User | null, fields: Record<string, string> = { consent: 'true' }, file: ReturnType<typeof lyricsAudio> | null = lyricsAudio()) => postForm('/api/audio-studio/lyrics/transcribe', user, fields, file);

  it('needs a login, consent, a valid 16 kHz mono WAV, and a provider', async () => {
    const user = await member(30);
    expect((await transcribe(null)).status).toBe(401);
    expect((await transcribe(user, {})).status).toBe(400);
    expect((await transcribe(user, { consent: 'true' }, null)).status).toBe(400);
    const notWav = await transcribe(user, { consent: 'true' }, { data: Buffer.alloc(2000, 3), name: 'x.wav', type: 'audio/wav' });
    expect(notWav.status).toBe(400);
    expect(await notWav.json()).toMatchObject({ code: 'INVALID_AUDIO' });
    delete process.env.AZURE_SPEECH_KEY;
    const off = await transcribe(user);
    expect(off.status).toBe(501);
    expect(await balance(user)).toBe(30);
    expect(transcribeWithWordTimes).not.toHaveBeenCalled();
  });

  it('takes the credits and returns the words with their times', async () => {
    const user = await member(30);
    jest.mocked(transcribeWithWordTimes).mockResolvedValue({ provider: 'speech', words });
    const res = await transcribe(user, { consent: 'true', locale: 'ka-GE' });
    expect(res.status).toBe(200);
    expect((await res.json() as any).data).toMatchObject({ provider: 'speech', words, credits: LYRICS_COST, seconds: 3 });
    expect(await balance(user)).toBe(30 - LYRICS_COST);
    expect(jest.mocked(transcribeWithWordTimes).mock.calls[0][2]).toBe('ka-GE');
  });

  it('ignores a locale that is not a language tag', async () => {
    const user = await member(30);
    jest.mocked(transcribeWithWordTimes).mockResolvedValue({ provider: 'speech', words });
    await transcribe(user, { consent: 'true', locale: 'ka-GE; drop table' });
    expect(jest.mocked(transcribeWithWordTimes).mock.calls[0][2]).toBeNull();
  });

  it('too few credits: 429 and the provider is not called', async () => {
    const user = await member(3);
    const res = await transcribe(user);
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ code: 'CREDITS_EXHAUSTED', needed: LYRICS_COST, available: 3 });
    expect(transcribeWithWordTimes).not.toHaveBeenCalled();
  });

  it('a provider failure or no recognised speech gives the credits back', async () => {
    const user = await member(30);
    jest.mocked(transcribeWithWordTimes).mockRejectedValueOnce(new LyricsProviderError('PROVIDER_FAILED', 'down'));
    const failed = await transcribe(user);
    expect(failed.status).toBe(502);
    expect(await balance(user)).toBe(30);
    jest.mocked(transcribeWithWordTimes).mockRejectedValueOnce(new LyricsProviderError('NO_SPEECH', 'nothing heard'));
    const silent = await transcribe(user);
    expect(silent.status).toBe(422);
    expect(await silent.json()).toMatchObject({ code: 'NO_SPEECH' });
    expect(await balance(user)).toBe(30);
  });

  it('refuses a recording that is too long before charging anything', async () => {
    const user = await member(30);
    process.env.AUDIO_STUDIO_LYRICS_MAX_MINUTES = '1';
    try {
      const res = await transcribe(user, { consent: 'true' }, lyricsAudio(60.1));
      expect(res.status).toBe(422);
      expect(await res.json()).toMatchObject({ code: 'TOO_LONG' });
      // Well beyond the limit the upload itself is refused.
      expect((await transcribe(user, { consent: 'true' }, lyricsAudio(70))).status).toBe(413);
      expect(await balance(user)).toBe(30);
    } finally {
      delete process.env.AUDIO_STUDIO_LYRICS_MAX_MINUTES;
    }
  });
});
