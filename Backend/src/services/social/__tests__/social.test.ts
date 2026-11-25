// Social auto-publisher with mocked Graph / Calendar APIs and an in-memory
// Prisma fake: env gating, IG container polling (Reel, carousel), FB
// carousel, connection test, calendar sync + access message, the approval
// gate in the scheduler, retries, and pipeline drafts.
import { isMetaConfigured, publishFacebook, publishInstagram, testMetaConnection } from '../meta';
import { deletePostEvent, upsertPostEvent } from '../calendar';
import { createPipelineDrafts, onPostApproved, runDuePosts, slotOnDay, utmUrl } from '../publisher';
import { writePost } from '../../marketingPlanner/agent';
import { writeJson } from '../../productAgent/ai';

type Row = Record<string, any>;
const db: { posts: Row[]; products: Row[]; items: Row[] } = { posts: [], products: [], items: [] };
const match = (row: Row, where: Row = {}): boolean =>
  Object.entries(where).every(([k, c]) => {
    if (k === 'OR') return (c as Row[]).some((w) => match(row, w));
    if (k === 'AND') return (c as Row[]).every((w) => match(row, w));
    if (c && typeof c === 'object' && !(c instanceof Date)) {
      if ('in' in c) return c.in.includes(row[k]);
      if ('not' in c) return row[k] !== c.not;
      if ('lte' in c) return row[k] != null && row[k] <= c.lte;
    }
    return row[k] === c;
  });

jest.mock('../../../lib/prisma', () => ({
  prisma: {
    marketingPost: {
      count: jest.fn(async ({ where }: any) => db.posts.filter((p) => match(p, where)).length),
      create: jest.fn(async ({ data }: any) => (db.posts.push({ id: `post${db.posts.length + 1}`, publishStatus: null, publishAttempts: 0, nextAttemptAt: null, calendarEventId: null, ...data }), data)),
      findMany: jest.fn(async ({ where }: any) => db.posts.filter((p) => match(p, where))),
      findUnique: jest.fn(async ({ where }: any) => {
        const p = db.posts.find((x) => x.id === where.id);
        return p ? { ...p, product: { title: 'Winter Set' } } : null;
      }),
      update: jest.fn(async ({ where, data }: any) => Object.assign(db.posts.find((p) => p.id === where.id)!, data)),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const rows = db.posts.filter((p) => match(p, where));
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      }),
    },
    digitalProduct: { findUnique: jest.fn(async ({ where }: any) => db.products.find((p) => p.id === where.id) ?? null) },
    pipelineItem: {
      findFirst: jest.fn(async ({ where }: any) => db.items.find((i) => i.productId === where.productId) ?? null),
      update: jest.fn(async ({ where, data }: any) => Object.assign(db.items.find((i) => i.id === where.id)!, data)),
    },
  },
}));
jest.mock('../../marketingPlanner/agent', () => ({
  ...jest.requireActual('../../marketingPlanner/agent'),
  writePost: jest.fn(async () => ({ caption: 'ახალი ზამთრის ნაკრები CDC მაღაზიაში.', hashtags: ['cdcstudio', 'wallart'] })),
}));
jest.mock('../../marketingPlanner/settings', () => ({
  ...jest.requireActual('../../marketingPlanner/settings'),
  getPlannerSettings: jest.fn(async () => ({ postHourTbilisi: 19, brandNotes: '', facebookPerWeek: 3, instagramPerWeek: 3, enabled: false })),
}));
jest.mock('../../productAgent/ai', () => ({ ...jest.requireActual('../../productAgent/ai'), writeJson: jest.fn(async () => ({ en: 'New cozy winter prints are in the CDC store.' })) }));

const ok = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as unknown as Response;
const ENV = { META_PAGE_ACCESS_TOKEN: 'tok', META_PAGE_ID: 'page1', INSTAGRAM_BUSINESS_ACCOUNT_ID: 'ig1' };
const setEnv = (on: boolean) => {
  for (const [k, v] of Object.entries(ENV)) {
    if (on) process.env[k] = v;
    else delete process.env[k];
  }
  delete process.env.META_IG_USER_ID;
};
const noWait = { pollMs: 0, timeoutMs: 10_000, sleep: async () => undefined };

