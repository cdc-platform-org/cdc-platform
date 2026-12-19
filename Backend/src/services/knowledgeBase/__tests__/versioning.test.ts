// Knowledge versions on the real database (embeddings mocked): the same text twice is one document (sha256 dedupe), a new text
// for the same identity is the next version and the old one goes to the trash with its reason and without its vectors (so
// retrieval never finds it), a VERIFIED version keeps serving until its PENDING successor is verified, and the SQL backfill of
// the migration fingerprints a document exactly like contentHashOf.
import { readFileSync } from 'fs';
import { join } from 'path';
import { prisma } from '../../../lib/prisma';
import { embedTexts, isEmbeddingConfigured } from '../../courseMentorAgent/embeddings';
import { TRASH_REASON, canonicalKeyFor, contentHashOf, normalizeForHash, topicSlug } from '../canonical';
import { updateDocument } from '../documents';
import { clearKnowledgeIndex, getKnowledgeIndex } from '../knowledgeIndex';
import { trashDocument } from '../lifecycle';
import { writeVersionedDocument } from '../versioning';

jest.mock('../../courseMentorAgent/embeddings', () => ({ isEmbeddingConfigured: jest.fn(() => true), embedTexts: jest.fn() }));
const embed = jest.mocked(embedTexts);

const PREFIX = 'versioning-test--';
const KEY = `file:${PREFIX}guide.md`;
const clean = () => prisma.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename: { startsWith: PREFIX } } });
beforeEach(async () => {
  await clean();
  clearKnowledgeIndex();
  jest.mocked(isEmbeddingConfigured).mockReturnValue(true);
  embed.mockReset();
  embed.mockImplementation(async (texts: string[]) => texts.map(() => [0.1, 0.2, 0.3]));
});
afterAll(async () => {
  await clean();
  await prisma.$disconnect();
});

const doc = (text: string, over: Partial<Parameters<typeof writeVersionedDocument>[0]> = {}) =>
  writeVersionedDocument({ sourceFilename: `${PREFIX}guide.md`, canonicalKey: KEY, chunks: [text], status: 'PUBLISHED', visibility: 'PUBLIC', resourceType: 'MANUAL_UPLOAD', createdBy: 'ADMIN', title: 'HTML guide', ...over });
const rows = () => prisma.cdcKnowledgeDocument.findMany({ where: { sourceFilename: { startsWith: PREFIX } }, orderBy: [{ version: 'asc' }, { chunkIndex: 'asc' }] });
const indexed = async () => (await getKnowledgeIndex()).entries.filter((e) => e.sourceFilename.startsWith(PREFIX)).map((e) => e.content);

