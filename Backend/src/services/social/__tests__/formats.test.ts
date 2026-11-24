// Stage 1 formats: Graph flows for IG/FB stories and FB Reels (mocked fetch),
// the IG Reels polling timeout, idempotent format drafting with the shared
// dedupe key, and the scheduler's approval/visuals/CMO gates.
import { publishFacebook, publishInstagram } from '../meta';
import { createFormatDrafts } from '../formatDrafts';
import { onPostApproved, onPostUnscheduled, runDuePosts } from '../publisher';
import { socialDedupeKey } from '../dedupe';
import { buildCarousel, buildReel, buildStory } from '../../brandKit/product';

type Row = Record<string, any>;
const db: { posts: Row[]; products: Row[] } = { posts: [], products: [] };
const match = (row: Row, where: Row = {}): boolean =>
  Object.entries(where).every(([k, c]) => {
    if (k === 'OR') return (c as Row[]).some((w) => match(row, w));
    if (k === 'AND') return (c as Row[]).every((w) => match(row, w));
    if (c && typeof c === 'object' && !(c instanceof Date)) {
      if ('in' in c) return c.in.includes(row[k]);
      if ('not' in c) return row[k] !== c.not;
      if ('lte' in c) return row[k] != null && row[k] <= c.lte;
    }
    return (row[k] ?? null) === c;
  });

jest.mock('../../../lib/prisma', () => ({
  prisma: {
    marketingPost: {
      findUnique: jest.fn(async ({ where }: any) => db.posts.find((p) => (where.id ? p.id === where.id : p.dedupeKey === where.dedupeKey)) ?? null),
      findMany: jest.fn(async ({ where }: any) => db.posts.filter((p) => match(p, where))),
      count: jest.fn(async ({ where }: any) => db.posts.filter((p) => match(p, where)).length),
      create: jest.fn(async ({ data }: any) => {
        if (data.dedupeKey && db.posts.some((p) => p.dedupeKey === data.dedupeKey)) throw Object.assign(new Error('unique'), { code: 'P2002' });
        const row = { id: `post${db.posts.length + 1}`, publishStatus: null, publishAttempts: 0, nextAttemptAt: null, ...data };
        db.posts.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => Object.assign(db.posts.find((p) => p.id === where.id)!, data)),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const rows = db.posts.filter((p) => match(p, where));
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      }),
    },
    digitalProduct: { findUnique: jest.fn(async ({ where }: any) => db.products.find((p) => p.id === where.id) ?? null) },
    pipelineItem: { findFirst: jest.fn(async () => null), update: jest.fn() },
    cmoTask: { updateMany: jest.fn(async () => ({ count: 0 })) },
  },
}));
jest.mock('../../marketingPlanner/settings', () => ({
  ...jest.requireActual('../../marketingPlanner/settings'),
  getPlannerSettings: jest.fn(async () => ({ postHourTbilisi: 19, brandNotes: '', facebookPerWeek: 3, instagramPerWeek: 3, enabled: false })),
}));
jest.mock('../../brandKit/product', () => ({
  ...jest.requireActual('../../brandKit/product'),
  productImages: jest.fn(async () => [Buffer.from('img')]),
  buildCarousel: jest.fn(async () => [1, 2, 3, 4, 5, 6].map((i) => ({ type: 'image', url: `https://cdn/s${i}.jpg`, width: 1080, height: 1350 }))),
  buildStory: jest.fn(async () => ({ type: 'image', url: 'https://cdn/story.jpg', width: 1080, height: 1920 })),
  buildReel: jest.fn(async () => ({ type: 'video', url: 'https://cdn/reel.mp4', width: 1080, height: 1920, durationSeconds: 12 })),
}));

const ok = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as unknown as Response;
const noWait = { pollMs: 0, timeoutMs: 10_000, sleep: async () => undefined };
const calls = (f: jest.Mock) => f.mock.calls.map(([u, init]) => `${init?.method ?? 'GET'} ${String(u).replace(/^https:\/\/graph\.facebook\.com\/v[\d.]+/, '').split('?')[0]}`);
const body = (f: jest.Mock, i: number) => Object.fromEntries(new URLSearchParams(f.mock.calls[i][1].body));

