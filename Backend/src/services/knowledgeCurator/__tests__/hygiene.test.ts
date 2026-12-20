// The RAG hygiene queue on the real database (the link checker injected, one test folder + one name prefix so the shared test DB
// cannot interfere): non-official links are status-checked and queued (never trashed), "alive but blocks robots" is not broken,
// an old newest year and duplicates are queued, an ignored problem stays quiet until it changes, and the admin's "move to trash"
// drops the document's vectors and resolves its problems. Rules alone: hygieneRules.test.ts.
import { prisma } from '../../../lib/prisma';
import { contentHashOf } from '../../knowledgeBase/canonical';
import { ignoreIssue, listIssues, trashIssues } from '../../knowledgeBase/issues';
import { runHygiene } from '../hygiene';
import { LinkCheck } from '../linkValidator';

const PREFIX = 'hyg-test--';
const DAY = 24 * 60 * 60 * 1000;
const longAgo = (days: number) => new Date(Date.now() - days * DAY);
let folderId: string;

beforeAll(async () => {
  await prisma.knowledgeFolder.deleteMany({ where: { slug: 'hygiene-test-folder' } });
  folderId = (await prisma.knowledgeFolder.create({ data: { slug: 'hygiene-test-folder', nameKa: 'ჰიგიენის ტესტი', nameEn: 'Hygiene test', sortOrder: 991 } })).id;
});
const clean = async () => {
  await prisma.cdcKnowledgeDocument.deleteMany({ where: { OR: [{ sourceFilename: { startsWith: PREFIX } }, { folderId }] } });
  await prisma.knowledgeIssue.deleteMany({ where: { sourceFilename: { startsWith: PREFIX } } });
};
beforeEach(clean);
afterAll(async () => {
  await clean();
  await prisma.knowledgeFolder.deleteMany({ where: { id: folderId } });
  await prisma.$disconnect();
});

type Seed = { name: string; url?: string | null; title?: string | null; text?: string; status?: 'PUBLISHED' | 'DRAFT'; key?: string | null; reviewedAt?: Date | null; createdAt?: Date };
async function seed(s: Seed) {
  const text = s.text ?? `Note ${s.name}`;
  const doc = await prisma.cdcKnowledgeDocument.create({
    data: {
      sourceFilename: `${PREFIX}${s.name}`, chunkIndex: 0, totalChunks: 1, content: text, folderId, status: s.status ?? 'PUBLISHED', visibility: 'PUBLIC', createdBy: 'ADMIN',
      title: s.title ?? null, sourceUrl: s.url ?? null, canonicalKey: s.key === undefined ? `file:${PREFIX}${s.name}` : s.key, contentHash: contentHashOf([text]),
      reviewedAt: s.reviewedAt === undefined ? longAgo(1) : s.reviewedAt, ...(s.createdAt ? { createdAt: s.createdAt } : {}),
    },
  });
  await prisma.cdcKnowledgeChunk.create({ data: { documentId: doc.id, chunkIndex: 0, content: text, embedding: [0.1, 0.2], tokenCount: 3 } });
  return doc;
}
const issue = (name: string, issueType: 'BROKEN_LINK' | 'OUTDATED' | 'DUPLICATE') => prisma.knowledgeIssue.findUnique({ where: { sourceFilename_issueType: { sourceFilename: `${PREFIX}${name}`, issueType } } });
const answer = (over: Partial<LinkCheck>): LinkCheck => ({ ok: false, finalUrl: null, status: 404, reason: 'HTTP_ERROR: HTTP 404', checkedAt: new Date(), ...over });
const alive = (url: string) => answer({ ok: true, finalUrl: url, status: 200, reason: null });
const run = (checkLink: (url: string) => Promise<LinkCheck> = async (url) => alive(url), force = true) => runHygiene({ folderId, force }, { checkLink });

describe('links outside the official allow-list', () => {
  it('a 404 is queued with its reason and the check is stamped; a non-forced run waits for the cycle', async () => {
    await seed({ name: 'link.md', url: 'https://example.org/old-tutorial' });
    const checkLink = jest.fn(async () => answer({ status: 404 }));
    const summary = await run(checkLink);
    expect(checkLink).toHaveBeenCalledWith('https://example.org/old-tutorial');
    expect(summary.externalChecked).toBe(1);
    expect(await issue('link.md', 'BROKEN_LINK')).toMatchObject({ status: 'OPEN', reason: 'ბმული გატეხილია (404)', title: null, folderId });
    expect((await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: `${PREFIX}link.md` } })).linkHealthCheckedAt).not.toBeNull();

    checkLink.mockClear();
    await run(checkLink, false);
    expect(checkLink).not.toHaveBeenCalled(); // checked minutes ago: not due
  });

  it('a page that only blocks robots (403) is alive; site paths and official links are not checked here', async () => {
    await seed({ name: 'wall.md', url: 'https://example.org/members' });
    await seed({ name: 'path.md', url: '/dashboard/design-studio' });
    await seed({ name: 'official.md', url: 'https://nextjs.org/docs' });
    const checkLink = jest.fn(async () => answer({ status: 403, reason: 'LOGIN_WALL: HTTP 403' }));
    await run(checkLink);
    expect(checkLink).toHaveBeenCalledTimes(1);
    expect(await issue('wall.md', 'BROKEN_LINK')).toBeNull();
  });

  it('a redirect dead end is queued at once; a timeout only at the second time in a row; a pass resolves it', async () => {
    await seed({ name: 'loop.md', url: 'https://example.org/loop' });
    await seed({ name: 'slow.md', url: 'https://example.com/slow' });
    const checkLink = async (url: string) => (url.includes('loop') ? answer({ status: null, reason: 'TOO_MANY_REDIRECTS: Too many redirects.' }) : answer({ status: null, reason: 'TIMEOUT: slow' }));
    await run(checkLink);
    expect(await issue('loop.md', 'BROKEN_LINK')).toMatchObject({ status: 'OPEN' });
    expect(await issue('slow.md', 'BROKEN_LINK')).toMatchObject({ status: 'WATCH' });
    expect((await listIssues()).items.map((i) => i.sourceFilename)).not.toContain(`${PREFIX}slow.md`);
    await run(checkLink);
    expect(await issue('slow.md', 'BROKEN_LINK')).toMatchObject({ status: 'OPEN', reason: 'საიტი დროულად არ პასუხობს (timeout)' });
    await run();
    expect(await issue('slow.md', 'BROKEN_LINK')).toMatchObject({ status: 'RESOLVED' });
  });
});

