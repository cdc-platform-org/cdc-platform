// The freshness check on the real database (network and model injected, one test folder so the shared test DB cannot interfere):
// it never trashes on its own any more (owner rule 2026-12-20) - a 404 / 410 is QUEUED at once as a broken link, a server error at
// the second failure in a row, outdated material is queued as OUTDATED; a changed llms.txt / .md source becomes a new PENDING
// version (once), a first check only records the fingerprint; links outside the allow-list are never fetched by freshness itself.
import type { KnowledgeIssueType } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { TRASH_REASON, contentHashOf } from '../../knowledgeBase/canonical';
import { updateDocument } from '../../knowledgeBase/documents';
import { CuratorFetchError, FetchedPage } from '../curatorFetch';
import { FreshnessDeps, checkFreshness } from '../freshness';
import { LinkCheck } from '../linkValidator';

const PREFIX = 'fresh-test--';
const DAY = 24 * 60 * 60 * 1000;
const longAgo = (days: number) => new Date(Date.now() - days * DAY);
let folderId: string;

const autonomyBefore = process.env.KNOWLEDGE_AGENT_AUTONOMY;
beforeAll(async () => {
  await prisma.knowledgeFolder.deleteMany({ where: { slug: 'fresh-test-folder' } });
  folderId = (await prisma.knowledgeFolder.create({ data: { slug: 'fresh-test-folder', nameKa: 'ტესტი', nameEn: 'Freshness test', sortOrder: 990 } })).id;
});
beforeEach(async () => {
  delete process.env.KNOWLEDGE_AGENT_AUTONOMY; // on by default
  await prisma.cdcKnowledgeDocument.deleteMany({ where: { OR: [{ sourceFilename: { startsWith: PREFIX } }, { folderId }] } });
  await prisma.knowledgeIssue.deleteMany({ where: { sourceFilename: { startsWith: PREFIX } } });
  await prisma.knowledgeFolder.update({ where: { id: folderId }, data: { stalenessDays: null } });
});
afterAll(async () => {
  if (autonomyBefore === undefined) delete process.env.KNOWLEDGE_AGENT_AUTONOMY;
  else process.env.KNOWLEDGE_AGENT_AUTONOMY = autonomyBefore;
  await prisma.cdcKnowledgeDocument.deleteMany({ where: { OR: [{ sourceFilename: { startsWith: PREFIX } }, { folderId }] } });
  await prisma.knowledgeIssue.deleteMany({ where: { sourceFilename: { startsWith: PREFIX } } });
  await prisma.knowledgeFolder.deleteMany({ where: { id: folderId } });
  await prisma.$disconnect();
});

type Seed = { name: string; url?: string | null; createdBy?: 'ADMIN' | 'CURATOR_AGENT'; key?: string; status?: 'PUBLISHED' | 'DRAFT'; originHash?: string | null; reviewedAt?: Date | null; createdAt?: Date; text?: string };
async function seed(s: Seed) {
  const checked = longAgo(30); // ONE instant: verifiedAt == freshnessCheckedAt means "last check passed"
  const doc = await prisma.cdcKnowledgeDocument.create({
    data: {
      sourceFilename: `${PREFIX}${s.name}`, chunkIndex: 0, totalChunks: 1, content: s.text ?? `Note ${s.name}`, folderId, status: s.status ?? 'PUBLISHED', visibility: 'PUBLIC',
      createdBy: s.createdBy ?? 'CURATOR_AGENT', sourceUrl: s.url === undefined ? 'https://nextjs.org/docs/app/getting-started' : s.url, canonicalKey: s.key ?? (s.url ? `url:${s.url}` : `file:${PREFIX}${s.name}`),
      originContentHash: s.originHash ?? null, verifiedAt: checked, freshnessCheckedAt: checked, reviewedAt: s.reviewedAt === undefined ? longAgo(1) : s.reviewedAt, ...(s.createdAt ? { createdAt: s.createdAt } : {}),
      contentHash: contentHashOf([s.text ?? `Note ${s.name}`]),
    },
  });
  await prisma.cdcKnowledgeChunk.create({ data: { documentId: doc.id, chunkIndex: 0, content: doc.content, embedding: [0.1, 0.2], tokenCount: 3 } });
  return doc;
}
const row = (name: string) => prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: `${PREFIX}${name}` } });
const check = (over: Partial<LinkCheck>): LinkCheck => ({ ok: false, finalUrl: null, status: 404, reason: 'HTTP_ERROR: HTTP 404', checkedAt: new Date(), ...over });
const okPage = (url: string, text: string): FetchedPage => ({ requestedUrl: url, finalUrl: url, status: 200, contentType: 'text/plain', bytes: text.length, text });
const run = (deps: FreshnessDeps) => checkFreshness({ force: true, folderId }, { redistill: undefined, ...deps });
const issue = (name: string, issueType: KnowledgeIssueType) => prisma.knowledgeIssue.findUnique({ where: { sourceFilename_issueType: { sourceFilename: `${PREFIX}${name}`, issueType } } });