beforeEach(() => {
  db.posts = [];
  db.products = [];
  Object.assign(process.env, { META_PAGE_ACCESS_TOKEN: 'tok', META_PAGE_ID: 'page1', INSTAGRAM_BUSINESS_ACCOUNT_ID: 'ig1' });
  delete process.env.SOCIAL_FORMATS_ENABLED;
  jest.clearAllMocks();
});

describe('Graph flows', () => {
  it('Instagram story: STORIES container without caption -> poll -> media_publish', async () => {
    const f = jest.fn(async (u: string, init?: RequestInit) => {
      if (u.includes('/media_publish')) return ok({ id: 'm1' });
      if (init?.method === 'POST') return ok({ id: 'c1' });
      if (u.includes('/c1')) return ok({ status_code: 'FINISHED' });
      return ok({ permalink: 'https://ig/m1' });
    });
    const r = await publishInstagram({ caption: 'ignored', mediaType: 'STORY', imageUrls: ['https://cdn/story.jpg'] }, f as never, noWait);
    expect(r.id).toBe('m1');
    expect(body(f, 0)).toMatchObject({ media_type: 'STORIES', image_url: 'https://cdn/story.jpg' });
    expect(body(f, 0).caption).toBeUndefined();
    expect(calls(f)).toEqual(['POST /ig1/media', 'GET /c1', 'POST /ig1/media_publish', 'GET /m1']);
  });

  it('Facebook story: unpublished photo -> photo_stories', async () => {
    const f = jest.fn(async (u: string) => (u.endsWith('/photos') ? ok({ id: 'ph1' }) : ok({ success: true, post_id: 'story1' })));
    expect(await publishFacebook({ caption: '', mediaType: 'STORY', imageUrls: ['https://cdn/story.jpg'] }, f as never)).toEqual({ id: 'story1', permalink: null });
    expect(body(f, 0)).toMatchObject({ url: 'https://cdn/story.jpg', published: 'false' });
    expect(body(f, 1)).toMatchObject({ photo_id: 'ph1' });
    expect(calls(f)).toEqual(['POST /page1/photos', 'POST /page1/photo_stories']);
  });

  it('Facebook Reel: video_reels start -> hosted upload -> poll -> finish', async () => {
    let polls = 0;
    const f = jest.fn(async (u: string, init?: RequestInit) => {
      if (u.startsWith('https://rupload.facebook.com')) return ok({ success: true });
      if (u.includes('/video_reels') && String(init?.body).includes('upload_phase=start')) return ok({ video_id: 'v1', upload_url: 'https://rupload.facebook.com/video-upload/v23.0/v1' });
      if (u.includes('/video_reels')) return ok({ success: true });
      if (u.includes('/v1?') && u.includes('fields=status')) return ok({ status: { video_status: ++polls < 2 ? 'processing' : 'ready' } });
      return ok({ permalink_url: 'https://fb/reel/v1' });
    });
    const r = await publishFacebook({ caption: 'Hook\n\nValue', mediaType: 'REEL', imageUrls: [], videoUrl: 'https://cdn/reel.mp4' }, f as never, noWait);
    expect(r).toEqual({ id: 'v1', permalink: 'https://fb/reel/v1' });
    const upload = f.mock.calls.find(([u]) => String(u).startsWith('https://rupload'))!;
    expect((upload[1] as RequestInit).headers).toMatchObject({ file_url: 'https://cdn/reel.mp4', Authorization: 'OAuth tok' });
    const finish = f.mock.calls.findIndex(([, init]) => String(init?.body ?? '').includes('upload_phase=finish'));
    expect(body(f, finish)).toMatchObject({ video_id: 'v1', video_state: 'PUBLISHED', description: 'Hook\n\nValue' });
    expect(polls).toBe(2);
  });

  it('Facebook Reel falls back to /videos when the Page refuses video_reels', async () => {
    const f = jest.fn(async (u: string) => (u.includes('/video_reels') ? ok({ error: { message: 'no reels', code: 200 } }, 400) : u.endsWith('/videos') ? ok({ id: 'vid9' }) : ok({})));
    expect((await publishFacebook({ caption: 'c', mediaType: 'REEL', imageUrls: [], videoUrl: 'https://cdn/reel.mp4' }, f as never, noWait)).id).toBe('vid9');
  });

  it('Instagram Reel: times out with a clear error and never calls media_publish', async () => {
    const f = jest.fn(async (u: string, init?: RequestInit) => (init?.method === 'POST' ? ok({ id: 'c1' }) : ok({ status_code: 'IN_PROGRESS' })));
    let clock = 0;
    const realNow = Date.now;
    Date.now = () => (clock += 60_000);
    try {
      await expect(publishInstagram({ caption: 'c', mediaType: 'REEL', imageUrls: [], videoUrl: 'https://cdn/reel.mp4' }, f as never, { pollMs: 0, timeoutMs: 120_000, sleep: async () => undefined })).rejects.toThrow(/timed out/);
    } finally {
      Date.now = realNow;
    }
    expect(body(f, 0)).toMatchObject({ media_type: 'REELS', video_url: 'https://cdn/reel.mp4', share_to_feed: 'true' });
    expect(calls(f)).not.toContain('POST /ig1/media_publish');
  });
});

