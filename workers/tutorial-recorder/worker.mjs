// One run of the tutorial recorder job: claim the queued recordings one by one from the platform backend, record it with
// scripts/tutorial-agent (live site, remote demo: every /api call stubbed, nothing written), upload each language's MP4 +
// subtitles + cover, and report the end. The backend side is Backend/src/routes/tutorialRecorderWorker.ts; the job is started
// by the admin button (Backend/src/services/videoTutorials/recorderJobs.ts). The process entry point is entry.mjs.
// A job carries the script the admin approved on /admin/tutorials (steps + narration per language): it is handed to the agent as
// --approved-script, which plays exactly that and never asks a model for words (protocol 2, sent with every claim).
// Every call carries the worker key; the worker never sees a user, a token or any other secret of the platform.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const LANG = /^[a-z]{2}$/;
const SLUG = /^[a-z0-9][a-z0-9-]*$/;
/** This worker plays approved scripts; the backend hands a job with scripts only to a worker that says so. */
export const PROTOCOL = 2;

/** The claim answer is checked before anything is run with it: it becomes command-line arguments of the agent. The script's
 * steps themselves are checked by the agent (storyboard.mjs validateSteps); here only that every language has one. */
export function readClaim(body) {
  const job = body?.job;
  if (!job || typeof job.id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(job.id)) return null;
  if (typeof job.storyboard !== 'string' || !SLUG.test(job.storyboard)) return null;
  if (!Array.isArray(job.languages) || !job.languages.length || job.languages.length > 9 || !job.languages.every((l) => LANG.test(l))) return null;
  const languages = [...new Set(job.languages)];
  if (job.scripts === undefined) return { id: job.id, storyboard: job.storyboard, languages };
  if (!job.scripts || typeof job.scripts !== 'object') return null;
  const scripts = {};
  for (const lang of languages) {
    const steps = job.scripts[lang];
    if (!Array.isArray(steps) || !steps.length || steps.length > 8) return null;
    scripts[lang] = steps;
  }
  return { id: job.id, storyboard: job.storyboard, languages, scripts };
}

/** Seconds the job may still run when it would claim another recording: below this it stops and leaves it to the next start. */
export const MIN_TIME_FOR_NEXT_MS = 20 * 60_000;

/**
 * Records queued jobs one after another until none waits (so a request made while another was recording is not stranded)
 * or the deadline is near. Each language is uploaded on its own: one rejected or failed language does not lose the others.
 * @param {object} o
 * @param {string} o.backendUrl   https://api... (the platform API, without /api)
 * @param {string} o.workerKey    TUTORIAL_RECORDER_WORKER_KEY, the same value the backend holds
 * @param {(job: {storyboard: string, languages: string[], outDir: string, manifest: string, signal: AbortSignal, approvedScript?: string}) => Promise<void>} o.record
 * @param {string} o.workDir      empty folder for this run
 * @param {number} [o.deadline]   epoch ms by which the recording in progress is stopped (before the Azure replica timeout)
 * @returns {Promise<'idle'|'done'|'failed'>}  idle: nothing was waiting; failed: at least one job did not fully succeed
 */
export async function runWorker({ backendUrl, workerKey, record, workDir, deadline = Infinity, fetchImpl = fetch, log = console.log, now = Date.now }) {
  const base = `${backendUrl.replace(/\/+$/, '')}/api/video-tutorials/recorder`;
  const auth = { Authorization: `Bearer ${workerKey}` };
  const call = async (method, url, body, json = true) => {
    const res = await fetchImpl(url, { method, headers: json ? { ...auth, 'Content-Type': 'application/json' } : auth, body: json && body ? JSON.stringify(body) : body, signal: AbortSignal.timeout(10 * 60_000) });
    if (!res.ok && res.status !== 204) throw new Error(`${method} ${url.replace(base, '')} answered HTTP ${res.status}`);
    return res;
  };

  let ran = 0;
  let allOk = true;
  while (deadline - now() > MIN_TIME_FOR_NEXT_MS) {
    const claimed = await call('POST', `${base}/claim`, { protocol: PROTOCOL });
    if (claimed.status === 204) break;
    const job = readClaim(await claimed.json());
    if (!job) throw new Error('The backend sent a job this worker cannot read.');
    ran += 1;
    const dir = path.join(workDir, `job-${ran}`);
    mkdirSync(dir, { recursive: true });
    if (!(await runJob({ job, dir, record, call, jobUrl: `${base}/jobs/${job.id}`, deadline, now, log }))) allOk = false;
  }
  if (!ran) log('No recording is waiting.');
  return !ran ? 'idle' : allOk ? 'done' : 'failed';
}

async function runJob({ job, dir, record, call, jobUrl, deadline, now, log }) {
  log(`Recording "${job.storyboard}" in ${job.languages.join(', ')} (job ${job.id}).`);
  const problems = [];
  const manifest = path.join(dir, 'manifest.json');
  // The admin's approved words and clicks: a file the agent reads (never command-line text).
  let approvedScript;
  if (job.scripts) {
    approvedScript = path.join(dir, 'approved-script.json');
    writeFileSync(approvedScript, JSON.stringify({ scripts: job.scripts }));
  }
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), Math.max(0, Math.min(deadline - now(), 2 ** 31 - 1)));
  try {
    await record({ storyboard: job.storyboard, languages: job.languages, outDir: path.join(dir, 'out'), manifest, signal: stop.signal, ...(approvedScript ? { approvedScript } : {}) });
  } catch (err) {
    problems.push(stop.signal.aborted ? 'The time for this run ran out; record the missing languages again.' : String(err?.message ?? err));
  } finally {
    clearTimeout(timer);
  }
  // The agent writes the manifest even when a language failed: whatever was made is uploaded.
  const results = existsSync(manifest) ? (JSON.parse(readFileSync(manifest, 'utf8')).results ?? []) : [];
  let uploaded = 0;
  for (const r of results) {
    try {
      const form = new FormData();
      form.append('language', r.lang);
      form.append('video', new Blob([readFileSync(r.mp4)], { type: 'video/mp4' }), `tutorial-${r.lang}.mp4`);
      form.append('srt', new Blob([readFileSync(r.srt)], { type: 'application/x-subrip' }), `subtitles-${r.lang}.srt`);
      form.append('cover', new Blob([readFileSync(r.cover)], { type: 'image/png' }), `cover-${r.lang}.png`);
      await call('POST', `${jobUrl}/results`, form, false);
      uploaded += 1;
      log(`  uploaded ${r.lang} (${r.seconds} s)`);
    } catch (err) {
      problems.push(`${r.lang} upload: ${err?.message ?? err}`);
    }
  }
  if (!uploaded && !problems.length) problems.push('The agent produced no video.');
  // Only a short reason goes back: agent output can quote page text (never secrets), keep it brief anyway. 1000 characters: room for
  // several languages' step + model + provider reason ("ka: [translate] Model request failed (step: ..., gemini <model>, HTTP 404: ...)").
  const reason = problems.join('; ').replace(/\s+/g, ' ').slice(0, 1000);
  if (reason) log(`Recording problem: ${reason}`);
  await call('POST', `${jobUrl}/finish`, reason ? { ok: false, error: reason } : { ok: true }).catch((err) => log(`Could not report the end: ${err.message}`));
  return !reason;
}
