// Planner publishing fixes: Facebook native scheduling (create / re-create on
// edit / delete on unapprove / sync), our scheduler skipping META_SCHEDULED
// posts (no double post), "publish now", "back to the queue" and the 409
// guard on the manual "mark published" action. Graph is a mocked fetch.
import express from 'express';
import type { AddressInfo } from 'net';
import { canScheduleNatively, deleteFacebookScheduled, fetchFacebookPostState, scheduleFacebookNative, FB_SCHEDULE_WINDOW } from '../fbSchedule';
import { onPostApproved, onPostUnscheduled, publishNow, requeuePost, runDuePosts, syncMetaScheduled } from '../publisher';
import plannerRouter from '../../../routes/admin/adminMarketingPlanner';

type Row = Record<string, any>;
const db: { posts: Row[]; audit: Row[] } = { posts: [], audit: [] };
const match = (row: Row, where: Row = {}): boolean =>
  Object.entries(where).every(([k, c]) => {
    if (k === 'OR') return (c as Row[]).some((w) => match(row, w));
    if (k === 'AND') return (c as Row[]).every((w) => match(row, w));
    if (c && typeof c === 'object' && !(c instanceof Date)) {
      if ('in' in c) return c.in.includes(row[k]);
      if ('not' in c) return (row[k] ?? null) !== c.not;
      if ('lte' in c) return row[k] != null && row[k] <= c.lte;
    }
    return (row[k] ?? null) === c;
  });

jest.mock('../../../lib/prisma', () => ({
  prisma: {
    marketingPost: {
      findUnique: jest.fn(async ({ where }: any) => db.posts.find((p) => p.id === where.id) ?? null),
      findMany: jest.fn(async ({ where }: any) => db.posts.filter((p) => match(p, where))),
      update: jest.fn(async ({ where, data }: any) => Object.assign(db.posts.find((p) => p.id === where.id)!, data)),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const rows = db.posts.filter((p) => match(p, where));
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      }),
    },
    pipelineItem: { findFirst: jest.fn(async () => null), update: jest.fn() },
    cmoTask: { updateMany: jest.fn(async () => ({ count: 0 })) },
    auditLog: { create: jest.fn(async ({ data }: any) => db.audit.push(data)) },
  },
}));
jest.mock('../../../middleware/auth', () => ({
  authenticate: (req: any, _res: any, next: any) => ((req.user = { id: 'admin1' }), next()),
  requireAdminRole: () => (_req: any, _res: any, next: any) => next(),
}));

const ok = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as unknown as Response;
const NOW = new Date('2026-11-25T16:00:00Z');
const base = (over: Row): Row => ({
  id: 'p1', platform: 'FACEBOOK', status: 'APPROVED', publishStatus: null, mediaType: 'IMAGE', source: 'PLANNER',
  scheduledAt: new Date('2026-12-01T15:00:00Z'), caption: 'ახალი პოსტი', hashtags: ['cdc'], productUrl: 'https://cdc.org.ge/store/x',
  imageUrl: 'https://cdn/a.jpg', mediaUrls: ['https://cdn/a.jpg'], videoUrl: null, visualsStatus: null, externalPostId: null,
  permalink: null, publishAttempts: 0, nextAttemptAt: null, publishError: null, pipelineItemId: null, calendarEventId: null, ...over,
});
/** Graph fake: photos -> ph{n}, feed -> page_{n}, DELETE ok, GET post state configurable. */
function graphFake(opts: { feedError?: boolean; deleteError?: boolean; state?: Row } = {}) {
  let n = 0;
  return jest.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === 'DELETE') return opts.deleteError ? ok({ error: { message: 'boom', code: 2 } }, 500) : ok({ success: true });
    if (u.endsWith('/photos')) return ok({ id: `ph${++n}` });
    if (u.endsWith('/feed')) return opts.feedError ? ok({ error: { message: 'Invalid parameter', code: 100 } }, 400) : ok({ id: `page1_${++n}` });
    return ok(opts.state ?? {});
  });
}
const body = (f: jest.Mock, i: number) => Object.fromEntries(new URLSearchParams(f.mock.calls[i][1].body));
const calls = (f: jest.Mock) => f.mock.calls.map(([u, init]) => `${init?.method ?? 'GET'} ${String(u).replace(/^https:\/\/graph\.facebook\.com\/v[\d.]+/, '').split('?')[0]}`);

