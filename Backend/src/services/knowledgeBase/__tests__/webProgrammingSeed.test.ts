// The web-programming starter knowledge: the migration is exactly what the seed file renders, it only inserts data,
// once, as VERIFIED + PUBLIC in the programming-web folder, and every document covers its topic and points at the Code studio.
import { readFileSync } from 'fs';
import { join } from 'path';
import { prisma } from '../../../lib/prisma';
import { WEB_PROGRAMMING_DOCUMENTS, renderWebProgrammingMigration } from '../webProgrammingSeed';

const sql = readFileSync(join(__dirname, '../../../../prisma/migrations/20261208150000_web_programming_knowledge/migration.sql'), 'utf8')
  .replace(/\r\n/g, '\n'); // a Windows checkout (core.autocrlf) adds CR; the committed file is LF

describe('migration 20261208150000_web_programming_knowledge', () => {
  it('is exactly what renderWebProgrammingMigration renders (regenerate it after editing the seed)', () => {
    expect(sql).toBe(renderWebProgrammingMigration());
  });

  it('only inserts data, each document once, VERIFIED and PUBLIC', () => {
    const statements = sql.split('\n').filter((line) => !line.startsWith('--')).join('\n');
    expect(statements).not.toMatch(/^\s*(CREATE|ALTER|DROP|DELETE|UPDATE|TRUNCATE)\b/im);
    for (const doc of WEB_PROGRAMMING_DOCUMENTS) expect(sql).toContain(`WHERE NOT EXISTS (SELECT 1 FROM "cdc_knowledge_documents" WHERE "sourceFilename" = '${doc.sourceFilename}')`);
    expect(sql.match(/'PUBLISHED'::"KnowledgeDocStatus", 'PUBLIC'::"KnowledgeVisibility"/g)).toHaveLength(WEB_PROGRAMMING_DOCUMENTS.length);
  });
});

afterAll(() => prisma.$disconnect());

describe('the migration on a real database (inside a transaction that is rolled back)', () => {
  it('runs, puts every document in programming-web as PUBLISHED + PUBLIC, and a second run adds nothing', async () => {
    // one statement per INSERT (a line inside the content may itself end with ';')
    const statements = sql.split(/\n(?=INSERT INTO)/).map((part) => part.split('\n').filter((line) => !line.startsWith('--')).join('\n').trim()).filter(Boolean);
    const ROLLBACK = new Error('rollback');
    await expect(prisma.$transaction(async (tx) => {
      await tx.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename: { startsWith: 'web-programming/' } } });
      for (const statement of [...statements, ...statements]) await tx.$executeRawUnsafe(statement);
      const rows = await tx.cdcKnowledgeDocument.findMany({ where: { sourceFilename: { startsWith: 'web-programming/' } }, include: { folder: true } });
      expect(rows).toHaveLength(WEB_PROGRAMMING_DOCUMENTS.length);
      for (const row of rows) expect(row).toMatchObject({ status: 'PUBLISHED', visibility: 'PUBLIC', resourceType: 'TUTORIAL', createdBy: 'ADMIN', chunkIndex: 0, totalChunks: 1 });
      expect(rows.every((row) => row.folder?.slug === 'programming-web')).toBe(true);
      throw ROLLBACK;
    })).rejects.toBe(ROLLBACK);
  });
});

describe('the seed documents', () => {
  const all = WEB_PROGRAMMING_DOCUMENTS.map((d) => d.content).join('\n');

  it('cover HTML5 semantics, CSS Flexbox / Grid / responsive, ES6+ DOM / Fetch, Git and project structure, and the Code studio', () => {
    for (const term of ['<main>', '<article>', 'alt', 'display: flex', 'display: grid', '@media', 'async', 'fetch(', 'addEventListener', 'git commit', '.gitignore', 'README.md', '/dashboard/tools/code-studio']) expect(all).toContain(term);
  });

  it('have unique names, official https sources and no secrets or web tracking', () => {
    expect(new Set(WEB_PROGRAMMING_DOCUMENTS.map((d) => d.sourceFilename)).size).toBe(WEB_PROGRAMMING_DOCUMENTS.length);
    for (const doc of WEB_PROGRAMMING_DOCUMENTS) {
      expect(doc.sourceUrl).toMatch(/^https:\/\/(developer\.mozilla\.org|git-scm\.com)\//);
      expect(new URL(doc.sourceUrl).hostname).toBe(doc.sourceDomain);
      expect(doc.content.length).toBeLessThan(6000);
    }
    expect(all).not.toMatch(/utm_|api[_-]?key\s*=|password\s*=/i);
  });
});
