/**
 * Writes the lesson catalog the backend needs (id, app, title, summary, keywords — no steps) to
 * Backend/src/config/officeTutorLessons.json, so the help chat can point to a lesson and the admin
 * page can list them. Run after changing lessons: `pnpm sync-lessons`. tests/lessonCatalogSync.test.ts
 * fails when the two drift apart.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, '..', 'src', 'lessons', 'data');
const out = join(here, '..', '..', 'Backend', 'src', 'config', 'officeTutorLessons.json');

export function buildCatalog() {
  return readdirSync(dataDir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dataDir, f), 'utf8')))
    .map((l) => ({ id: l.id, app: l.app, level: l.level, order: l.order, title: l.title, summary: l.summary, keywords: l.keywords ?? [], steps: l.steps.length }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(out, JSON.stringify(buildCatalog(), null, 2) + '\n');
  console.log('wrote', out);
}
