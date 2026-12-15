/**
 * Book Studio isolation boundary (plan §9B.1 rule 2), checked two ways so the rule cannot rot silently:
 *   1. the real ESLint config rejects a studio file that imports the product agent (and vice versa);
 *   2. a plain scan of every studio/product-agent source file finds no import across the boundary.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const BACKEND = path.resolve(__dirname, '../../../..');
const SRC = path.join(BACKEND, 'src');
const ESLINT_BIN = path.join(BACKEND, 'node_modules', 'eslint', 'bin', 'eslint.js');

function lint(code: string, stdinFilename: string) {
  const res = spawnSync(process.execPath, [ESLINT_BIN, '--stdin', '--stdin-filename', stdinFilename, '--format', 'json'], {
    cwd: BACKEND,
    input: code,
    encoding: 'utf8',
  });
  const report = JSON.parse(res.stdout || '[]') as Array<{ messages: Array<{ ruleId: string | null; message: string }> }>;
  return report.flatMap((r) => r.messages).filter((m) => m.ruleId === 'no-restricted-imports');
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== '__tests__') walk(full, out); }
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

const IMPORT_RE = /(?:from\s+|require\(\s*|import\(\s*)['"]([^'"]+)['"]/g;
function importsOf(file: string): string[] {
  const text = fs.readFileSync(file, 'utf8');
  return [...text.matchAll(IMPORT_RE)].map((m) => m[1]);
}

describe('book studio isolation boundary', () => {
  jest.setTimeout(60000);

  test('eslint rejects studio -> product agent imports', () => {
    const hits = lint("import { enqueueRuns } from '../productAgent';\nexport const x = enqueueRuns;\n", 'src/services/bookStudio/__violation.ts');
    expect(hits.length).toBeGreaterThan(0);
    expect(lint("import { RunCost } from '../../productAgent/ai';\nexport type X = RunCost;\n", 'src/routes/admin/bookStudio/__violation.ts').length).toBeGreaterThan(0);
  });

  test('eslint rejects product agent -> studio imports', () => {
    expect(lint("import { getCostGuard } from '../bookStudio/cost/prismaCostStore';\nexport const g = getCostGuard;\n", 'src/services/productAgent/__violation.ts').length).toBeGreaterThan(0);
  });

  test('eslint allows the shared helpers the studio is meant to use', () => {
    expect(lint("import { generateImage } from '../ai/azureImageService';\nexport const g = generateImage;\n", 'src/services/bookStudio/__ok.ts')).toHaveLength(0);
  });

  test('no studio source file imports the product agent', () => {
    const files = [...walk(path.join(SRC, 'services/bookStudio')), ...walk(path.join(SRC, 'routes/admin/bookStudio')), path.join(SRC, 'schemas/bookStudio.ts')];
    expect(files.length).toBeGreaterThan(5);
    const offenders = files.filter((f) => importsOf(f).some((i) => /(^|\/)productAgent(\/|$)/.test(i) || /adminProductAgent/.test(i)));
    expect(offenders).toEqual([]);
  });

  test('no product agent source file imports the studio', () => {
    const files = [...walk(path.join(SRC, 'services/productAgent')), path.join(SRC, 'routes/admin/adminProductAgent.ts')];
    const offenders = files.filter((f) => importsOf(f).some((i) => /(^|\/)bookStudio(\/|$)/.test(i)));
    expect(offenders).toEqual([]);
  });
});

