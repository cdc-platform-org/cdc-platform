// The Startup English starter knowledge: the migration is exactly what the seed file renders, it only inserts data, once - the folder
// under business-office and every document VERIFIED + PUBLIC in it - and the documents cover the agreed topics.
import { readFileSync } from 'fs';
import { join } from 'path';
import { prisma } from '../../../lib/prisma';
import { STARTUP_ENGLISH_DOCUMENTS, STARTUP_ENGLISH_FOLDER, renderStartupEnglishMigration } from '../startupEnglishSeed';
import { extractEnglishPhrases } from '../../englishVoice/scenario';

const sql = readFileSync(join(__dirname, '../../../../prisma/migrations/20261209150000_startup_english_knowledge/migration.sql'), 'utf8')
  .replace(/\r\n/g, '\n'); // a Windows checkout (core.autocrlf) adds CR; the committed file is LF

afterAll(() => prisma.$disconnect());

describe('migration 20261209150000_startup_english_knowledge', () => {
  it('is exactly what renderStartupEnglishMigration renders (regenerate it after editing the seed)', () => {
    expect(sql).toBe(renderStartupEnglishMigration());
  });

  it('only inserts data, the folder and each document once, VERIFIED and PUBLIC', () => {
    const statements = sql.split('\n').filter((line) => !line.startsWith('--')).join('\n');
    expect(statements).not.toMatch(/^\s*(CREATE|ALTER|DROP|DELETE|UPDATE|TRUNCATE)\b/im);
    expect(sql).toContain(`WHERE NOT EXISTS (SELECT 1 FROM "knowledge_folders" WHERE "slug" = 'startup-english')`);
    for (const doc of STARTUP_ENGLISH_DOCUMENTS) expect(sql).toContain(`WHERE NOT EXISTS (SELECT 1 FROM "cdc_knowledge_documents" WHERE "sourceFilename" = '${doc.sourceFilename}')`);
    expect(sql.match(/'PUBLISHED'::"KnowledgeDocStatus", 'PUBLIC'::"KnowledgeVisibility"/g)).toHaveLength(STARTUP_ENGLISH_DOCUMENTS.length);
  });

  it('runs on a real database (rolled back): the folder sits under business-office, every document is in it, a second run adds nothing', async () => {
    const statements = sql.split(/\n(?=INSERT INTO)/).map((part) => part.split('\n').filter((line) => !line.startsWith('--')).join('\n').trim()).filter(Boolean);
    const ROLLBACK = new Error('rollback');
    await expect(prisma.$transaction(async (tx) => {
      await tx.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename: { startsWith: 'startup-english/' } } });
      await tx.knowledgeFolder.deleteMany({ where: { slug: STARTUP_ENGLISH_FOLDER.slug } });
      for (const statement of [...statements, ...statements]) await tx.$executeRawUnsafe(statement);
      const folder = await tx.knowledgeFolder.findUniqueOrThrow({ where: { slug: STARTUP_ENGLISH_FOLDER.slug }, include: { parent: true } });
      expect(folder.parent?.slug).toBe('business-office');
      const rows = await tx.cdcKnowledgeDocument.findMany({ where: { sourceFilename: { startsWith: 'startup-english/' } } });
      expect(rows).toHaveLength(STARTUP_ENGLISH_DOCUMENTS.length);
      for (const row of rows) expect(row).toMatchObject({ folderId: folder.id, status: 'PUBLISHED', visibility: 'PUBLIC', resourceType: 'TUTORIAL', createdBy: 'ADMIN', chunkIndex: 0, totalChunks: 1 });
      throw ROLLBACK;
    })).rejects.toBe(ROLLBACK);
  });
});

describe('the seed documents', () => {
  const all = STARTUP_ENGLISH_DOCUMENTS.map((d) => d.content).join('\n');

  it('cover the pitch, investor Q&A with MRR / ARR / CAC / LTV / Equity / Runway, outreach and networking, demo and negotiation', () => {
    for (const term of ['Elevator pitch', 'Storytelling', 'MRR', 'ARR', 'CAC', 'LTV', 'Equity', 'Runway', 'Cold outreach', 'Networking', 'demo', 'BATNA', 'objection']) {
      expect(all.toLowerCase()).toContain(term.toLowerCase());
    }
  });

  it('give the voice drill at least 6 English key phrases per document, for free', () => {
    for (const doc of STARTUP_ENGLISH_DOCUMENTS) expect(extractEnglishPhrases(doc.content).length).toBeGreaterThanOrEqual(6);
  });

  it('have unique names, https sources that match their domain and no secrets or tracking', () => {
    expect(new Set(STARTUP_ENGLISH_DOCUMENTS.map((d) => d.sourceFilename)).size).toBe(STARTUP_ENGLISH_DOCUMENTS.length);
    for (const doc of STARTUP_ENGLISH_DOCUMENTS) {
      expect(doc.sourceUrl).toMatch(/^https:\/\//);
      expect(new URL(doc.sourceUrl).hostname).toBe(doc.sourceDomain);
      expect(doc.content.length).toBeLessThan(6000);
    }
    expect(all).not.toMatch(/utm_|api[_-]?key\s*=|password\s*=/i);
  });
});