beforeEach(() => {
  db.posts = [];
  db.products = [];
  db.items = [];
  setEnv(true);
  delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  delete process.env.GOOGLE_CALENDAR_CLIENT_EMAIL;
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('Meta config', () => {
  it('reports what is missing when env is not set, and reads the old IG name', () => {
    setEnv(false);
    expect(isMetaConfigured()).toEqual({ facebook: false, instagram: false, missing: ['META_PAGE_ACCESS_TOKEN', 'META_PAGE_ID', 'INSTAGRAM_BUSINESS_ACCOUNT_ID'] });
    process.env.META_PAGE_ACCESS_TOKEN = 't';
    process.env.META_IG_USER_ID = 'old-ig';
    expect(isMetaConfigured()).toMatchObject({ instagram: true, facebook: false });
  });

  it('test connection: page name, IG username, token expiry', async () => {
    process.env.META_APP_ID = 'app';
    process.env.META_APP_SECRET = 'secret';
    const f = jest.fn(async (u: string) => (u.includes('/me?') ? ok({ id: 'page1', name: 'CDC' }) : u.includes('/ig1?') ? ok({ id: 'ig1', username: 'cdc.studio' }) : ok({ data: { is_valid: true, expires_at: 0 } })));
    const r = await testMetaConnection(f as never);
    expect(r).toMatchObject({ page: { name: 'CDC' }, instagram: { username: 'cdc.studio' }, tokenExpiresAt: null, errors: [] });
    delete process.env.META_APP_ID;
    delete process.env.META_APP_SECRET;
  });
});

describe('Instagram publishing', () => {
  it('Reel: creates a REELS container, polls until FINISHED, then publishes', async () => {
    const calls: string[] = [];
    let polls = 0;
    const f = jest.fn(async (u: string, init?: RequestInit) => {
      const body = String(init?.body ?? '');
      calls.push(`${init?.method ?? 'GET'} ${u.split('?')[0].replace(/https:\/\/graph.facebook.com\/v[\d.]+/, '')}`);
      if (u.endsWith('/ig1/media') && body.includes('media_type=REELS')) return ok({ id: 'c1' });
      if (u.includes('/c1?')) return ok({ status_code: ++polls < 3 ? 'IN_PROGRESS' : 'FINISHED' });
      if (u.endsWith('/ig1/media_publish')) return ok({ id: 'm1' });
      if (u.includes('/m1?')) return ok({ permalink: 'https://instagram.com/reel/abc' });
      return ok({}, 400);
    });
    const r = await publishInstagram({ caption: 'c', mediaType: 'REEL', imageUrls: [], videoUrl: 'https://cdn/v.mp4' }, f as never, noWait);
    expect(r).toEqual({ id: 'm1', permalink: 'https://instagram.com/reel/abc' });
    expect(polls).toBe(3);
    expect(calls.filter((c) => c === 'POST /ig1/media_publish')).toHaveLength(1);
  });

  it('Carousel: one child container per image, then a CAROUSEL container', async () => {
    let n = 0;
    const bodies: string[] = [];
    const f = jest.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === 'POST') bodies.push(String(init.body));
      if (u.endsWith('/ig1/media')) return ok({ id: `k${++n}` });
      if (u.includes('fields=status_code')) return ok({ status_code: 'FINISHED' });
      if (u.endsWith('/media_publish')) return ok({ id: 'm9' });
      return ok({ permalink: 'p' });
    });
    await publishInstagram({ caption: 'c', mediaType: 'CAROUSEL', imageUrls: ['a', 'b', 'c'] }, f as never, noWait);
    expect(bodies.filter((b) => b.includes('is_carousel_item=true'))).toHaveLength(3);
    expect(bodies.find((b) => b.includes('media_type=CAROUSEL'))).toContain('children=k1%2Ck2%2Ck3');
  });

  it('fails clearly when Instagram reports a processing ERROR', async () => {
    const f = jest.fn(async (u: string) => (u.endsWith('/ig1/media') ? ok({ id: 'c1' }) : ok({ status_code: 'ERROR', status: 'Video too long' })));
    await expect(publishInstagram({ caption: 'c', mediaType: 'REEL', imageUrls: [], videoUrl: 'v' }, f as never, noWait)).rejects.toThrow(/Video too long/);
  });
});