describe('dead links: queued for an admin, never trashed', () => {
  it('a 404 is queued at once as a broken link with its reason; the document and its vectors stay', async () => {
    const doc = await seed({ name: 'dead.md', url: 'https://nextjs.org/docs/app/old-page' });
    const validateLink = jest.fn(async () => check({ status: 404 }));
    const first = await run({ validateLink });
    expect(first.trashed).toEqual([]);
    expect(first.broken.map((b) => b.sourceFilename)).toEqual([`${PREFIX}dead.md`]);
    expect(await issue('dead.md', 'BROKEN_LINK')).toMatchObject({ status: 'OPEN', reason: 'ბმული გატეხილია (404)' });
    expect(first.issues).toMatchObject({ brokenLinks: expect.any(Number) });

    await run({ validateLink });
    expect((await row('dead.md')).status).toBe('PUBLISHED');
    expect(await prisma.cdcKnowledgeChunk.count({ where: { documentId: doc.id } })).toBe(1);
    expect(await issue('dead.md', 'BROKEN_LINK')).toMatchObject({ status: 'OPEN', occurrences: 2 });
  });

  it('410 is named in the reason; nobody\'s document is trashed, whoever made it and whatever the autonomy switch says', async () => {
    await seed({ name: 'gone.md', createdBy: 'ADMIN', url: 'https://nextjs.org/docs/app/gone' });
    await seed({ name: 'agent.md', url: 'https://nextjs.org/docs/app/b' });
    const validateLink = jest.fn(async () => check({ status: 410, reason: 'HTTP_ERROR: HTTP 410' }));
    for (const autonomy of [undefined, 'false']) {
      if (autonomy) process.env.KNOWLEDGE_AGENT_AUTONOMY = autonomy;
      else delete process.env.KNOWLEDGE_AGENT_AUTONOMY;
      await run({ validateLink });
      await run({ validateLink });
    }
    expect((await row('gone.md')).status).toBe('PUBLISHED');
    expect((await row('agent.md')).status).toBe('PUBLISHED');
    expect(await issue('gone.md', 'BROKEN_LINK')).toMatchObject({ status: 'OPEN', reason: 'ბმული გატეხილია (410)' });
  });

  it('a server error once stays hidden (WATCH); twice in a row it is queued; a later pass resolves it', async () => {
    await seed({ name: 'flaky.md', url: 'https://nextjs.org/docs/app/flaky' });
    const validateLink = jest.fn(async () => check({ status: 503, reason: 'HTTP_ERROR: HTTP 503' }));
    await run({ validateLink });
    expect(await issue('flaky.md', 'BROKEN_LINK')).toMatchObject({ status: 'WATCH' });
    await run({ validateLink });
    expect(await issue('flaky.md', 'BROKEN_LINK')).toMatchObject({ status: 'OPEN', reason: 'სერვერის შეცდომა (503)' });
    expect((await row('flaky.md')).status).toBe('PUBLISHED');
    await run({ validateLink: async (url: string) => check({ ok: true, status: 200, reason: null, finalUrl: url }) });
    expect(await issue('flaky.md', 'BROKEN_LINK')).toMatchObject({ status: 'RESOLVED' });
  });

  it('an origin outside the allow-list (a video a note was distilled from) is never fetched or checked', async () => {
    await seed({ name: 'video-note.md', createdBy: 'ADMIN', url: 'https://www.youtube.com/watch?v=abc' });
    const validateLink = jest.fn(async () => check({}));
    const fetchText = jest.fn();
    const checkExternalLink = jest.fn(async () => check({}));
    const r = await run({ validateLink, fetchText, checkExternalLink });
    expect(validateLink).not.toHaveBeenCalled();
    expect(fetchText).not.toHaveBeenCalled();
    expect(checkExternalLink).not.toHaveBeenCalled(); // a video platform page is not even status-checked
    expect(r.checked).toBe(0);
    expect((await row('video-note.md')).status).toBe('PUBLISHED');
  });
});

