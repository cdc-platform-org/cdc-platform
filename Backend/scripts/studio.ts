/**
 * Studio pipeline CLI — runs the same jobs as /admin/studio-pipeline from a
 * terminal, against the deployed backend.
 *
 *   npm run studio -- "შექმენი 5 ზამთრის პრინტი"     preview, confirm, run, follow progress
 *   npm run studio -- "..." --yes                     skip the confirmation
 *   npm run studio -- status [jobId]                  recent jobs, or one job's items
 *   npm run studio -- report <jobId>                  final report of a job
 *   npm run studio -- gateway                         AI gateway queue / budget per tier
 *   npm run studio -- cancel <jobId>                  stop a job before its next product
 *
 * Config (env vars win over the file): Backend/.env.studio (gitignored,
 * example in .env.studio.example) with STUDIO_API_URL (backend base URL) and
 * STUDIO_CLI_TOKEN (must match the backend's STUDIO_CLI_TOKEN). The token is
 * never printed. API: Backend/src/routes/admin/adminStudioPipeline.ts.
 */
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import dotenv from 'dotenv';

const envFile = path.join(__dirname, '..', '.env.studio');
const fileEnv = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const API_URL = (process.env.STUDIO_API_URL || fileEnv.STUDIO_API_URL || '').trim().replace(/\/+$/, '');
const TOKEN = (process.env.STUDIO_CLI_TOKEN || fileEnv.STUDIO_CLI_TOKEN || '').trim();
const POLL_MS = 5_000;
const ACTIVE = new Set(['QUEUED', 'RUNNING']);

type Json = any; // CLI-only: responses are printed, not modelled in detail.

function fail(message: string): never {
  console.error(`error: ${message}`);
  process.exit(1);
}

function base(): string {
  if (!API_URL) fail(`STUDIO_API_URL is not set (env or ${envFile}).`);
  if (TOKEN.length < 32) fail(`STUDIO_CLI_TOKEN is missing or shorter than 32 characters (env or ${envFile}).`);
  return `${API_URL.endsWith('/api') ? API_URL : `${API_URL}/api`}/admin/studio-pipeline`;
}

async function api(method: 'GET' | 'POST', route: string, body?: unknown): Promise<Json> {
  const res = await fetch(`${base()}${route}`, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: Json;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text.slice(0, 300) };
  }
  if (!res.ok) fail(`${method} ${route} -> HTTP ${res.status}: ${data?.message ?? JSON.stringify(data?.errors ?? data).slice(0, 300)}`);
  return data;
}

function ask(question: string): Promise<boolean> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) =>
    rl.question(question, (answer) => {
      rl.close();
      resolve(/^(y|yes|კი|დიახ)$/i.test(answer.trim()));
    })
  );
}

const usd = (v: unknown) => (typeof v === 'number' ? `$${v.toFixed(2)}` : '-');
const time = () => new Date().toLocaleTimeString();

function printPlan(plan: Json) {
  console.log(`Plan: ${plan.count} x ${plan.category}`);
  console.log(`Theme: ${plan.theme.ka} / ${plan.theme.en}`);
  if (plan.notes) console.log(`Notes: ${plan.notes}`);
}

