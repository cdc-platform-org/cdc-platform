/**
 * Sets up the commercial course "AI Business English for Startups" (300 GEL, self-paced) and fills the knowledge library (RAG) for it.
 * Idempotent and safe to re-run; changes NOTHING without --apply (a dry run prints the plan).
 *
 *   npx ts-node --transpile-only scripts/seedAiBusinessEnglish.ts                                   # dry run of both parts
 *   npx ts-node --transpile-only scripts/seedAiBusinessEnglish.ts --knowledge --apply               # 15 study notes -> library (PUBLISHED + PUBLIC)
 *   npx ts-node --transpile-only scripts/seedAiBusinessEnglish.ts --course --apply --teacher-email admin@example.com
 *   ... --course --apply --publish                                                                  # also put the course on sale
 *
 * Options: --knowledge | --course (default: both), --apply, --publish (course only; refused while incomplete), --overwrite (knowledge: replace notes
 * that already exist), --teacher-email <admin email> (owner of the AI teacher structure; needed once), --no-verify (skip the network check of source links).
 * Production: run it only with the owner's explicit go-ahead; it prints the database it is about to write to before it writes.
 */
import { prisma } from '../src/lib/prisma';
import { importKnowledgeNotes } from '../src/services/aiBusinessEnglish/knowledgeImport';
import { setupCourse } from '../src/services/aiBusinessEnglish/courseSetup';

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const flag = (name: string) => process.argv.includes(`--${name}`);

function databaseLabel(): string {
  try {
    const u = new URL(process.env.DATABASE_URL ?? '');
    return `${u.hostname}${u.port ? `:${u.port}` : ''}${u.pathname}`;
  } catch {
    return '(unknown database)';
  }
}

async function main() {
  const apply = flag('apply');
  const both = !flag('knowledge') && !flag('course');
  const tag = apply ? '[apply]' : '[dry-run]';
  const log = (m: string) => console.log(`${tag} ${m}`);
  console.log(`${tag} database: ${databaseLabel()}`);

  if (both || flag('knowledge')) {
    const r = await importKnowledgeNotes({ apply, overwrite: flag('overwrite'), verifyLinks: !flag('no-verify'), log });
    console.log(`${tag} knowledge: ${r.created.length} new, ${r.replaced.length} replaced, ${r.skipped.length} left as they were, ${r.unverified.length} with an unverified source link`);
  }
  if (both || flag('course')) {
    const r = await setupCourse({ apply, publish: flag('publish'), teacherEmail: arg('teacher-email'), log });
    console.log(`${tag} course: ${r.courseId ?? '(not created yet)'} status ${r.status ?? '-'}; created ${r.created.length}, kept ${r.kept.length}`);
    for (const n of r.notes) console.log(`${tag} NOTE: ${n}`);
  }
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
