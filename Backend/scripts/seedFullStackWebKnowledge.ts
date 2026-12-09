/**
 * Idempotent ingestion of the "Full-Stack Web Development" knowledge (services/knowledgeBase/fullStackWebSeed.ts) into the library.
 *
 *   npx ts-node --transpile-only scripts/seedFullStackWebKnowledge.ts           # dry run: prints the plan, writes nothing
 *   npx ts-node --transpile-only scripts/seedFullStackWebKnowledge.ts --apply   # writes the missing documents
 *
 * What --apply does: creates the folder fullstack-web under programming-web when missing; for every document whose file name is not in
 * the library yet it checks the official source link for real (https, official host, answers 2xx), writes the document as VERIFIED
 * (= PUBLISHED, PUBLIC, written by the CDC team), chunks it and fills in the embeddings when the embedding service is configured.
 * Safe to re-run: an existing document (also one an admin edited or moved to the trash) is NEVER overwritten or revived; student data is
 * never touched. A source link that fails its check does not stop the run: the document is written without a verification time, so the
 * library shows its link as "unverified" until the next freshness check. Run it against production only after the owner's approval.
 */
import { prisma } from '../src/lib/prisma';
import { FULL_STACK_DOCUMENTS, FULL_STACK_FOLDER, planFullStackSeed } from '../src/services/knowledgeBase/fullStackWebSeed';
import { EMBED_BATCH_LIMIT, createDocumentRows, embedPendingChunks, indexDocument } from '../src/services/knowledgeBase';
import { validateOfficialLink } from '../src/services/knowledgeCurator';

async function ensureFolder(): Promise<string> {
  const parent = await prisma.knowledgeFolder.findUnique({ where: { slug: FULL_STACK_FOLDER.parentSlug }, select: { id: true } });
  const folder = await prisma.knowledgeFolder.upsert({
    where: { slug: FULL_STACK_FOLDER.slug },
    update: {}, // an admin's rename or move is kept
    create: { slug: FULL_STACK_FOLDER.slug, nameKa: FULL_STACK_FOLDER.nameKa, nameEn: FULL_STACK_FOLDER.nameEn, description: FULL_STACK_FOLDER.description, sortOrder: FULL_STACK_FOLDER.sortOrder, parentId: parent?.id ?? null },
    select: { id: true },
  });
  return folder.id;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const existing = new Set((await prisma.cdcKnowledgeDocument.findMany({ where: { sourceFilename: { in: FULL_STACK_DOCUMENTS.map((doc) => doc.sourceFilename) } }, select: { sourceFilename: true }, distinct: ['sourceFilename'] })).map((row) => row.sourceFilename));
  const plan = planFullStackSeed(existing);
  console.log(`${apply ? 'APPLY' : 'DRY RUN'}: ${plan.create.length} to create, ${plan.skip.length} already there.`);
  for (const doc of plan.create) console.log(`  + ${doc.sourceFilename}  (${doc.content.length} chars)  ${doc.sourceUrl}`);
  for (const name of plan.skip) console.log(`  = ${name} (left alone)`);
  if (!apply) {
    console.log('Nothing was written. Add --apply to write.');
    return;
  }

  const folderId = await ensureFolder();
  let linkProblems = 0;
  for (const doc of plan.create) {
    const check = await validateOfficialLink(doc.sourceUrl);
    if (!check.ok) {
      linkProblems++;
      console.warn(`  ! link not verified for ${doc.sourceFilename}: ${check.reason}`);
    }
    await createDocumentRows({
      sourceFilename: doc.sourceFilename,
      chunks: [doc.content],
      folderId,
      status: 'PUBLISHED',
      visibility: 'PUBLIC',
      resourceType: 'TUTORIAL',
      createdBy: 'ADMIN',
      title: doc.title,
      sourceUrl: doc.sourceUrl,
      sourceDomain: doc.sourceDomain,
      verifiedAt: check.ok ? check.checkedAt : null,
      freshnessCheckedAt: check.ok ? check.checkedAt : null,
    });
    await indexDocument(doc.sourceFilename, { embed: false });
    console.log(`  written: ${doc.sourceFilename}`);
  }
  const embedded = await embedPendingChunks(EMBED_BATCH_LIMIT).catch(() => null);
  console.log(embedded && embedded.configured ? `Embeddings: ${embedded.remaining} chunk(s) still pending (run the admin "reindex" again if > 0).` : 'Embeddings: service not configured, keyword search works meanwhile.');
  if (linkProblems) console.log(`${linkProblems} source link(s) could not be verified: the documents are in, their links show as "unverified".`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
