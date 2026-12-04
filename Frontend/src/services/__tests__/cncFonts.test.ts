// Run: node --test src/services/__tests__/cncFonts.test.ts (Node >= 22.18 strips TS types).
// CNC studio fonts: the browser list matches the server's (Backend services/cncDxf/fonts.ts), every sample font file
// is shipped in public/fonts/cnc, and the Asomtavruli sample maps Mkhedruli letters the way the server does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { CNC_FONTS, toAsomtavruli } from '../cncFonts.ts';

const root = path.resolve(import.meta.dirname, '..', '..', '..');

test('font ids match the server list, in the same order', () => {
  const server = readFileSync(path.join(root, '..', 'Backend', 'src', 'services', 'cncDxf', 'fonts.ts'), 'utf8');
  const match = /FONT_IDS\s*=\s*\[([^\]]+)\]/.exec(server);
  assert.ok(match, 'FONT_IDS not found in Backend fonts.ts');
  const ids = [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(CNC_FONTS.map((f: { id: string }) => f.id), ids);
});

test('every font file (and fallback) is in public/fonts/cnc', () => {
  for (const f of CNC_FONTS as ReadonlyArray<{ file: string; fallback?: string }>) {
    for (const file of [f.file, f.fallback].filter(Boolean) as string[]) {
      assert.ok(existsSync(path.join(root, 'public', 'fonts', 'cnc', file)), file);
    }
  }
});

test('Asomtavruli maps Mkhedruli and leaves other letters alone', () => {
  assert.equal(toAsomtavruli('ნინო'), 'ႬႨႬႭ');
  assert.equal(toAsomtavruli('Nino 7'), 'Nino 7');
});