describe('outdated and duplicate material', () => {
  it('an old newest year in the text is queued; a text an admin confirmed recently is not second-guessed', async () => {
    const text = 'ფასები 2019 წლის მონაცემებით, ვერსია 2018 წლიდან.';
    await seed({ name: 'year.md', text, reviewedAt: null });
    await seed({ name: 'year-confirmed.md', text: `${text} დადასტურებულია.`, reviewedAt: longAgo(3) });
    await run();
    expect(await issue('year.md', 'OUTDATED')).toMatchObject({ status: 'OPEN', reason: 'ტექსტში უახლესი ნახსენები წელია 2019' });
    expect(await issue('year-confirmed.md', 'OUTDATED')).toBeNull();
  });

  it('the same source URL: the PENDING copy is queued against the VERIFIED one; versions of one document are not duplicates', async () => {
    await seed({ name: 'keeper.md', title: 'Figma-ს ინსტალაცია', url: 'https://example.org/figma?utm_source=x', createdAt: longAgo(5) });
    await seed({ name: 'copy.md', title: 'სხვა სათაური', url: 'https://example.org/figma/', status: 'DRAFT' });
    await seed({ name: 'v1.md', url: 'https://example.org/v', key: 'url:https://example.org/v' });
    await seed({ name: 'v2.md', url: 'https://example.org/v', key: 'url:https://example.org/v', status: 'DRAFT' });
    await run();
    expect(await issue('copy.md', 'DUPLICATE')).toMatchObject({ status: 'OPEN', reason: 'დუბლიკატი: „Figma-ს ინსტალაცია“ - იგივე ბმული', detail: expect.objectContaining({ duplicateOf: `${PREFIX}keeper.md`, match: 'url' }) });
    expect(await issue('keeper.md', 'DUPLICATE')).toBeNull();
    expect(await issue('v2.md', 'DUPLICATE')).toBeNull();
  });

  it('a near-identical title is a duplicate (the newer one); unrelated titles are not', async () => {
    await seed({ name: 'a.md', title: 'Photoshop-ის საფუძვლები დამწყებთათვის', createdAt: longAgo(10) });
    await seed({ name: 'b.md', title: 'Photoshop-ის საფუძვლები — დამწყებთათვის!' });
    await seed({ name: 'c.md', title: 'Python-ის საფუძვლები' });
    await run();
    expect(await issue('b.md', 'DUPLICATE')).toMatchObject({ status: 'OPEN', reason: expect.stringContaining('მსგავსი სათაური') });
    expect(await issue('a.md', 'DUPLICATE')).toBeNull();
    expect(await issue('c.md', 'DUPLICATE')).toBeNull();
  });
});

describe('the admin\'s decisions', () => {
  it('an ignored problem stays ignored at the next run and comes back when it changes', async () => {
    await seed({ name: 'old.md', reviewedAt: longAgo(400) });
    await run();
    const found = (await issue('old.md', 'OUTDATED'))!;
    await ignoreIssue(found.id, 'admin-id');
    await run();
    expect(await issue('old.md', 'OUTDATED')).toMatchObject({ status: 'IGNORED' });
    await prisma.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: `${PREFIX}old.md` }, data: { reviewedAt: longAgo(300) } }); // another state
    await run();
    expect(await issue('old.md', 'OUTDATED')).toMatchObject({ status: 'OPEN' });
    await expect(ignoreIssue('00000000-0000-4000-8000-000000000000', 'admin-id')).rejects.toMatchObject({ status: 404 });
  });

  it('moving chosen problems to the trash: reason, no vectors left, problems resolved; an unknown id is skipped', async () => {
    const doc = await seed({ name: 'dead.md', url: 'https://example.org/gone', reviewedAt: longAgo(400) });
    await run(async () => answer({ status: 410 }));
    const ids = (await prisma.knowledgeIssue.findMany({ where: { sourceFilename: `${PREFIX}dead.md` } })).map((i) => i.id);
    expect(ids).toHaveLength(2); // broken link + outdated: one move
    const result = await trashIssues([...ids, '00000000-0000-4000-8000-000000000000'], 'admin-id');
    expect(result.trashed.map((t) => t.sourceFilename)).toEqual([`${PREFIX}dead.md`]);
    expect(result.skipped).toEqual(['00000000-0000-4000-8000-000000000000']);
    const row = await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { id: doc.id } });
    expect(row.status).toBe('ARCHIVED');
    expect(row.trashedReason).toMatch(/^პრობლემური მასალა \(/);
    expect(await prisma.cdcKnowledgeChunk.count({ where: { documentId: doc.id } })).toBe(0);
    expect(await prisma.knowledgeIssue.count({ where: { sourceFilename: `${PREFIX}dead.md`, status: { not: 'RESOLVED' } } })).toBe(0);
  });
});
