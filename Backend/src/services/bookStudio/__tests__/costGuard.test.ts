import { CostCapError, CostEventRecord, CostLimits, CostStore, CostTx, createCostGuard } from '../cost/costGuard';

// In-memory store: single-threaded JS plus a promise chain stands in for the DB advisory lock.
function memoryStore(): { store: CostStore; rows: CostEventRecord[] } {
  const rows: CostEventRecord[] = [];
  let seq = 0;
  let chain: Promise<unknown> = Promise.resolve();
  const tx: CostTx = {
    async findByKey(k) {
      return rows.find((r) => r.projectId === k.projectId && r.module === k.module && r.stage === k.stage && r.itemKey === k.itemKey && r.attempt === k.attempt) ?? null;
    },
    async sumSpend(f) {
      return rows
        .filter((r) => r.status !== 'RELEASED' && (!f.since || r.createdAt >= f.since) && (!f.projectId || r.projectId === f.projectId) && (!f.module || r.module === f.module))
        .reduce((s, r) => s + (r.actualUsd ?? r.estimatedUsd), 0);
    },
    async insert(row) {
      const rec: CostEventRecord = { ...row, id: `e${++seq}`, status: 'RESERVED', actualUsd: null };
      rows.push(rec);
      return rec;
    },
    async reopen(id, estimatedUsd) {
      const r = rows.find((x) => x.id === id)!;
      Object.assign(r, { status: 'RESERVED', estimatedUsd, actualUsd: null });
      return r;
    },
    async settle(id, patch) {
      const r = rows.find((x) => x.id === id)!;
      Object.assign(r, { status: 'SETTLED', actualUsd: patch.actualUsd });
      return r;
    },
    async release(id) {
      rows.find((x) => x.id === id)!.status = 'RELEASED';
    },
    async releaseStale(cutoff) {
      const stale = rows.filter((r) => r.status === 'RESERVED' && r.createdAt < cutoff);
      stale.forEach((r) => { r.status = 'RELEASED'; });
      return stale.length;
    },
  };
  const store: CostStore = {
    transaction<T>(fn: (t: CostTx) => Promise<T>) {
      const run = chain.then(() => fn(tx));
      chain = run.catch(() => undefined);
      return run;
    },
  };
  return { store, rows };
}

const LIMITS: CostLimits = {
  dailyCapUsd: 50,
  monthlyCapUsd: 400,
  projectCapUsd: 15,
  projectActive: true,
  modules: {
    'book-engine': { enabled: true, capUsd: 15 },
    marketing: { enabled: false, capUsd: 5 },
    audio: { enabled: false, capUsd: 15 },
    film: { enabled: false, capUsd: 30 },
  },
};

function setup(overrides: Partial<CostLimits> = {}, now = new Date('2026-12-15T10:00:00Z')) {
  const m = memoryStore();
  const clock = { now };
  const guard = createCostGuard({ store: m.store, getLimits: async () => ({ ...LIMITS, ...overrides }), now: () => clock.now });
  return { ...m, guard, clock };
}

const req = (over: Record<string, unknown> = {}) => ({ projectId: 'p1', module: 'book-engine' as const, stage: 'draft', itemKey: 'ch1', estimateUsd: 1, ...over });

