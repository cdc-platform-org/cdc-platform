// Knowledge lifecycle: the three admin stages map onto the existing statuses, only a document in the trash can be deleted
// for good, and the curator agent's code has no way to delete anything (it may add, verify, or trash - never remove).
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { prisma } from '../../../lib/prisma';
import { KnowledgeLibraryError } from '../errors';
import { createHubEntry, deleteHubEntry, listHubEntries, moveHubEntry, setHubEntryStage } from '../hubEntries';
import { updateDocument } from '../documents';
import { isAgentAutonomyOn, KNOWLEDGE_STAGE, purgeDocument, stageOf, statusOfStage } from '../lifecycle';

const FILE = 'lifecycle-test--doc.md';
const clean = () => prisma.cdcKnowledgeDocument.deleteMany({ where: { OR: [{ sourceFilename: { startsWith: 'lifecycle-test--' } }, { title: 'Lifecycle test entry' }] } });
beforeEach(clean);
afterAll(async () => {
  await clean();
  await prisma.$disconnect();
});

describe('stages', () => {
  it('VERIFIED / PENDING / TRASH are PUBLISHED / DRAFT / ARCHIVED, both ways', () => {
    expect(KNOWLEDGE_STAGE).toEqual(['VERIFIED', 'PENDING', 'TRASH']);
    expect(KNOWLEDGE_STAGE.map(statusOfStage)).toEqual(['PUBLISHED', 'DRAFT', 'ARCHIVED']);
    for (const stage of KNOWLEDGE_STAGE) expect(stageOf(statusOfStage(stage))).toBe(stage);
  });

  it('the agent autonomy switch is on unless set to "false"', () => {
    const before = process.env.KNOWLEDGE_AGENT_AUTONOMY;
    try {
      for (const value of [undefined, '', 'true', '1']) {
        if (value === undefined) delete process.env.KNOWLEDGE_AGENT_AUTONOMY;
        else process.env.KNOWLEDGE_AGENT_AUTONOMY = value;
        expect(isAgentAutonomyOn()).toBe(true);
      }
      for (const value of ['false', ' FALSE ']) {
        process.env.KNOWLEDGE_AGENT_AUTONOMY = value;
        expect(isAgentAutonomyOn()).toBe(false);
      }
    } finally {
      if (before === undefined) delete process.env.KNOWLEDGE_AGENT_AUTONOMY;
      else process.env.KNOWLEDGE_AGENT_AUTONOMY = before;
    }
  });
});

describe('hard delete: only from the trash', () => {
  const create = (status: 'PUBLISHED' | 'DRAFT' | 'ARCHIVED', chunkIndex = 0) =>
    prisma.cdcKnowledgeDocument.create({ data: { sourceFilename: FILE, chunkIndex, totalChunks: 2, content: 'HTML5 semantics.', status } });

  it('refuses a VERIFIED or PENDING document and keeps it', async () => {
    for (const status of ['PUBLISHED', 'DRAFT'] as const) {
      await clean();
      await create(status);
      await expect(purgeDocument(FILE)).rejects.toMatchObject({ code: 'NOT_IN_TRASH', status: 409 });
      expect(await prisma.cdcKnowledgeDocument.count({ where: { sourceFilename: FILE } })).toBe(1);
    }
  });

  it('refuses when only part of a document is in the trash', async () => {
    await create('ARCHIVED', 0);
    await create('PUBLISHED', 1);
    await expect(purgeDocument(FILE)).rejects.toBeInstanceOf(KnowledgeLibraryError);
    expect(await prisma.cdcKnowledgeDocument.count({ where: { sourceFilename: FILE } })).toBe(2);
  });

  it('deletes a document that is wholly in the trash, and 404s on an unknown one', async () => {
    await create('ARCHIVED', 0);
    await create('ARCHIVED', 1);
    expect(await purgeDocument(FILE)).toBe(2);
    expect(await prisma.cdcKnowledgeDocument.count({ where: { sourceFilename: FILE } })).toBe(0);
    await expect(purgeDocument(FILE)).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });
});

describe('hub entries (tools / links / media) follow the same rules', () => {
  const input = { title: 'Lifecycle test entry', url: 'https://developer.mozilla.org/en-US/docs/Web/HTML', description: 'HTML reference.', topics: 'html' };

  it('starts VERIFIED, cannot be deleted before the trash, moves category with its stage, and is deleted from the trash', async () => {
    const id = await createHubEntry('links', input);
    expect((await listHubEntries('links')).find((e) => e.id === id)?.stage).toBe('VERIFIED');
    await expect(deleteHubEntry(id)).rejects.toMatchObject({ code: 'NOT_IN_TRASH' });
    // a hub entry changes folder only by category, never through the library's folder select
    await expect(updateDocument(id, { folderId: '00000000-0000-4000-8000-000000000000' })).rejects.toMatchObject({ code: 'HUB_ENTRY' });

    await setHubEntryStage(id, 'PENDING');
    // An external page is never a media entry (CDC's own media only, mediaPolicy.ts) - it moves to tools instead.
    await expect(moveHubEntry(id, 'media')).rejects.toMatchObject({ code: 'THIRD_PARTY_MEDIA' });
    const moved = await moveHubEntry(id, 'tools');
    expect(moved).toMatch(/^aia-hub\/tools\//);
    expect(await prisma.cdcKnowledgeDocument.count({ where: { sourceFilename: id } })).toBe(0);
    const entry = (await listHubEntries('tools')).find((e) => e.id === moved);
    expect(entry).toMatchObject({ stage: 'PENDING', title: input.title, url: input.url });

    await setHubEntryStage(moved, 'TRASH');
    expect(await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: moved } })).toMatchObject({ status: 'ARCHIVED', trashedReason: 'ადმინისტრატორმა გადაიტანა ურნაში' });
    await deleteHubEntry(moved);
    expect(await prisma.cdcKnowledgeDocument.count({ where: { sourceFilename: moved } })).toBe(0);
  });
});

describe('the curator agent cannot delete', () => {
  it('no curator source file removes rows or calls a delete helper', () => {
    const dir = join(__dirname, '..', '..', 'knowledgeCurator');
    const files = readdirSync(dir).filter((name) => name.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(3);
    for (const name of files) {
      const source = readFileSync(join(dir, name), 'utf8');
      expect({ name, hits: source.match(/(?<!searchParams\.)\bdelete(Many|Document)?\s*\(|purgeDocument|deleteHubEntry|\$executeRaw|DELETE\s+FROM/gi) }).toEqual({ name, hits: null });
    }
  });
});
