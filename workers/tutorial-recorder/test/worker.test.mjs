// Run: node --test workers/tutorial-recorder/test/worker.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { MIN_TIME_FOR_NEXT_MS, PROTOCOL, readClaim, runWorker } from '../worker.mjs';

// claims: what each /claim call answers, in order (then 204); reject: languages whose upload the backend refuses.
function fakeBackend(claims, { reject = [] } = {}) {
  const queue = Array.isArray(claims) ? [...claims] : claims ? [claims] : [];
  const calls = [];
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    calls.push({ method: init.method, path: u.pathname, auth: init.headers.Authorization, body: init.body });
    if (u.pathname.endsWith('/claim')) { const next = queue.shift(); return next ? new Response(JSON.stringify(next), { status: 200 }) : new Response(null, { status: 204 }); }
    if (u.pathname.endsWith('/results') && reject.includes(init.body.get('language'))) return new Response('{}', { status: 400 });
    return new Response('{}', { status: 200 });
  };
  return { calls, fetchImpl };
}
// A stand-in for the agent: writes the files and the manifest for `made`, then fails if `fail` is set (as run.mjs does).
const fakeRecord = ({ made, fail } = {}) => async ({ languages, outDir, manifest, storyboard }) => {
  mkdirSync(outDir, { recursive: true });
  const results = (made ?? languages).map((lang) => {
    const f = (n) => { const p = path.join(outDir, `${n}-${lang}`); writeFileSync(p, n); return p; };
    return { lang, mp4: f('mp4'), srt: f('srt'), cover: f('cover'), seconds: 40 };
  });
  writeFileSync(manifest, JSON.stringify({ tool: storyboard, results }));
  if (fail) throw new Error(fail);
};
const workDir = () => mkdtempSync(path.join(tmpdir(), 'rec-test-'));
const job = { job: { id: 'job_12345678', storyboard: 'aia', languages: ['ka', 'en'] } };

test('claim answers are checked before they become agent arguments', () => {
  assert.deepEqual(readClaim(job), { id: 'job_12345678', storyboard: 'aia', languages: ['ka', 'en'] });
  assert.equal(readClaim({ job: { ...job.job, storyboard: '--allow-writes' } }), null);
  assert.equal(readClaim({ job: { ...job.job, storyboard: '../secrets' } }), null);
  assert.equal(readClaim({ job: { ...job.job, languages: ['ka;rm -rf /'] } }), null);
  assert.equal(readClaim({ job: { ...job.job, languages: [] } }), null);
  assert.equal(readClaim({ job: { ...job.job, id: 'x' } }), null);
  assert.equal(readClaim(null), null);
});

test('an approved script must cover every language of the job; an old job has none', () => {
  const steps = [{ narration: 'გამარჯობა', actions: [] }];
  const scripted = { job: { ...job.job, scripts: { ka: steps, en: steps, de: steps } } };
  assert.deepEqual(readClaim(scripted), { id: 'job_12345678', storyboard: 'aia', languages: ['ka', 'en'], scripts: { ka: steps, en: steps } });
  assert.equal(readClaim({ job: { ...job.job, scripts: { ka: steps } } }), null);
  assert.equal(readClaim({ job: { ...job.job, scripts: { ka: steps, en: [] } } }), null);
  assert.equal(readClaim({ job: { ...job.job, scripts: { ka: steps, en: Array(9).fill(steps[0]) } } }), null);
  assert.equal(readClaim({ job: { ...job.job, scripts: null } }), null);
  assert.equal(readClaim(job).scripts, undefined);
});

test('every claim says the worker plays approved scripts; the script reaches the agent as a file', async () => {
  const steps = [{ narration: 'ეს არის AIA.', actions: [{ type: 'navigate', url: '/ka/aia' }] }];
  const { calls, fetchImpl } = fakeBackend({ job: { ...job.job, languages: ['ka'], scripts: { ka: steps } } });
  let given;
  const record = async (args) => { given = { file: args.approvedScript, content: JSON.parse(readFileSync(args.approvedScript, 'utf8')) }; await fakeRecord()(args); };
  assert.equal(await runWorker({ backendUrl: 'https://api.test', workerKey: 'k', record, workDir: workDir(), fetchImpl, log: () => {} }), 'done');
  assert.equal(PROTOCOL, 2);
  assert.ok(calls.filter((c) => c.path.endsWith('/claim')).every((c) => JSON.parse(c.body).protocol === 2));
  assert.match(given.file, /approved-script\.json$/);
  assert.deepEqual(given.content, { scripts: { ka: steps } });
});

test('a job without a script (queued before scripts existed) is recorded as before', async () => {
  const { fetchImpl } = fakeBackend(job);
  let approved = 'unset';
  const record = async (args) => { approved = args.approvedScript; await fakeRecord()(args); };
  await runWorker({ backendUrl: 'https://api.test', workerKey: 'k', record, workDir: workDir(), fetchImpl, log: () => {} });
  assert.equal(approved, undefined);
});

test('nothing waiting: one claim, no recording', async () => {
  const { calls, fetchImpl } = fakeBackend(null);
  let recorded = false;
  const out = await runWorker({ backendUrl: 'https://api.test/', workerKey: 'k', record: async () => { recorded = true; }, workDir: workDir(), fetchImpl, log: () => {} });
  assert.equal(out, 'idle');
  assert.equal(recorded, false);
  assert.deepEqual(calls.map((c) => c.path), ['/api/video-tutorials/recorder/claim']);
  assert.equal(calls[0].auth, 'Bearer k');
});