it('Facebook carousel: unpublished photos attached to one feed post', async () => {
  const bodies: string[] = [];
  let n = 0;
  const f = jest.fn(async (u: string, init?: RequestInit) => {
    if (init?.method === 'POST') bodies.push(String(init.body));
    if (u.endsWith('/page1/photos')) return ok({ id: `ph${++n}` });
    if (u.endsWith('/page1/feed')) return ok({ id: 'page1_post' });
    return ok({ permalink_url: 'https://facebook.com/p' });
  });
  const r = await publishFacebook({ caption: 'c', mediaType: 'CAROUSEL', imageUrls: ['a', 'b'] }, f as never);
  expect(bodies.filter((b) => b.includes('published=false'))).toHaveLength(2);
  expect(decodeURIComponent(bodies.at(-1)!)).toContain('attached_media[1]={"media_fbid":"ph2"}');
  expect(r).toEqual({ id: 'page1_post', permalink: 'https://facebook.com/p' });
});

describe('Google Calendar', () => {
  const token = async () => 'gtok';
  const post = { platform: 'INSTAGRAM', scheduledAt: new Date('2026-12-01T15:00:00Z'), productTitle: 'Winter', adminUrl: 'https://cdc/admin', caption: 'c', calendarEventId: null as string | null };

  it('creates, then updates the same event', async () => {
    process.env.GOOGLE_CALENDAR_ID = 'cal@cdc';
    const f = jest.fn(async (_u: string, init?: RequestInit) => ok({ id: init?.method === 'POST' ? 'ev1' : 'ev1' }));
    const id = await upsertPostEvent(post, f as never, token);
    expect(id).toBe('ev1');
    await upsertPostEvent({ ...post, calendarEventId: 'ev1' }, f as never, token);
    expect(f.mock.calls.map((c) => (c[1] as RequestInit).method)).toEqual(['POST', 'PATCH']);
  });

  it('explains how to share the calendar when access is refused', async () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'bot@proj.iam.gserviceaccount.com', private_key: 'k' });
    const f = jest.fn(async () => ok({}, 403));
    await expect(upsertPostEvent(post, f as never, token)).rejects.toThrow(/bot@proj.iam.gserviceaccount.com.*Make changes to events/);
    await expect(deletePostEvent('gone', jest.fn(async () => ok({}, 404)) as never, token)).resolves.toBeUndefined();
  });
});