describe('review fixes', () => {
  it('documents without an allow-listed link never take a slot in the queue (no starvation)', async () => {
    for (const n of [1, 2, 3]) await seed({ name: `site-path-${n}.md`, createdBy: 'ADMIN', url: `/dashboard/tools/x${n}` });
    await seed({ name: 'official.md', url: 'https://nextjs.org/docs/app/routing' });
    const validateLink = jest.fn(async (url: string) => check({ ok: true, status: 200, reason: null, finalUrl: url }));
    const r = await checkFreshness({ force: true, folderId, limit: 1 }, { validateLink, redistill: undefined });
    expect(validateLink).toHaveBeenCalledWith('https://nextjs.org/docs/app/routing');
    expect(r.checked).toBe(1);
  });

  it('a timeout alone stays hidden; a 404 after it is queued at once, and nothing is trashed', async () => {
    await seed({ name: 'imported.md', createdBy: 'ADMIN', url: 'https://nextjs.org/docs/app/moved' });
    await run({ validateLink: async () => check({ status: null, reason: 'TIMEOUT: slow' }) });
    expect(await issue('imported.md', 'BROKEN_LINK')).toMatchObject({ status: 'WATCH', reason: 'საიტი დროულად არ პასუხობს (timeout)' });
    await run({ validateLink: async () => check({ status: 404 }) });
    expect(await issue('imported.md', 'BROKEN_LINK')).toMatchObject({ status: 'OPEN', reason: 'ბმული გატეხილია (404)' });
    expect((await row('imported.md')).status).toBe('PUBLISHED');
  });

  it('a link an admin replaced while the run was checking the old one is neither stamped nor trashed', async () => {
    await seed({ name: 'edited.md', url: 'https://nextjs.org/docs/app/old' });
    await run({ validateLink: async () => check({ status: 404 }) }); // broken once, lastCheckStatus 404
    const r = await run({
      validateLink: async () => {
        await prisma.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: `${PREFIX}edited.md` }, data: { sourceUrl: 'https://nextjs.org/docs/app/new', canonicalKey: 'url:https://nextjs.org/docs/app/new' } });
        return check({ status: 404 });
      },
    });
    expect(r.trashed).toEqual([]);
    expect((await row('edited.md')).status).toBe('PUBLISHED');
    expect(await issue('edited.md', 'BROKEN_LINK')).toMatchObject({ occurrences: 1 }); // the check of the replaced link is not counted
  });

  it('a new address starts a new count: the old address\'s 404 plus one 404 of the new one is not "twice"', async () => {
    await seed({ name: 'relinked.md', createdBy: 'ADMIN', url: 'https://nextjs.org/docs/app/old-address' });
    await run({ validateLink: async () => check({ status: 404 }) });
    expect((await row('relinked.md')).lastCheckStatus).toBe(404);
    await updateDocument(`${PREFIX}relinked.md`, { sourceUrl: 'https://nextjs.org/docs/app/new-address' }, { validateLink: async (url: string) => check({ ok: true, status: 200, reason: null, finalUrl: url }) });
    expect((await row('relinked.md')).lastCheckStatus).toBeNull();
    await run({ validateLink: async () => check({ status: 404 }) });
    expect((await row('relinked.md')).status).toBe('PUBLISHED');
  });

  it('404, then fine, then 404 again is not "twice in a row"', async () => {
    await seed({ name: 'flapping.md', createdBy: 'ADMIN', url: 'https://nextjs.org/docs/app/flapping' });
    await run({ validateLink: async () => check({ status: 404 }) });
    await run({ validateLink: async (url: string) => check({ ok: true, status: 200, reason: null, finalUrl: url }) });
    await run({ validateLink: async () => check({ status: 404 }) });
    expect((await row('flapping.md')).status).toBe('PUBLISHED');
  });

  it('a source that goes back to an older text is followed: a superseded version does not block the new one', async () => {
    const URL = 'https://nextjs.org/docs/llms.txt';
    await seed({ name: 'back.md', url: URL, originHash: contentHashOf(['H2']) });
    await prisma.cdcKnowledgeDocument.create({
      data: { sourceFilename: `${PREFIX}back.md~v0`, chunkIndex: 0, totalChunks: 1, content: 'Old note', folderId, status: 'ARCHIVED', createdBy: 'CURATOR_AGENT', sourceUrl: URL, canonicalKey: `url:${URL}`, version: 0, originContentHash: contentHashOf(['H1']), trashedReason: TRASH_REASON.SUPERSEDED },
    });
    const redistill = jest.fn(async () => ({ title: 'რუკა', content: 'ძველ ტექსტზე დაბრუნებული ჩანაწერი.' }));
    const r = await run({ fetchText: async (url: string) => okPage(url, 'H1'), redistill });
    expect(redistill).toHaveBeenCalledTimes(1);
    expect(r.updated).toHaveLength(1);
  });

  it('an oversized text source is judged by a plain link check, not marked broken', async () => {
    await seed({ name: 'big.md', url: 'https://nextjs.org/docs/llms.txt', originHash: contentHashOf(['x']) });
    const validateLink = jest.fn(async (url: string) => check({ ok: true, status: 200, reason: null, finalUrl: url }));
    const r = await run({ validateLink, fetchText: async () => { throw new CuratorFetchError('TOO_LARGE', 'too large'); } });
    expect(validateLink).toHaveBeenCalledWith('https://nextjs.org/docs/llms.txt');
    expect(r.broken).toEqual([]);
    expect(r.ok).toBe(1);
  });

  it('a second source change before review still writes the newest version under the stable name; a rejected version is not redone', async () => {
    const URL = 'https://nextjs.org/docs/llms.txt';
    await seed({ name: 'n.md', url: URL, originHash: contentHashOf(['H1']) });
    let source = 'H2';
    const fetchText = async (url: string) => okPage(url, source);
    const redistill = jest.fn(async () => ({ title: 'Next.js-ის რუკა', content: `# Next.js-ის რუკა\n\nვერსია ${source}.` }));
    await run({ fetchText, redistill });
    source = 'H3';
    await run({ fetchText, redistill });
    const versions = await prisma.cdcKnowledgeDocument.findMany({ where: { canonicalKey: `url:${URL}` }, orderBy: { version: 'asc' } });
    expect(versions.map((v) => [v.version, v.status])).toEqual([[1, 'PUBLISHED'], [2, 'ARCHIVED'], [3, 'DRAFT']]);
    expect(versions[2].sourceFilename).toBe(`${PREFIX}n.md`); // the newest version holds the stable name

    // the admin rejects v3: the same source text is not distilled again on the next runs
    await prisma.cdcKnowledgeDocument.updateMany({ where: { id: versions[2].id }, data: { status: 'ARCHIVED' } });
    redistill.mockClear();
    await run({ fetchText, redistill });
    expect(redistill).not.toHaveBeenCalled();
  });
});