test('records, uploads each language, then finishes ok', async () => {
  const { calls, fetchImpl } = fakeBackend(job);
  const out = await runWorker({ backendUrl: 'https://api.test', workerKey: 'k', record: fakeRecord(), workDir: workDir(), fetchImpl, log: () => {} });
  assert.equal(out, 'done');
  assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), [
    'POST /api/video-tutorials/recorder/claim',
    'POST /api/video-tutorials/recorder/jobs/job_12345678/results',
    'POST /api/video-tutorials/recorder/jobs/job_12345678/results',
    'POST /api/video-tutorials/recorder/jobs/job_12345678/finish',
    'POST /api/video-tutorials/recorder/claim',
  ]);
  assert.equal(calls[1].body.get('language'), 'ka');
  assert.ok(calls[1].body.get('video') instanceof Blob);
  assert.deepEqual(JSON.parse(calls[3].body), { ok: true });
  assert.ok(calls.every((c) => c.auth === 'Bearer k'));
});

test('a job queued while another recorded is picked up in the same run', async () => {
  const second = { job: { id: 'job_abcdefgh', storyboard: 'qr-generator', languages: ['ka'] } };
  const { calls, fetchImpl } = fakeBackend([job, second]);
  const out = await runWorker({ backendUrl: 'https://api.test', workerKey: 'k', record: fakeRecord(), workDir: workDir(), fetchImpl, log: () => {} });
  assert.equal(out, 'done');
  assert.equal(calls.filter((c) => c.path.endsWith('/job_abcdefgh/finish')).length, 1);
  assert.equal(calls.filter((c) => c.path.endsWith('/claim')).length, 3);
});

test('no new job is claimed when the deadline is near', async () => {
  const { calls, fetchImpl } = fakeBackend(job);
  const out = await runWorker({ backendUrl: 'https://api.test', workerKey: 'k', record: fakeRecord(), workDir: workDir(), fetchImpl, log: () => {}, deadline: Date.now() + MIN_TIME_FOR_NEXT_MS - 1 });
  assert.equal(out, 'idle');
  assert.equal(calls.length, 0);
});

test('one failed language: the others are still uploaded and the reason is reported', async () => {
  const { calls, fetchImpl } = fakeBackend(job);
  const out = await runWorker({ backendUrl: 'https://api.test', workerKey: 'k', record: fakeRecord({ made: ['en'], fail: 'ka: Gemini answered 429' }), workDir: workDir(), fetchImpl, log: () => {} });
  assert.equal(out, 'failed');
  const uploads = calls.filter((c) => c.path.endsWith('/results'));
  assert.deepEqual(uploads.map((c) => c.body.get('language')), ['en']);
  const finish = JSON.parse(calls.find((c) => c.path.endsWith('/finish')).body);
  assert.deepEqual(finish, { ok: false, error: 'ka: Gemini answered 429' });
});

test('a rejected upload does not stop the next language', async () => {
  const { calls, fetchImpl } = fakeBackend(job, { reject: ['ka'] });
  await runWorker({ backendUrl: 'https://api.test', workerKey: 'k', record: fakeRecord(), workDir: workDir(), fetchImpl, log: () => {} });
  assert.deepEqual(calls.filter((c) => c.path.endsWith('/results')).map((c) => c.body.get('language')), ['ka', 'en']);
  const finish = JSON.parse(calls.find((c) => c.path.endsWith('/finish')).body);
  assert.equal(finish.ok, false);
  assert.match(finish.error, /^ka upload: .*HTTP 400/);
});

test('a recording stopped at the deadline uploads what it made and says why', async () => {
  const { calls, fetchImpl } = fakeBackend(job);
  let t = 0;
  const record = async ({ outDir, manifest, signal, storyboard, languages }) => {
    await fakeRecord({ made: ['ka'] })({ outDir, manifest, storyboard, languages });
    await new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('killed'))));
  };
  // The clock: at the claim it reads as if the run had just begun; then the deadline is 20 ms away.
  const deadline = Date.now() + 20;
  const now = () => (t++ === 0 ? deadline - MIN_TIME_FOR_NEXT_MS - 60_000 : Date.now());
  const out = await runWorker({ backendUrl: 'https://api.test', workerKey: 'k', record, workDir: workDir(), fetchImpl, log: () => {}, deadline, now });
  assert.equal(out, 'failed');
  assert.deepEqual(calls.filter((c) => c.path.endsWith('/results')).map((c) => c.body.get('language')), ['ka']);
  assert.match(JSON.parse(calls.find((c) => c.path.endsWith('/finish')).body).error, /time for this run ran out/);
});

test('a failed recording is reported as failed, with a short reason', async () => {
  const { calls, fetchImpl } = fakeBackend(job);
  const out = await runWorker({ backendUrl: 'https://api.test', workerKey: 'k', record: async () => { throw new Error(`selector never appeared ${'x'.repeat(1500)}`); }, workDir: workDir(), fetchImpl, log: () => {} });
  assert.equal(out, 'failed');
  const finish = JSON.parse(calls.find((c) => c.path.endsWith('/finish')).body);
  assert.equal(finish.ok, false);
  assert.ok(finish.error.startsWith('selector never appeared') && finish.error.length <= 1000);
});
