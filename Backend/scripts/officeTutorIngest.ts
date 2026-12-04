/**
 * Office Tutor knowledge refresh from the command line (same job as the admin "Update now" button,
 * services/officeTutor/ingest.ts).
 *
 *   npx ts-node --transpile-only scripts/officeTutorIngest.ts            # dry run: lists the source pages, writes nothing
 *   npx ts-node --transpile-only scripts/officeTutorIngest.ts --apply    # fetch, chunk, store (and embed, if configured)
 *
 * Embedding is a paid Azure call and runs only when AZURE_OPENAI_EMBEDDING_DEPLOYMENT is set (~340 pages,
 * well under 1 GEL in total). Production: run only with the owner's go-ahead; it prints the target DB first.
 */
import { prisma } from '../src/lib/prisma';
import { defaultFetchText, listVbaExcelFunctions, runIngest, startIngestRun } from '../src/services/officeTutor/ingest';
import { isEmbeddingConfigured } from '../src/services/courseMentorAgent/embeddings';

function databaseLabel(): string {
  try {
    const u = new URL(process.env.DATABASE_URL ?? '');
    return `${u.hostname}${u.port ? `:${u.port}` : ''}${u.pathname}`;
  } catch {
    return '(unknown database)';
  }
}

async function main() {
  const apply = process.argv.includes('--apply');
  const paths = await listVbaExcelFunctions(defaultFetchText);
  console.log(`source pages: ${paths.length} (MicrosoftDocs/VBA-Docs, CC BY 4.0)`);
  console.log(`embeddings: ${isEmbeddingConfigured() ? 'ON (paid Azure calls)' : 'off — keyword search only'}`);
  if (!apply) {
    console.log('dry run — nothing written. First pages:', paths.slice(0, 5).join(', '));
    return;
  }
  console.log(`writing to ${databaseLabel()}`);
  const runId = await startIngestRun('cli');
  const summary = await runIngest(runId);
  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