describe('costGuard', () => {
  test('reserves then settles, and spend uses the actual cost', async () => {
    const { guard, rows } = setup();
    const r = await guard.reserve(req({ estimateUsd: 2 }));
    expect(rows[0].status).toBe('RESERVED');
    const { overrunUsd } = await r.settle(2.5);
    expect(overrunUsd).toBeCloseTo(0.5);
    expect(rows[0]).toMatchObject({ status: 'SETTLED', actualUsd: 2.5 });
  });

  test('a disabled module is refused before anything is recorded', async () => {
    const { guard, rows } = setup();
    await expect(guard.reserve(req({ module: 'film' }))).rejects.toMatchObject({ code: 'MODULE_DISABLED' });
    expect(rows).toHaveLength(0);
  });

  test('project cap blocks the call that would cross it', async () => {
    const { guard } = setup();
    await guard.reserve(req({ stage: 'a', estimateUsd: 14 }));
    await expect(guard.reserve(req({ stage: 'b', estimateUsd: 1.01 }))).rejects.toMatchObject({ code: 'PROJECT_CAP', limitUsd: 15 });
    await expect(guard.reserve(req({ stage: 'c', estimateUsd: 1 }))).resolves.toBeDefined(); // exactly reaching the cap is allowed
  });

  test('daily cap is shared across projects and resets at 00:00 UTC', async () => {
    const { guard, clock } = setup({ projectCapUsd: 100, modules: { ...LIMITS.modules, 'book-engine': { enabled: true, capUsd: 100 } } });
    await guard.reserve(req({ projectId: 'p1', estimateUsd: 30 }));
    await guard.reserve(req({ projectId: 'p2', estimateUsd: 20 }));
    await expect(guard.reserve(req({ projectId: 'p3', estimateUsd: 0.5 }))).rejects.toMatchObject({ code: 'DAILY_CAP', limitUsd: 50 });
    clock.now = new Date('2026-12-16T00:00:01Z');
    await expect(guard.reserve(req({ projectId: 'p3', estimateUsd: 0.5 }))).resolves.toBeDefined();
  });

  test('monthly cap is enforced when the daily cap is fine', async () => {
    const { guard } = setup({ dailyCapUsd: 1000, monthlyCapUsd: 10, projectCapUsd: 100, modules: { ...LIMITS.modules, 'book-engine': { enabled: true, capUsd: 100 } } });
    await guard.reserve(req({ estimateUsd: 9 }));
    await expect(guard.reserve(req({ stage: 'x', estimateUsd: 2 }))).rejects.toMatchObject({ code: 'MONTHLY_CAP' });
  });

  test('idempotent: the same key returns the same reservation and counts once', async () => {
    const { guard, rows } = setup();
    const a = await guard.reserve(req({ estimateUsd: 5 }));
    const b = await guard.reserve(req({ estimateUsd: 5 }));
    expect(b.reused).toBe(true);
    expect(b.id).toBe(a.id);
    expect(rows).toHaveLength(1);
  });

  test('a released reservation frees its budget and the key can be retried', async () => {
    const { guard } = setup();
    const a = await guard.reserve(req({ estimateUsd: 15 }));
    await a.release('failed');
    const b = await guard.reserve(req({ estimateUsd: 15 }));
    expect(b.reused).toBe(false);
  });

  test('parallel reservations cannot both squeeze under the same cap', async () => {
    const { guard } = setup();
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) => guard.reserve(req({ stage: `s${i}`, estimateUsd: 4 }))),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3); // 3 x 4 = 12 <= 15, the 4th would be 16
    expect(results.filter((r) => r.status === 'rejected').every((r) => (r as PromiseRejectedResult).reason instanceof CostCapError)).toBe(true);
  });

  test('guarded() settles on success and releases on failure', async () => {
    const { guard, rows } = setup();
    await expect(guard.guarded(req({ stage: 'ok' }), async () => ({ result: 'done', actualUsd: 0.4 }))).resolves.toBe('done');
    await expect(guard.guarded(req({ stage: 'bad' }), async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(rows.map((r) => r.status)).toEqual(['SETTLED', 'RELEASED']);
  });

  test('guarded() refuses to run the same paid step twice', async () => {
    const { guard } = setup();
    await guard.guarded(req(), async () => ({ result: 1, actualUsd: 1 }));
    await expect(guard.guarded(req(), async () => ({ result: 2, actualUsd: 1 }))).rejects.toMatchObject({ code: 'ALREADY_RESERVED' });
  });

  test('stale reservations from a crashed run are released', async () => {
    const { guard, rows, clock } = setup();
    await guard.reserve(req());
    clock.now = new Date('2026-12-15T11:00:00Z');
    expect(await guard.releaseStale(30 * 60 * 1000)).toBe(1);
    expect(rows[0].status).toBe('RELEASED');
  });

  test('rejects a negative or non-finite estimate; archived projects cannot spend', async () => {
    const { guard } = setup({ projectActive: false });
    await expect(guard.reserve(req({ estimateUsd: -1 }))).rejects.toMatchObject({ code: 'INVALID_ESTIMATE' });
    await expect(guard.reserve(req({ estimateUsd: NaN }))).rejects.toMatchObject({ code: 'INVALID_ESTIMATE' });
    await expect(guard.reserve(req())).rejects.toMatchObject({ code: 'PROJECT_NOT_ACTIVE' });
  });
});