describe('changed text sources', () => {
  const URL_MD = 'https://nextjs.org/docs/llms.txt';

  it('a first check only records the fingerprint of the source', async () => {
    await seed({ name: 'baseline.md', url: URL_MD });
    const redistill = jest.fn();
    await run({ fetchText: async (url) => okPage(url, 'Next.js docs index v1'), redistill });
    expect(redistill).not.toHaveBeenCalled();
    expect((await row('baseline.md')).originContentHash).toBe(contentHashOf(['Next.js docs index v1']));
  });

  it('a changed source becomes ONE new PENDING version; the verified one keeps serving; a re-run does not distill again', async () => {
    await seed({ name: 'llms.md', url: URL_MD, originHash: contentHashOf(['old index']) });
    const redistill = jest.fn(async () => ({ title: 'Next.js-ის დოკუმენტაცია', content: '# Next.js-ის დოკუმენტაცია\n\nახალი ვერსია.' }));
    const fetchText = jest.fn(async (url: string) => okPage(url, 'new index with the app router'));
    const r = await run({ fetchText, redistill });
    expect(redistill).toHaveBeenCalledTimes(1);
    expect(r.updated).toEqual([{ sourceFilename: `${PREFIX}llms.md`, version: 2, stage: 'PENDING' }]);

    const versions = await prisma.cdcKnowledgeDocument.findMany({ where: { canonicalKey: `url:${URL_MD}` }, orderBy: { version: 'asc' } });
    expect(versions.map((v) => [v.sourceFilename, v.version, v.status])).toEqual([[`${PREFIX}llms.md~v1`, 1, 'PUBLISHED'], [`${PREFIX}llms.md`, 2, 'DRAFT']]);
    expect(versions[1]).toMatchObject({ createdBy: 'CURATOR_AGENT', sourceUrl: URL_MD, originContentHash: contentHashOf(['new index with the app router']) });

    await run({ fetchText, redistill });
    expect(redistill).toHaveBeenCalledTimes(1);
    expect(await prisma.cdcKnowledgeDocument.count({ where: { canonicalKey: `url:${URL_MD}` } })).toBe(2);
  });

  it('without a model the change is reported and nothing is written', async () => {
    await seed({ name: 'nomodel.md', url: URL_MD, originHash: contentHashOf(['old']) });
    const r = await run({ fetchText: async (url) => okPage(url, 'changed') });
    expect(r.changedNotUpdated).toEqual([`${PREFIX}nomodel.md`]);
    expect(await prisma.cdcKnowledgeDocument.count({ where: { canonicalKey: `url:${URL_MD}` } })).toBe(1);
  });
});