describe('format drafts', () => {
  const product = { id: 'p1', status: 'APPROVED', createdByAgent: true, title: 'ტროპიკული გეომეტრია', titleEn: 'Tropical Geometry', description: 'd', descriptionEn: 'd', category: 'wall-art', price: 1500, imageUrl: 'https://cdn/c.jpg', previewImages: [], etsyListingId: null };
  const caption = async () => ({ hook: 'სამი პრინტი ერთ ნაკრებში', caption: 'სამი პრინტი ერთ ნაკრებში\n\nvalue\ncta', hashtags: ['CDCStudio', 'a', 'b', 'c', 'd'] });
  const now = new Date('2026-11-24T10:00:00Z');

  it('creates carousel, story and reel DRAFTs per platform with visuals, then is idempotent', async () => {
    db.products.push(product);
    expect(await createFormatDrafts('p1', { now, caption })).toBe(6);
    expect(db.posts.map((p) => `${p.platform}:${p.mediaType}:${p.status}:${p.visualsStatus}`).sort()).toEqual([
      'FACEBOOK:CAROUSEL:DRAFT:READY', 'FACEBOOK:REEL:DRAFT:READY', 'FACEBOOK:STORY:DRAFT:READY',
      'INSTAGRAM:CAROUSEL:DRAFT:READY', 'INSTAGRAM:REEL:DRAFT:READY', 'INSTAGRAM:STORY:DRAFT:READY',
    ]);
    const carousel = db.posts.find((p) => p.mediaType === 'CAROUSEL')!;
    expect(carousel.mediaUrls).toHaveLength(6);
    expect(carousel.mediaItems[0]).toMatchObject({ width: 1080, height: 1350 });
    expect(carousel.dedupeKey).toBe(socialDedupeKey('p1', carousel.platform, 'CAROUSEL', 'GE'));
    expect(db.posts.find((p) => p.mediaType === 'REEL')!.videoUrl).toBe('https://cdn/reel.mp4');
    expect(db.posts.find((p) => p.mediaType === 'STORY')!.hashtags).toEqual([]);
    expect(db.posts.every((p) => p.hookText === 'სამი პრინტი ერთ ნაკრებში' && p.locale === 'ka')).toBe(true);
    // Visuals are rendered once per format and shared by FB + IG.
    expect(buildCarousel).toHaveBeenCalledTimes(1);
    expect(buildReel).toHaveBeenCalledTimes(1);
    expect(buildStory).toHaveBeenCalledTimes(1);
    expect(await createFormatDrafts('p1', { now, caption })).toBe(0);
    expect(db.posts).toHaveLength(6);
  });

  it('skips a key the CMO queue already drafted (shared dedupe key)', async () => {
    db.products.push(product);
    db.posts.push({ id: 'cmo1', source: 'CMO', status: 'DRAFT', dedupeKey: socialDedupeKey('p1', 'INSTAGRAM', 'CAROUSEL', 'GE', 'LAUNCH') });
    expect(await createFormatDrafts('p1', { now, caption })).toBe(5);
    expect(db.posts.filter((p) => p.platform === 'INSTAGRAM' && p.mediaType === 'CAROUSEL')).toHaveLength(0);
  });

  it('marks visuals FAILED (approval is refused by the route) when rendering fails', async () => {
    db.products.push(product);
    (buildReel as jest.Mock).mockRejectedValueOnce(new Error('ffmpeg missing'));
    await createFormatDrafts('p1', { now, caption });
    const reels = db.posts.filter((p) => p.mediaType === 'REEL');
    expect(reels.every((p) => p.visualsStatus === 'FAILED' && /ffmpeg missing/.test(p.visualsError))).toBe(true);
  });

  it('does nothing for an unapproved product', async () => {
    db.products.push({ ...product, status: 'PENDING' });
    expect(await createFormatDrafts('p1', { now, caption })).toBe(0);
  });
});

