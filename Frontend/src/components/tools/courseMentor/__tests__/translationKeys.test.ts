// Run: node --test src/components/tools/courseMentor/__tests__/translationKeys.test.ts (Node >= 22.18 strips TS types).
// Every literal t('a.b') key of the Course Mentor pages and components must exist in every locale's courseMentor.json.
// Why: on 2026-12-15 the teacher plan card reused the "plan" object and silently dropped the course-plan keys, so the
// group page showed raw "plan.summaryTitle" / "plan.rebuild" (and "plan.title" read "My plan and limits").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const frontend = fileURLToPath(new URL('../../../../../', import.meta.url));
const SOURCES = ['pages/dashboard/tools/course-mentor', 'src/components/tools/courseMentor'];
const LOCALES = readdirSync(join(frontend, 'public/locales')).filter((locale) => {
  try {
    return statSync(join(frontend, 'public/locales', locale, 'courseMentor.json')).isFile();
  } catch {
    return false;
  }
});

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : files(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

type Tree = { [key: string]: unknown };
function has(tree: Tree, key: string): boolean {
  const parts = key.split('.');
  let node: unknown = tree;
  for (const part of parts.slice(0, -1)) {
    node = (node as Tree | undefined)?.[part];
    if (node === undefined || node === null || typeof node !== 'object') return false;
  }
  const last = parts[parts.length - 1];
  const parent = node as Tree;
  return parent[last] !== undefined || parent[`${last}_one`] !== undefined || parent[`${last}_other`] !== undefined;
}

// Only files whose every useTranslation reads courseMentor: there an unprefixed t('a.b') can only mean courseMentor.a.b.
const used = new Map<string, string>();
for (const file of SOURCES.flatMap((dir) => files(join(frontend, dir)))) {
  const source = readFileSync(file, 'utf8');
  const namespaces = [...source.matchAll(/useTranslation\(\s*['"]([\w-]+)['"]/g)].map((m) => m[1]);
  if (namespaces.length === 0 || namespaces.some((ns) => ns !== 'courseMentor')) continue;
  for (const match of source.matchAll(/\bt\(\s*['"`]([a-zA-Z][\w]*(?:\.[\w]+)+)['"`]/g)) used.set(match[1], file.slice(frontend.length));
}

test('the scan finds the Course Mentor keys (guards against an empty, always-green check)', () => {
  assert.ok(LOCALES.includes('ka') && LOCALES.includes('en'), `locales found: ${LOCALES.join(', ')}`);
  for (const key of ['plan.summaryTitle', 'plan.notesTitle', 'plan.subtitle', 'plan.rebuild', 'teacherPlan.title']) assert.ok(used.has(key), `${key} is not used any more`);
});

for (const locale of LOCALES) {
  test(`every Course Mentor key exists in ${locale}/courseMentor.json`, () => {
    const tree = JSON.parse(readFileSync(join(frontend, 'public/locales', locale, 'courseMentor.json'), 'utf8')) as Tree;
    const missing = [...used.entries()].filter(([key]) => !has(tree, key)).map(([key, file]) => `${key} (${file})`);
    assert.deepEqual(missing, []);
  });
}

test('the course plan heading and the teacher plan card have their own titles', () => {
  for (const locale of ['ka', 'en']) {
    const tree = JSON.parse(readFileSync(join(frontend, 'public/locales', locale, 'courseMentor.json'), 'utf8')) as { plan: Tree; teacherPlan: Tree };
    assert.notEqual(tree.plan.title, tree.teacherPlan.title, locale);
  }
});