describe('outdated material: queued, never trashed', () => {
  it('a folder\'s staleness period queues material not confirmed for that long; nothing goes to the trash', async () => {
    await prisma.knowledgeFolder.update({ where: { id: folderId }, data: { stalenessDays: 30 } });
    await seed({ name: 'old.md', url: null, createdBy: 'ADMIN', reviewedAt: longAgo(40) });
    await seed({ name: 'recent.md', url: null, createdBy: 'ADMIN', reviewedAt: longAgo(5) });
    await seed({ name: 'never-reviewed.md', url: null, createdBy: 'ADMIN', reviewedAt: null, createdAt: longAgo(45) });
    const r = await run({});
    expect(r.trashed).toEqual([]);
    expect(await issue('old.md', 'OUTDATED')).toMatchObject({ status: 'OPEN', reason: '40 დღეა არ განახლებულა (ზღვარი 30 დღე)' });
    expect(await issue('never-reviewed.md', 'OUTDATED')).toMatchObject({ status: 'OPEN' });
    expect(await issue('recent.md', 'OUTDATED')).toBeNull();
    expect((await row('old.md')).status).toBe('PUBLISHED');
  });

  it('a folder without a period uses 180 days', async () => {
    await seed({ name: 'ancient.md', url: null, createdBy: 'ADMIN', reviewedAt: longAgo(4000) });
    await seed({ name: 'half-year.md', url: null, createdBy: 'ADMIN', reviewedAt: longAgo(170) });
    expect((await run({})).trashed).toEqual([]);
    expect(await issue('ancient.md', 'OUTDATED')).toMatchObject({ status: 'OPEN', reason: '4000 დღეა არ განახლებულა (ზღვარი 180 დღე)' });
    expect(await issue('half-year.md', 'OUTDATED')).toBeNull();
  });
});

it('one run at a time: a second call while one runs gets BUSY', async () => {
  await seed({ name: 'slow.md', url: 'https://nextjs.org/docs/app/slow' });
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const first = run({ validateLink: async () => { await gate; return check({ ok: true, status: 200, reason: null, finalUrl: 'https://nextjs.org/docs/app/slow' }); } });
  await expect(run({ validateLink: async () => check({}) })).rejects.toMatchObject({ code: 'BUSY', status: 409 });
  release();
  expect((await first).ok).toBe(1);
});