describe('scheduler gates', () => {
  const post = (over: Row) => ({ platform: 'INSTAGRAM', status: 'APPROVED', publishStatus: 'SCHEDULED', scheduledAt: new Date('2026-12-01T15:00:00Z'), caption: 'c', hashtags: [], productUrl: 'https://cdc/store/p1', imageUrl: 'https://cdn/s.jpg', mediaType: 'STORY', mediaUrls: ['https://cdn/s.jpg'], videoUrl: null, pipelineItemId: null, publishAttempts: 0, nextAttemptAt: null, source: 'PIPELINE', visualsStatus: 'READY', ...over });
  const at = new Date('2026-12-01T16:00:00Z');

  it('never calls Graph for a DRAFT, a CMO-mirrored post, or visuals still rendering', async () => {
    db.posts.push({ id: 'd', ...post({ status: 'DRAFT', publishStatus: null }) }, { id: 'c', ...post({ source: 'CMO' }) }, { id: 'v', ...post({ visualsStatus: 'PENDING' }) });
    const f = jest.fn();
    expect(await runDuePosts(at, { fetchImpl: f as never, igOpts: noWait })).toEqual({ published: 0, failed: 0 });
    expect(f).not.toHaveBeenCalled();
  });

  it('approving a CMO-mirrored post releases its CMO task; rejecting it skips the task', async () => {
    const { prisma } = jest.requireMock('../../../lib/prisma');
    db.posts.push({ id: 'c', ...post({ source: 'CMO', publishStatus: null }) });
    expect((await onPostApproved('c')).scheduled).toBe(true);
    expect(prisma.cmoTask.updateMany).toHaveBeenCalledWith({ where: { marketingPostId: 'c', status: 'PENDING_APPROVAL' }, data: expect.objectContaining({ status: 'SCHEDULED' }) });
    db.posts[0].status = 'REJECTED';
    await onPostUnscheduled('c');
    expect(prisma.cmoTask.updateMany).toHaveBeenLastCalledWith({ where: { marketingPostId: 'c', status: { in: ['SCHEDULED', 'PENDING_APPROVAL'] } }, data: { status: 'SKIPPED', error: 'Rejected by an admin.' } });
  });

  it('publishes an approved story as STORIES', async () => {
    db.posts.push({ id: 's', ...post({}) });
    const f = jest.fn(async (u: string, init?: RequestInit) => (u.includes('/media_publish') ? ok({ id: 'm1' }) : init?.method === 'POST' ? ok({ id: 'c1' }) : ok({ status_code: 'FINISHED' })));
    expect((await runDuePosts(at, { fetchImpl: f as never, igOpts: noWait })).published).toBe(1);
    expect(body(f, 0)).toMatchObject({ media_type: 'STORIES' });
    expect(db.posts[0]).toMatchObject({ status: 'PUBLISHED', externalPostId: 'm1' });
  });
});