function itemLine(item: Json): string {
  const err = item.steps?.store?.error || item.steps?.design?.error;
  return [
    `#${item.index + 1}`.padEnd(4),
    `design=${item.designStatus}`.padEnd(18),
    `store=${item.storeStatus}`.padEnd(17),
    `etsy=${item.etsyStatus}`.padEnd(17),
    `social=${item.socialStatus}`.padEnd(19),
    item.productId ? `product=${item.productId}` : '',
    err ? `error: ${String(err).slice(0, 160)}` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

function printReport(job: Json) {
  const r = job.report;
  console.log(`\nJob ${job.id}: ${job.status}`);
  if (!r) {
    console.log(job.error ? `Error: ${job.error}` : 'No report yet.');
    return;
  }
  console.log(`Created ${r.created}/${r.total}, failed ${r.failed}, cancelled ${r.cancelled}, cost ${usd(r.totalCostUsd)}`);
  if (r.stoppedReason) console.log(`Stopped: ${r.stoppedReason}`);
  for (const p of r.products) console.log(`  #${p.index + 1} ${p.productId}  ${p.adminUrl}`);
  for (const f of r.failures) console.log(`  #${f.index + 1} FAILED: ${f.error}`);
  if (r.created) console.log('New products are PENDING: approve them on the admin products page.');
}

async function follow(jobId: string) {
  const seen = new Map<string, string>();
  let lastStatus = '';
  for (;;) {
    const { data: job } = await api('GET', `/jobs/${jobId}`);
    if (job.status !== lastStatus) {
      console.log(`[${time()}] job ${job.status}`);
      lastStatus = job.status;
    }
    for (const item of job.items ?? []) {
      const line = itemLine(item);
      if (seen.get(item.id) !== line) {
        console.log(`[${time()}] ${line}`);
        seen.set(item.id, line);
      }
    }
    if (!ACTIVE.has(job.status) && job.finishedAt) return printReport(job);
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

async function runCommand(command: string, yes: boolean) {
  console.log('Parsing the command...');
  const { data } = await api('POST', '/preview', { command });
  printPlan(data.plan);
  if (!yes && !(await ask('Run this job? [y/N] '))) return console.log('Not started.');
  const { data: job } = await api('POST', '/jobs', { command, plan: data.plan });
  console.log(`Job ${job.id} created. Following progress (Ctrl+C stops watching; the job keeps running on the server).`);
  await follow(job.id);
}

async function status(jobId?: string) {
  if (jobId) {
    const { data: job } = await api('GET', `/jobs/${jobId}`);
    console.log(`Job ${job.id}: ${job.status}  cost ${usd(job.costUsd)}  "${job.command}"`);
    for (const item of job.items ?? []) console.log(`  ${itemLine(item)}`);
    return;
  }
  const { data: jobs } = await api('GET', '/jobs?pageSize=10');
  if (!jobs.length) return console.log('No jobs yet.');
  for (const j of jobs) console.log(`${j.id}  ${String(j.status).padEnd(16)} ${new Date(j.createdAt).toLocaleString()}  ${j._count?.items ?? '?'} items  ${j.plan?.theme?.en ?? j.command}`);
}

async function gateway() {
  const { data } = await api('GET', '/gateway/stats');
  for (const t of data) {
    const tokens = t.tokenBudgetPerMinute ? `${t.tokensUsedLastMinute}/${t.tokenBudgetPerMinute} tok/min` : 'no token cap';
    const reqs = t.requestBudgetPerMinute ? `${t.requestsLastMinute}/${t.requestBudgetPerMinute} req/min` : `${t.requestsLastMinute} req/min`;
    console.log(`${t.tier.padEnd(6)} ${String(t.deployment || 'not configured').padEnd(14)} queued ${t.queued}  running ${t.running}/${t.concurrency}  ${tokens}  ${reqs}  429s/h ${t.rateLimitedLastHour}${t.pausedUntil ? `  paused until ${t.pausedUntil}` : ''}`);
    if (t.lastError) console.log(`       last error ${t.lastError.kind}: ${t.lastError.message}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const yes = args.includes('--yes') || args.includes('-y');
  const rest = args.filter((a) => a !== '--yes' && a !== '-y');
  const [first, second] = rest;
  switch (first) {
    case undefined:
    case 'help':
    case '--help':
      return console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(4, 11).map((l) => l.replace(/^ \* ?/, '')).join('\n'));
    case 'status':
      return status(second);
    case 'report':
      if (!second) fail('usage: npm run studio -- report <jobId>');
      return printReport((await api('GET', `/jobs/${second}`)).data);
    case 'gateway':
      return gateway();
    case 'cancel':
      if (!second) fail('usage: npm run studio -- cancel <jobId>');
      await api('POST', `/jobs/${second}/cancel`);
      return console.log(`Job ${second} cancelled; the product being made now will still finish.`);
    default:
      return runCommand(rest.join(' '), yes);
  }
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