beforeAll(() => jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask'] }));
afterAll(() => jest.useRealTimers());
beforeEach(() => {
  db.posts = [];
  db.audit = [];
  Object.assign(process.env, { META_PAGE_ACCESS_TOKEN: 'tok', META_PAGE_ID: 'page1', INSTAGRAM_BUSINESS_ACCOUNT_ID: 'ig1' });
  delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
});

describe('Graph helpers', () => {
  it('only FB photo/carousel posts 15 min .. 29 days ahead are native-scheduled', () => {
    const p = { platform: 'FACEBOOK', mediaType: 'IMAGE', mediaUrls: ['x'], imageUrl: 'x' };
    expect(canScheduleNatively({ ...p, scheduledAt: new Date(NOW.getTime() + 60 * 60_000) }, NOW).ok).toBe(true);
    expect(canScheduleNatively({ ...p, scheduledAt: new Date(NOW.getTime() + 5 * 60_000) }, NOW).ok).toBe(false);
    expect(canScheduleNatively({ ...p, scheduledAt: new Date(NOW.getTime() + FB_SCHEDULE_WINDOW.maxMs + 60_000) }, NOW).ok).toBe(false);
    expect(canScheduleNatively({ ...p, mediaType: 'REEL', scheduledAt: new Date(NOW.getTime() + 60 * 60_000) }, NOW).ok).toBe(false);
    expect(canScheduleNatively({ ...p, platform: 'INSTAGRAM', scheduledAt: new Date(NOW.getTime() + 60 * 60_000) }, NOW).ok).toBe(false);
  });

  it('creates a scheduled multi-photo post: temporary unpublished photos -> feed with scheduled_publish_time', async () => {
    const f = graphFake();
    const at = new Date('2026-12-01T15:00:00Z');
    expect(await scheduleFacebookNative({ caption: 'c', imageUrls: ['https://cdn/1.jpg', 'https://cdn/2.jpg'], scheduledAt: at }, f as never)).toBe('page1_3');
    expect(calls(f)).toEqual(['POST /page1/photos', 'POST /page1/photos', 'POST /page1/feed']);
    expect(body(f, 0)).toMatchObject({ url: 'https://cdn/1.jpg', published: 'false', temporary: 'true' });
    expect(body(f, 2)).toMatchObject({ message: 'c', published: 'false', scheduled_publish_time: String(at.getTime() / 1000), 'attached_media[0]': '{"media_fbid":"ph1"}', 'attached_media[1]': '{"media_fbid":"ph2"}' });
  });

  it('deletes a scheduled post (already-gone counts as deleted) and reads is_published', async () => {
    const del = graphFake();
    await deleteFacebookScheduled('page1_9', del as never);
    expect(calls(del)).toEqual(['DELETE /page1_9']);
    await expect(deleteFacebookScheduled('gone', jest.fn(async () => ok({ error: { message: 'no', code: 100 } }, 400)) as never)).resolves.toBeUndefined();
    expect(await fetchFacebookPostState('page1_9', graphFake({ state: { is_published: true, permalink_url: 'https://fb/p' } }) as never)).toEqual({ isPublished: true, permalink: 'https://fb/p' });
    expect(await fetchFacebookPostState('gone', jest.fn(async () => ok({ error: { message: 'no', code: 100 } }, 400)) as never)).toBeNull();
  });
});

describe('approval -> Meta Planner', () => {
  it('approving a FB photo post inside the window schedules it in Meta (META_SCHEDULED + id)', async () => {
    db.posts.push(base({}));
    const f = graphFake();
    await onPostApproved('p1', f as never);
    expect(db.posts[0]).toMatchObject({ publishStatus: 'META_SCHEDULED', externalPostId: 'page1_2', publishError: null });
    expect(body(f, 1).message).toContain('https://cdc.org.ge/store/x'); // FB caption carries the product link
  });

  it('falls back to our scheduler with the error on the card when Graph refuses', async () => {
    db.posts.push(base({}));
    await onPostApproved('p1', graphFake({ feedError: true }) as never);
    expect(db.posts[0].publishStatus).toBe('SCHEDULED');
    expect(db.posts[0].externalPostId).toBeNull();
    expect(db.posts[0].publishError).toMatch(/our scheduler will publish it on time: .*Invalid parameter/);
  });

  it('keeps Instagram, reels and far-future FB posts on our scheduler (no Graph call)', async () => {
    db.posts.push(base({ id: 'ig', platform: 'INSTAGRAM' }), base({ id: 'reel', mediaType: 'REEL', videoUrl: 'https://cdn/r.mp4' }), base({ id: 'far', scheduledAt: new Date('2027-02-01T15:00:00Z') }));
    const f = graphFake();
    for (const id of ['ig', 'reel', 'far']) await onPostApproved(id, f as never);
    expect(f).not.toHaveBeenCalled();
    expect(db.posts.map((p) => p.publishStatus)).toEqual(['SCHEDULED', 'SCHEDULED', 'SCHEDULED']);
  });

  it('an edit re-creates the Meta post (delete old, create new); a failed delete never creates a second one', async () => {
    db.posts.push(base({ publishStatus: 'META_SCHEDULED', externalPostId: 'page1_old' }));
    const f = graphFake();
    await onPostApproved('p1', f as never);
    expect(calls(f)).toEqual(['DELETE /page1_old', 'POST /page1/photos', 'POST /page1/feed']);
    expect(db.posts[0]).toMatchObject({ publishStatus: 'META_SCHEDULED', externalPostId: 'page1_2' });

    const bad = graphFake({ deleteError: true });
    await onPostApproved('p1', bad as never);
    expect(calls(bad)).toEqual(['DELETE /page1_2']);
    expect(db.posts[0]).toMatchObject({ publishStatus: 'META_SCHEDULED', externalPostId: 'page1_2' });
    expect(db.posts[0].publishError).toMatch(/not applied in Meta/);
  });

  it('unapprove / reject deletes the scheduled Meta post', async () => {
    db.posts.push(base({ status: 'DRAFT', publishStatus: 'META_SCHEDULED', externalPostId: 'page1_7' }));
    const f = graphFake();
    expect(await onPostUnscheduled('p1', f as never)).toEqual({ metaError: null });
    expect(calls(f)).toEqual(['DELETE /page1_7']);
    expect(db.posts[0]).toMatchObject({ publishStatus: null, externalPostId: null });
  });

  it('reports (and keeps tracking) a Meta post it could not delete', async () => {
    db.posts.push(base({ status: 'DRAFT', publishStatus: 'META_SCHEDULED', externalPostId: 'page1_7' }));
    const r = await onPostUnscheduled('p1', graphFake({ deleteError: true }) as never);
    expect(r.metaError).toMatch(/delete it in Business Suite/);
    expect(db.posts[0]).toMatchObject({ publishStatus: 'META_SCHEDULED', externalPostId: 'page1_7' });
  });
});

describe('scheduler', () => {
  it('never publishes a META_SCHEDULED post itself (no double post)', async () => {
    db.posts.push(base({ publishStatus: 'META_SCHEDULED', externalPostId: 'page1_2', scheduledAt: new Date('2026-11-25T15:00:00Z') }));
    const f = graphFake();
    expect(await runDuePosts(NOW, { fetchImpl: f as never })).toEqual({ published: 0, failed: 0 });
    expect(f).not.toHaveBeenCalled();
  });

  it('sync tick mirrors what Meta published, and flags a post deleted in Business Suite', async () => {
    const past = new Date('2026-11-25T15:00:00Z');
    db.posts.push(base({ id: 'a', publishStatus: 'META_SCHEDULED', externalPostId: 'page1_2', scheduledAt: past }));
    expect(await syncMetaScheduled(NOW, graphFake({ state: { is_published: true, permalink_url: 'https://fb/p' } }) as never)).toEqual({ published: 1, missing: 0 });
    expect(db.posts[0]).toMatchObject({ status: 'PUBLISHED', publishStatus: 'PUBLISHED', permalink: 'https://fb/p' });

    db.posts.push(base({ id: 'b', publishStatus: 'META_SCHEDULED', externalPostId: 'gone', scheduledAt: past }));
    await syncMetaScheduled(NOW, jest.fn(async () => ok({ error: { message: 'no', code: 100 } }, 400)) as never);
    expect(db.posts[1]).toMatchObject({ publishStatus: 'FAILED' });
  });
});

describe('publish now / back to the queue', () => {
  it('publish now moves the time to now; a Meta-scheduled post is removed from Meta first', async () => {
    db.posts.push(base({ publishStatus: 'META_SCHEDULED', externalPostId: 'page1_5' }));
    const f = graphFake();
    await publishNow('p1', NOW, f as never);
    expect(calls(f)).toEqual(['DELETE /page1_5']);
    expect(db.posts[0]).toMatchObject({ scheduledAt: NOW, publishStatus: 'SCHEDULED', externalPostId: null, publishAttempts: 0 });
    // ...and the next scheduler tick publishes it.
    const pub = jest.fn(async (u: string) => (String(u).endsWith('/photos') ? ok({ id: 'ph', post_id: 'page1_99' }) : ok({ permalink_url: 'https://fb/99' })));
    expect((await runDuePosts(NOW, { fetchImpl: pub as never })).published).toBe(1);
  });

  it('publish now refuses drafts, CMO posts and the manual flow', async () => {
    db.posts.push(base({ status: 'DRAFT', publishStatus: null }), base({ id: 'c', source: 'CMO', publishStatus: 'SCHEDULED' }), base({ id: 'm', publishStatus: null }));
    await expect(publishNow('p1', NOW)).rejects.toThrow(/Only an approved/);
    await expect(publishNow('c', NOW)).rejects.toThrow(/CMO/);
    await expect(publishNow('m', NOW)).rejects.toThrow(/already being published/);
  });

  it('requeue puts a published-by-hand post that never reached Meta back on the schedule', async () => {
    db.posts.push(base({ platform: 'INSTAGRAM', status: 'PUBLISHED', publishStatus: 'SCHEDULED', publishedAt: NOW }));
    const r = await requeuePost('p1');
    expect(r.post).toMatchObject({ status: 'APPROVED', publishStatus: 'SCHEDULED', publishedAt: null });
    db.posts.push(base({ id: 'real', status: 'PUBLISHED', externalPostId: 'page1_1' }));
    await expect(requeuePost('real')).rejects.toThrow(/never reached Meta/);
  });
});

describe('admin routes', () => {
  async function call(method: string, path: string): Promise<{ status: number; body: any }> {
    const app = express();
    app.use(express.json());
    app.use('/mp', plannerRouter);
    const server = app.listen(0);
    try {
      const { port } = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${port}/mp${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: '{}' });
      return { status: res.status, body: await res.json().catch(() => null) };
    } finally {
      server.close();
    }
  }

  it('409 on "mark published" while auto-publishing (SCHEDULED / META_SCHEDULED / PUBLISHING)', async () => {
    for (const ps of ['SCHEDULED', 'META_SCHEDULED', 'PUBLISHING']) {
      db.posts = [base({ publishStatus: ps })];
      const r = await call('POST', '/posts/p1/published');
      expect(r.status).toBe(409);
      expect(db.posts[0].status).toBe('APPROVED');
    }
  });

  it('manual flow (no auto-publishing) can still be marked published', async () => {
    db.posts = [base({ publishStatus: null })];
    expect((await call('POST', '/posts/p1/published')).status).toBe(200);
    expect(db.posts[0].status).toBe('PUBLISHED');
  });

  it('requeue endpoint is audit-logged', async () => {
    db.posts = [base({ platform: 'INSTAGRAM', status: 'PUBLISHED', publishStatus: 'SCHEDULED' })];
    const r = await call('POST', '/posts/p1/requeue');
    expect(r.status).toBe(200);
    expect(r.body.data.status).toBe('APPROVED');
    expect(db.audit).toEqual([expect.objectContaining({ action: 'MARKETING_POST_REQUEUED', targetType: 'MARKETING_POST', targetId: 'p1', performedById: 'admin1' })]);
  });

  it('publish-now endpoint returns the post with the new time', async () => {
    db.posts = [base({ platform: 'INSTAGRAM', publishStatus: 'SCHEDULED' })];
    const r = await call('POST', '/posts/p1/publish-now');
    expect(r.status).toBe(200);
    expect(r.body.data.publishStatus).toBe('SCHEDULED');
    expect(new Date(r.body.data.scheduledAt).getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });
});
