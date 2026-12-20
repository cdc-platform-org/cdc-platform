// Process entry of the tutorial recorder (Azure Container Apps Job, or `node workers/tutorial-recorder/entry.mjs` locally):
// reads its settings from the environment, records whatever is queued (worker.mjs) and exits.
//   TUTORIAL_RECORDER_BACKEND_URL  the platform API origin, e.g. https://api.cdc.org.ge
//   TUTORIAL_RECORDER_WORKER_KEY   shared with the backend (same name there)
//   TUTORIAL_SITE_URL              the site that is recorded, default https://www.cdc.org.ge
//   GEMINI_API_KEY, AZURE_SPEECH_KEY, AZURE_SPEECH_REGION, AZURE_OPENAI_*   voices / narration (read by the agent itself)
//   TUTORIAL_RECORDER_MAX_MINUTES  how long one run may record, default 52 (the job's replica timeout is 60)
//   TUTORIAL_RECORDER_ENV_FILE=1   local runs only: the agent reads those keys from the repo's backend env file instead
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runWorker } from './worker.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// The agent that ships next to this worker; TUTORIAL_REPO_ROOT only says where its packages (Playwright) and the Frontend sources are.
const agent = path.resolve(here, '../../scripts/tutorial-agent/run.mjs');
const repoRoot = process.env.TUTORIAL_REPO_ROOT || path.resolve(here, '../..');
// Local runs only: the agent reads its keys from the repo's backend env file itself (the image has none; there they are job secrets).
const useEnvFile = process.env.TUTORIAL_RECORDER_ENV_FILE === '1';

function need(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set.`);
  return value;
}

const site = (process.env.TUTORIAL_SITE_URL || 'https://www.cdc.org.ge').replace(/\/+$/, '');
if (!site.startsWith('https://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(site)) throw new Error('TUTORIAL_SITE_URL must be https.');
const isLocalSite = site.startsWith('http://');

/** Runs the agent as its own process (so a crash in Chromium cannot take the upload with it). Arguments, never a shell. */
const record = ({ storyboard, languages, outDir, manifest, signal, approvedScript }) => new Promise((resolve, reject) => {
  const args = [agent, '--tool', storyboard, '--lang', languages.join(','), '--auth', 'demo', '--base-url', site,
    ...(useEnvFile ? [] : ['--no-env-file']), '--out-dir', outDir, '--manifest', manifest, ...(isLocalSite ? [] : ['--remote-demo']),
    // The admin-approved script (worker.mjs): the agent plays it word for word, no model call.
    ...(approvedScript ? ['--approved-script', approvedScript] : [])];
  const child = spawn(process.execPath, args, { cwd: repoRoot, env: { ...process.env, TUTORIAL_REPO_ROOT: repoRoot }, stdio: ['ignore', 'inherit', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => { process.stderr.write(d); stderr = (stderr + d).slice(-2000); });
  child.on('error', reject);
  // The run's deadline: stop the agent so whatever it finished is still uploaded before Azure ends the replica.
  signal?.addEventListener('abort', () => child.kill(), { once: true });
  child.on('close', (code) => (code === 0 ? resolve() : reject(new Error((stderr.match(/ERROR: (.+)/)?.[1] ?? `the agent exited with code ${code}`).trim()))));
});

const workDir = mkdtempSync(path.join(tmpdir(), 'tutorial-recorder-'));
try {
  // TUTORIAL_RECORDER_MAX_MINUTES: stays a few minutes under the job's replica timeout (provision.ps1: 60 min) to leave time to upload.
  const minutes = Number(process.env.TUTORIAL_RECORDER_MAX_MINUTES) || 52;
  const outcome = await runWorker({ backendUrl: need('TUTORIAL_RECORDER_BACKEND_URL'), workerKey: need('TUTORIAL_RECORDER_WORKER_KEY'), record, workDir, deadline: Date.now() + minutes * 60_000 });
  process.exitCode = outcome === 'failed' ? 1 : 0;
} catch (err) {
  console.error(`Recorder stopped: ${err.message}`);
  process.exitCode = 1;
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