describe('canonical helpers (pure)', () => {
  it('the fingerprint ignores whitespace differences, not content differences', () => {
    expect(contentHashOf(['HTML  is\n\nmarkup '])).toBe(contentHashOf(['HTML is markup']));
    expect(contentHashOf(['HTML is markup'])).not.toBe(contentHashOf(['HTML is Markup']));
    expect(contentHashOf(['a', 'b'])).toBe(contentHashOf(['a\n\nb']));
    expect(normalizeForHash('  a\t b \n')).toBe('a b');
  });

  it('identity: a page without tracking noise, a topic in a folder, or a file', () => {
    expect(canonicalKeyFor({ originUrl: 'https://NextJS.org/docs/app/?utm_source=x&fbclid=1#top' })).toBe('url:https://nextjs.org/docs/app');
    // every address form of one YouTube video is one identity (its id is case-sensitive and kept as is)
    for (const form of ['https://youtu.be/dQw4w9WgXcQ?si=xyz&t=30', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&feature=share', 'https://m.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ']) {
      expect(canonicalKeyFor({ originUrl: form })).toBe('url:https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    }
    expect(canonicalKeyFor({ originUrl: 'https://www.youtube.com/@channel' })).toBe('url:https://www.youtube.com/@channel');
    expect(canonicalKeyFor({ folderSlug: 'design-graphics', topic: 'Figma-ს ფენები!' })).toBe('topic:design-graphics/figma-ს-ფენები');
    expect(canonicalKeyFor({ sourceFilename: 'a.md' })).toBe('file:a.md');
    expect(topicSlug('!!!')).toBe('note');
  });
});

describe('writeVersionedDocument', () => {
  it('the same text twice is one document: DUPLICATE, no second rows, no second set of vectors', async () => {
    const first = await doc('HTML describes the structure of a web page.');
    expect(first).toMatchObject({ outcome: 'CREATED', version: 1, sourceFilename: `${PREFIX}guide.md` });
    const embedsAfterFirst = embed.mock.calls.length;
    const again = await doc('HTML  describes the structure of a web page.\n'); // whitespace only
    expect(again).toMatchObject({ outcome: 'DUPLICATE', sourceFilename: `${PREFIX}guide.md`, version: 1, indexing: null });
    expect(await rows()).toHaveLength(1);
    expect(embed.mock.calls.length).toBe(embedsAfterFirst);
    // identical text under ANOTHER identity is still a duplicate (the library holds one copy of a text)
    expect((await doc('HTML describes the structure of a web page.', { sourceFilename: `${PREFIX}other.md`, canonicalKey: 'file:other' })).outcome).toBe('DUPLICATE');
  });

  it('a new text is the next version; the old one is in the trash with its reason, successor and no vectors, and retrieval never finds it', async () => {
    await doc('Old HTML text about tables.');
    expect(await indexed()).toEqual(['Old HTML text about tables.']);
    const next = await doc('New HTML text about semantic elements.');
    expect(next).toMatchObject({ outcome: 'NEW_VERSION', version: 2, sourceFilename: `${PREFIX}guide.md`, trashed: [`${PREFIX}guide.md~v1`], waiting: [] });

    const [old, current] = await rows();
    expect(current).toMatchObject({ sourceFilename: `${PREFIX}guide.md`, version: 2, status: 'PUBLISHED', canonicalKey: KEY, contentHash: contentHashOf(['New HTML text about semantic elements.']) });
    expect(old).toMatchObject({ sourceFilename: `${PREFIX}guide.md~v1`, version: 1, status: 'ARCHIVED', trashedReason: TRASH_REASON.SUPERSEDED, supersededById: current.id });
    expect(old.trashedAt).toBeInstanceOf(Date);
    expect(await prisma.cdcKnowledgeChunk.count({ where: { documentId: old.id } })).toBe(0);
    expect(await prisma.cdcKnowledgeChunk.count({ where: { documentId: current.id } })).toBeGreaterThan(0);
    expect(await indexed()).toEqual(['New HTML text about semantic elements.']);

    // the trashed text written again is a new version (not a "duplicate" of something in the trash)
    expect((await doc('Old HTML text about tables.')).outcome).toBe('NEW_VERSION');
  });

  it('a VERIFIED version keeps serving while its successor is PENDING, and goes to the trash when the successor is verified', async () => {
    await doc('Verified CSS text about the box model.');
    const pending = await doc('Updated CSS text about flexbox.', { status: 'DRAFT' });
    expect(pending).toMatchObject({ outcome: 'NEW_VERSION', version: 2, trashed: [], waiting: [`${PREFIX}guide.md~v1`] });
    expect(await indexed()).toEqual(['Verified CSS text about the box model.']); // Aia never loses the answer to a draft

    await updateDocument(`${PREFIX}guide.md`, { status: 'PUBLISHED' });
    const old = await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: `${PREFIX}guide.md~v1` } });
    const current = await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: `${PREFIX}guide.md` } });
    expect(old).toMatchObject({ status: 'ARCHIVED', trashedReason: TRASH_REASON.SUPERSEDED, supersededById: current.id });
    expect(current.reviewedAt).toBeInstanceOf(Date);
    expect(await indexed()).toEqual(['Updated CSS text about flexbox.']);
  });

  it('a PENDING version is replaced at once by a newer one', async () => {
    await doc('Draft one about JavaScript loops.', { status: 'DRAFT' });
    const next = await doc('Draft two about JavaScript functions.', { status: 'DRAFT' });
    expect(next.trashed).toEqual([`${PREFIX}guide.md~v1`]);
    expect((await rows()).map((r) => [r.version, r.status])).toEqual([[1, 'ARCHIVED'], [2, 'DRAFT']]);
  });

  it('restoring from the trash clears the trash fields and re-creates the vectors', async () => {
    await doc('Restorable text about forms.');
    await trashDocument(`${PREFIX}guide.md`, TRASH_REASON.ADMIN);
    expect(await indexed()).toEqual([]);
    await updateDocument(`${PREFIX}guide.md`, { status: 'PUBLISHED' });
    const row = await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: `${PREFIX}guide.md` } });
    expect(row).toMatchObject({ status: 'PUBLISHED', trashedReason: null, trashedAt: null, supersededById: null });
    expect(await prisma.cdcKnowledgeChunk.count({ where: { documentId: row.id } })).toBeGreaterThan(0);
    expect(await indexed()).toEqual(['Restorable text about forms.']);
  });

  it('restoring an older version while a newer one is verified leaves ONE verified version (the newer one goes to the trash)', async () => {
    await doc('Version one about grids.');
    await doc('Version two about subgrid.');
    await updateDocument(`${PREFIX}guide.md~v1`, { status: 'PUBLISHED' });
    const byVersion = await rows();
    expect(byVersion.map((r) => [r.version, r.status])).toEqual([[1, 'PUBLISHED'], [2, 'ARCHIVED']]);
    expect(byVersion[1]).toMatchObject({ trashedReason: TRASH_REASON.RESTORED_OLDER, supersededById: byVersion[0].id });
    expect(await indexed()).toEqual(['Version one about grids.']);
  });

  it('a DUPLICATE reports the existing document\'s real status and visibility', async () => {
    await doc('Internal planning text.', { visibility: 'INTERNAL', status: 'DRAFT' });
    expect(await doc('Internal planning text.', { visibility: 'PUBLIC', status: 'PUBLISHED' })).toMatchObject({ outcome: 'DUPLICATE', status: 'DRAFT', visibility: 'INTERNAL' });
  });

  it('a refresh that lands while the admin verifies a version: what the admin read is verified, the new draft is not', async () => {
    await doc('Version one about grids.');
    await doc('Version two about subgrid.', { status: 'DRAFT' }); // waits for the admin; version one keeps serving
    await updateDocument(
      `${PREFIX}guide.md`,
      { status: 'PUBLISHED', sourceUrl: 'https://nextjs.org/docs/app' },
      {
        validateLink: async (url: string) => {
          // the daily refresh writes version three under the same name between the admin's read and the save
          await doc('Version three nobody has read.', { status: 'DRAFT' });
          return { ok: true, finalUrl: url, status: 200, reason: null, checkedAt: new Date() };
        },
      }
    );
    const state = (await rows()).map((r) => [r.version, r.status]);
    expect(state.filter(([, status]) => status === 'PUBLISHED')).toHaveLength(1);
    expect((await rows()).find((r) => r.version === 3)?.status).not.toBe('PUBLISHED');
    expect((await rows()).find((r) => r.version === 2)).toMatchObject({ status: 'PUBLISHED', trashedReason: null, supersededById: null });
    expect(await indexed()).toEqual(['Version two about subgrid.']);
  });

  it('two parallel writes of one identity never both become version 2 (advisory lock)', async () => {
    await doc('Base text about images.');
    const results = await Promise.all([doc('Parallel A about alt text.'), doc('Parallel B about srcset.')]);
    expect(results.map((r) => r.version).sort()).toEqual([2, 3]);
    expect((await rows()).filter((r) => r.status !== 'ARCHIVED')).toHaveLength(1);
  });
});

describe('the migration backfill', () => {
  it('fingerprints a stored multi-part document exactly like contentHashOf', async () => {
    const parts = ['First  part\twith  spaces', 'Second part\n\nwith lines ', 'ქართული ტექსტი'];
    await prisma.cdcKnowledgeDocument.createMany({ data: parts.map((content, chunkIndex) => ({ sourceFilename: `${PREFIX}legacy.md`, chunkIndex, totalChunks: parts.length, content })) });
    // The hash expression is read from the migration file itself, so this test fails if the two ever drift apart.
    const sql = readFileSync(join(__dirname, '../../../../prisma/migrations/20261218170000_knowledge_lifecycle_versions/migration.sql'), 'utf8');
    const expression = /(encode\(sha256\(.*?\), 'hex'\)) AS hash/.exec(sql)?.[1];
    expect(expression).toBeDefined();
    const [{ hash }] = await prisma.$queryRawUnsafe<Array<{ hash: string }>>(`SELECT ${expression} AS hash FROM "cdc_knowledge_documents" WHERE "sourceFilename" = $1`, `${PREFIX}legacy.md`);
    expect(hash).toBe(contentHashOf(parts));
  });
});