describe('approval gate + scheduler', () => {
  const base = (over: Row) => ({ platform: 'FACEBOOK', status: 'DRAFT', publishStatus: null, scheduledAt: new Date('2026-12-01T15:00:00Z'), caption: 'c', hashtags: [], productUrl: 'https://cdc/store/p1', imageUrl: 'https://cdn/c.jpg', mediaType: 'IMAGE', mediaUrls: ['https://cdn/c.jpg'], videoUrl: null, pipelineItemId: null, publishAttempts: 0, nextAttemptAt: null, source: 'PLANNER', visualsStatus: null, ...over });
  const fb = jest.fn(async (u: string) => (u.endsWith('/photos') ? ok({ id: 'ph', post_id: 'page1_1' }) : ok({ permalink_url: 'https://fb/1' })));

  it('never publishes a DRAFT; publishes an APPROVED scheduled post at its time', async () => {
    db.posts.push({ id: 'd', ...base({}) }, { id: 'a', ...base({ status: 'APPROVED', publishStatus: 'SCHEDULED' }) });
    const r = await runDuePosts(new Date('2026-12-01T16:00:00Z'), { fetchImpl: fb as never });
    expect(r.published).toBe(1);
    expect(db.posts.find((p) => p.id === 'd')).toMatchObject({ status: 'DRAFT', publishStatus: null });
    expect(db.posts.find((p) => p.id === 'a')).toMatchObject({ status: 'PUBLISHED', publishStatus: 'PUBLISHED', externalPostId: 'page1_1', permalink: 'https://fb/1' });
  });

  it('does not publish before the scheduled time', async () => {
    db.posts.push({ id: 'a', ...base({ status: 'APPROVED', publishStatus: 'SCHEDULED' }) });
    expect((await runDuePosts(new Date('2026-12-01T14:00:00Z'), { fetchImpl: fb as never })).published).toBe(0);
  });

  it('retries with backoff and marks FAILED with the reason after 4 attempts', async () => {
    db.posts.push({ id: 'a', ...base({ status: 'APPROVED', publishStatus: 'SCHEDULED' }) });
    const bad = jest.fn(async () => ok({ error: { message: 'Invalid image URL' } }, 400));
    let t = new Date('2026-12-01T16:00:00Z').getTime();
    for (let i = 0; i < 4; i++) {
      await runDuePosts(new Date(t), { fetchImpl: bad as never });
      t += 60 * 60_000;
    }
    expect(db.posts[0]).toMatchObject({ publishStatus: 'FAILED', publishAttempts: 4, status: 'APPROVED' });
    expect(db.posts[0].publishError).toMatch(/Invalid image URL/);
  });

  it('without Meta env an approved post is not scheduled (manual copy flow)', async () => {
    setEnv(false);
    db.posts.push({ id: 'a', ...base({ status: 'APPROVED' }) });
    expect(await onPostApproved('a')).toEqual({ scheduled: false, calendarWarning: null });
    expect(db.posts[0].publishStatus).toBeNull();
  });

  it('with Meta env approval schedules the post and moves the pipeline item to SCHEDULED', async () => {
    db.items.push({ id: 'i1', productId: 'p1', socialStatus: 'PENDING_APPROVAL' });
    db.posts.push({ id: 'a', ...base({ status: 'APPROVED', pipelineItemId: 'i1' }) });
    expect((await onPostApproved('a')).scheduled).toBe(true);
    expect(db.posts[0].publishStatus).toBe('SCHEDULED');
    expect(db.items[0].socialStatus).toBe('SCHEDULED');
  });
});

describe('pipeline drafts', () => {
  // The legacy raw-mockup drafts (kill switch off); format drafts: formatDrafts.test.ts.
  beforeAll(() => (process.env.SOCIAL_FORMATS_ENABLED = 'false'));
  afterAll(() => delete process.env.SOCIAL_FORMATS_ENABLED);
  beforeEach(() => {
    db.products.push({ id: 'p1', status: 'APPROVED', createdByAgent: true, title: 'ზამთარი', titleEn: 'Winter Set', description: 'd', descriptionEn: 'd', category: 'wall-art', price: 1500, imageUrl: 'https://cdn/c.jpg', previewImages: ['https://cdn/1.jpg'], previewVideoPortraitUrl: 'https://cdn/v.mp4' });
    db.items.push({ id: 'i1', productId: 'p1', socialStatus: 'NOT_ENABLED' });
  });

  it('creates FB + IG carousel + IG Reel as DRAFTs with UTM links, once', async () => {
    const now = new Date('2026-11-24T10:00:00Z');
    expect(await createPipelineDrafts('p1', now)).toBe(3);
    expect(db.posts.map((p) => [p.platform, p.mediaType, p.status])).toEqual([
      ['FACEBOOK', 'CAROUSEL', 'DRAFT'],
      ['INSTAGRAM', 'CAROUSEL', 'DRAFT'],
      ['INSTAGRAM', 'REEL', 'DRAFT'],
    ]);
    expect(db.posts[2].videoUrl).toBe('https://cdn/v.mp4');
    expect(db.posts[0].productUrl).toBe(utmUrl('p1', 'FACEBOOK'));
    expect(db.posts[0].productUrl).toContain('utm_campaign=studio_pipeline');
    expect(db.posts[0].caption).toContain('New cozy winter prints');
    expect(db.posts.every((p) => p.scheduledAt > now)).toBe(true);
    expect(db.items[0].socialStatus).toBe('PENDING_APPROVAL');
    expect(await createPipelineDrafts('p1', now)).toBe(0);
    expect(writePost).toHaveBeenCalledTimes(3);
    expect(writeJson).toHaveBeenCalled();
  });

  it('schedules at the planner hour (19:00 Tbilisi = 15:00 UTC) on the target day', () => {
    expect(slotOnDay(new Date('2026-11-24T10:00:00Z'), 1, 19).toISOString()).toBe('2026-11-25T15:00:00.000Z');
  });
});
