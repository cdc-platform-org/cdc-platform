// Studio pipeline runner: resume after a restart continues from the first
// unfinished item and never redoes a finished one; cancel stops before the
// next item; the monthly budget stops the job. Prisma is an in-memory fake,
// the product agent is mocked.
import { runProductOnce } from '../../productAgent';
import { getProductAgentSettings, getSpendSummary } from '../../productAgent/settings';
import { cancelJob, createJob, resumePipelineJobs } from '../runner';

type Row = Record<string, any>;
const db: { jobs: Row[]; items: Row[] } = { jobs: [], items: [] };

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([k, cond]) => {
    if (cond && typeof cond === 'object' && 'in' in cond) return cond.in.includes(row[k]);
    if (cond && typeof cond === 'object' && 'not' in cond) return row[k] !== cond.not;
    return row[k] === cond;
  });
}
function apply(row: Row, data: Row) {
  for (const [k, v] of Object.entries(data)) row[k] = v && typeof v === 'object' && 'increment' in v ? (row[k] ?? 0) + v.increment : v;
  return row;
}
const withItems = (job: Row) => ({ ...job, items: db.items.filter((i) => i.jobId === job.id).sort((a, b) => a.index - b.index) });

jest.mock('../../../lib/prisma', () => ({
  prisma: {
    pipelineJob: {
      create: jest.fn(async ({ data }: any) => {
        const job = { id: `job${db.jobs.length + 1}`, status: 'QUEUED', costUsd: 0, startedAt: null, ...data, items: undefined };
        db.jobs.push(job);
        data.items.create.forEach((it: Row) => db.items.push({ id: `${job.id}-i${it.index}`, jobId: job.id, status: 'QUEUED', designStatus: 'PENDING', storeStatus: 'PENDING', productId: null, steps: {}, costUsd: 0, ...it }));
        return withItems(job);
      }),
      findUnique: jest.fn(async ({ where, include }: any) => {
        const j = db.jobs.find((x) => x.id === where.id);
        return j ? (include ? withItems(j) : { ...j }) : null;
      }),
      findMany: jest.fn(async ({ where }: any) => db.jobs.filter((j) => matches(j, where)).map((j) => ({ id: j.id }))),
      update: jest.fn(async ({ where, data }: any) => apply(db.jobs.find((x) => x.id === where.id)!, data)),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const rows = db.jobs.filter((j) => matches(j, where));
        rows.forEach((r) => apply(r, data));
        return { count: rows.length };
      }),
    },
    pipelineItem: {
      findMany: jest.fn(async ({ where }: any) => db.items.filter((i) => matches(i, where)).sort((a, b) => a.index - b.index)),
      findUnique: jest.fn(async ({ where }: any) => {
        const i = db.items.find((x) => x.id === where.id);
        return i ? { ...i } : null;
      }),
      update: jest.fn(async ({ where, data }: any) => apply(db.items.find((x) => x.id === where.id)!, data)),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const rows = db.items.filter((i) => matches(i, where));
        rows.forEach((r) => apply(r, data));
        return { count: rows.length };
      }),
    },
  },
}));
jest.mock('../../productAgent', () => ({ runProductOnce: jest.fn() }));
jest.mock('../../productAgent/settings', () => ({ getProductAgentSettings: jest.fn(), getSpendSummary: jest.fn() }));

const run = jest.mocked(runProductOnce);
const plan = { count: 4, category: 'PRINTS' as const, theme: { en: 'winter', ka: 'ზამთარი' }, notes: '' };

async function settle(jobId: string) {
  for (let i = 0; i < 200; i++) {
    const s = db.jobs.find((j) => j.id === jobId)?.status;
    if (s !== 'QUEUED' && s !== 'RUNNING' && db.jobs.find((j) => j.id === jobId)?.finishedAt) return;
    await new Promise((r) => setImmediate(r));
  }
  throw new Error('job did not finish');
}

beforeEach(() => {
  db.jobs = [];
  db.items = [];
  run.mockReset();
  jest.mocked(getProductAgentSettings).mockResolvedValue({ monthlyBudgetUsd: 300 } as never);
  jest.mocked(getSpendSummary).mockResolvedValue({ todayUsd: 0, monthUsd: 10, monthProducts: 0 });
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  let n = 0;
  run.mockImplementation(async (_c, _t, opts) => {
    await opts?.onPhase?.('design');
    await opts?.onPhase?.('store');
    n += 1;
    return { runId: `run${n}`, status: 'SUCCEEDED', productId: `new${n}`, costUsd: 1.5, error: null, qa: [] };
  });
});

afterEach(() => jest.restoreAllMocks());

it('runs every item through design and store and ends WAITING_APPROVAL', async () => {
  const job = await createJob({ command: 'make 4 winter prints', plan, source: 'CLI', userId: null });
  await settle(job.id);
  const items = db.items.filter((i) => i.jobId === job.id);
  expect(items.every((i) => i.status === 'WAITING_APPROVAL' && i.designStatus === 'DONE' && i.storeStatus === 'DONE')).toBe(true);
  expect(items.every((i) => i.etsyStatus === undefined || i.etsyStatus === 'NOT_ENABLED')).toBe(true);
  const done = db.jobs.find((j) => j.id === job.id)!;
  expect(done.status).toBe('WAITING_APPROVAL');
  expect(done.report).toMatchObject({ total: 4, created: 4, failed: 0, totalCostUsd: 6 });
  // The job's theme is passed to the product agent instead of its own pick.
  expect(run.mock.calls[0][2]?.theme?.theme).toBe('winter');
});

