/**
 * Idempotent setup of the flagship AI course "Business English for Startups: Pitching & Investor Q&A":
 * verified sources (RAG), 7 modules with lessons, quizzes and media links, 9-language metadata and the AI teacher.
 * The rules live in src/services/startupEnglish/; this file only reads the command line.
 *
 *   npx ts-node --transpile-only scripts/seedStartupEnglishCourse.ts --dry-run                 # default: checks links, changes nothing
 *   npx ts-node --transpile-only scripts/seedStartupEnglishCourse.ts --apply --teacher-email admin@example.com
 *
 * Options: --course-id <uuid>, --skip-broken, --allow-published, --overwrite-description.
 * Needs the migration 20261210100000_startup_course_context. The course keeps its status (DRAFT until an admin publishes).
 */
import { prisma } from '../src/lib/prisma';
import { seedStartupEnglish } from '../src/services/startupEnglish/seed';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

async function main() {
  const apply = flag('apply') && !flag('dry-run');
  const report = await seedStartupEnglish({
    apply,
    courseId: arg('course-id'),
    teacherEmail: arg('teacher-email'),
    skipBroken: flag('skip-broken'),
    allowPublished: flag('allow-published'),
    overwriteDescription: flag('overwrite-description'),
  });
  const mode = report.applied ? '[apply]' : '[dry-run]';
  console.log(`${mode} course: ${report.courseTitle} (${report.courseId})`);
  console.log(`${mode} ${report.modules} modules, ${report.lessons} lessons, ${report.sources.length} sources`);
  for (const s of report.sources) console.log(`${mode}   ${s.ok ? 'ok    ' : 'BROKEN'} ${s.sourceType.padEnd(9)} ${s.key}  ${s.url ?? '(internal)'}${s.reason ? `  - ${s.reason}` : ''}`);
  for (const w of report.warnings) console.log(`${mode} warning: ${w}`);
  console.log(`${mode} ${report.applied ? 'done' : 'nothing was changed (add --apply to write)'}`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