it('resumes after a restart from the first unfinished item, never redoing finished ones', async () => {
  db.jobs.push({ id: 'jobR', status: 'RUNNING', plan, costUsd: 3, startedAt: new Date() });
  const item = (index: number, extra: Row) => ({ id: `jobR-i${index}`, jobId: 'jobR', index, category: 'PRINTS', theme: 'winter', steps: {}, costUsd: 0, ...extra });
  db.items.push(
    item(0, { status: 'WAITING_APPROVAL', designStatus: 'DONE', storeStatus: 'DONE', productId: 'old0' }),
    // Restart hit after the product was saved but before the item was marked done.
    item(1, { status: 'RUNNING', designStatus: 'DONE', storeStatus: 'RUNNING', productId: 'old1' }),
    // Restart hit mid-design: nothing was saved, so this one runs again.
    item(2, { status: 'RUNNING', designStatus: 'RUNNING', storeStatus: 'PENDING', productId: null }),
    item(3, { status: 'QUEUED', designStatus: 'PENDING', storeStatus: 'PENDING', productId: null })
  );
  expect(await resumePipelineJobs()).toBe(1);
  await settle('jobR');
  expect(run).toHaveBeenCalledTimes(2);
  const byIndex = (i: number) => db.items.find((x) => x.id === `jobR-i${i}`)!;
  expect(byIndex(0).productId).toBe('old0');
  expect(byIndex(1)).toMatchObject({ productId: 'old1', status: 'WAITING_APPROVAL', storeStatus: 'DONE' });
  expect(byIndex(2)).toMatchObject({ productId: 'new1', status: 'WAITING_APPROVAL' });
  expect(byIndex(3)).toMatchObject({ productId: 'new2', status: 'WAITING_APPROVAL' });
  expect(db.jobs[0].report).toMatchObject({ total: 4, created: 4 });
});

it('cancel stops the job before its next item', async () => {
  let release!: () => void;
  run.mockImplementationOnce(async () => {
    await new Promise<void>((r) => (release = r));
    return { runId: 'r1', status: 'SUCCEEDED', productId: 'p1', costUsd: 1, error: null, qa: [] };
  });
  const job = await createJob({ command: 'x', plan, source: 'ADMIN', userId: 'u1' });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  expect(await cancelJob(job.id)).toBe(true);
  release();
  await settle(job.id);
  expect(run).toHaveBeenCalledTimes(1);
  const items = db.items.filter((i) => i.jobId === job.id);
  expect(items.filter((i) => i.status === 'CANCELLED')).toHaveLength(3);
  expect(db.jobs.find((j) => j.id === job.id)).toMatchObject({ status: 'CANCELLED', report: expect.objectContaining({ created: 1, cancelled: 3 }) });
});

it('stops at the product agent monthly budget', async () => {
  jest.mocked(getSpendSummary).mockResolvedValue({ todayUsd: 0, monthUsd: 300, monthProducts: 0 });
  const job = await createJob({ command: 'x', plan, source: 'ADMIN', userId: 'u1' });
  await settle(job.id);
  expect(run).not.toHaveBeenCalled();
  expect(db.jobs.find((j) => j.id === job.id)).toMatchObject({ status: 'FAILED', report: expect.objectContaining({ failed: 4 }) });
});

it('marks the failed step when the product agent fails during design', async () => {
  run.mockImplementation(async (_c, _t, opts) => {
    await opts?.onPhase?.('design');
    return { runId: 'rf', status: 'FAILED', productId: null, costUsd: 0.2, error: 'Image generation failed (CONTENT_FILTER)', qa: [] };
  });
  const job = await createJob({ command: 'x', plan: { ...plan, count: 1 }, source: 'ADMIN', userId: 'u1' });
  await settle(job.id);
  expect(db.items[0]).toMatchObject({ status: 'FAILED', designStatus: 'FAILED', storeStatus: 'SKIPPED' });
  expect(db.items[0].steps.design.error).toContain('CONTENT_FILTER');
});

it('marks an item QA_FAILED with the QA reasons and publishes nothing', async () => {
  const verdicts = [
    { kind: 'coloring' as const, attempt: 1, ok: false, problems: ['grey shading'], at: 't1' },
    { kind: 'coloring' as const, attempt: 2, ok: false, problems: ['text in the art'], at: 't2' },
  ];
  run.mockImplementation(async (_c, _t, opts) => {
    await opts?.onPhase?.('design');
    return { runId: 'rq', status: 'QA_FAILED', productId: null, costUsd: 0.3, error: 'QA_FAILED (coloring): text in the art', qa: verdicts };
  });
  const job = await createJob({ command: 'x', plan: { ...plan, count: 1, category: 'COLORING_BOOK', pageCount: 40 }, source: 'ADMIN', userId: 'u1' });
  await settle(job.id);
  expect(run.mock.calls[0][2]?.generator).toEqual({ pageCount: 40 });
  expect(db.items[0]).toMatchObject({ status: 'QA_FAILED', designStatus: 'FAILED', storeStatus: 'SKIPPED', productId: null });
  expect(db.items[0].steps.qa).toEqual(verdicts);
  expect(db.jobs[0]).toMatchObject({ status: 'FAILED', report: expect.objectContaining({ failed: 1, qaFailed: 1, created: 0 }) });
  expect(db.jobs[0].report.failures[0].error).toContain('text in the art');
});
