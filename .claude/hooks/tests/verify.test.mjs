/**
 * Drill for track-edits.mjs + stop-verify.mjs on a throw-away TypeScript project: a session's own
 * type error blocks the stop, fallout in an untouched clean file blocks too, another session's dirty
 * file is never blamed, nothing loops, and the hook gives up after three blocks.
 * TypeScript comes from this checkout's Backend (or CDC_TEST_TYPESCRIPT_DIR); without it the tsc
 * cases are skipped — visibly — and the JSON/locale cases still run.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { REPO_ROOT, makeRepo, rm, runHook, sh, tmpDir, write } from './helpers.mjs';

function findTypeScript() {
  if (process.env.CDC_TEST_TYPESCRIPT_DIR) return process.env.CDC_TEST_TYPESCRIPT_DIR;
  for (const ws of ['Backend', 'Frontend']) {
    try {
      return path.dirname(createRequire(path.join(REPO_ROOT, ws, 'package.json')).resolve('typescript/package.json'));
    } catch { /* not installed in this checkout */ }
  }
  return null;
}

const TS = findTypeScript();
let root;
let state;

before(() => {
  state = tmpDir('cdc-verify-state-');
  root = makeRepo('cdc-verify-');
  write(root, '.gitignore', 'node_modules\n');
  write(root, 'app/package.json', '{ "name": "app", "private": true }\n');
  write(root, 'app/tsconfig.json', JSON.stringify({ compilerOptions: { strict: true, noEmit: true, skipLibCheck: true, target: 'ES2022', module: 'commonjs', types: [] }, include: ['src'] }, null, 2));
  write(root, 'app/src/lib.ts', 'export const n: number = 1;\n');
  write(root, 'app/src/use.ts', "import { n } from './lib';\nexport const m: number = n + 1;\n");
  write(root, 'app/src/other.ts', 'export const o = 1;\n');
  write(root, 'Frontend/public/locales/en/common.json', '{ "hello": "Hello", "bye": "Bye" }\n');
  write(root, 'Frontend/public/locales/ka/common.json', '{ "hello": "გამარჯობა", "bye": "ნახვამდის" }\n');
  fs.mkdirSync(path.join(root, 'Frontend/scripts'), { recursive: true });
  fs.copyFileSync(path.join(REPO_ROOT, 'Frontend/scripts/check-locale-parity.js'), path.join(root, 'Frontend/scripts/check-locale-parity.js'));
  sh(root, 'add', '-A');
  sh(root, 'commit', '-q', '-m', 'fixture');
  if (TS) {
    fs.mkdirSync(path.join(root, 'app/node_modules'), { recursive: true });
    fs.symlinkSync(TS, path.join(root, 'app/node_modules/typescript'), 'junction');
  }
});
after(() => { rm(root); rm(state); });

const env = () => ({ CDC_HOOK_STATE_DIR: state, CLAUDE_PROJECT_DIR: root });
const edit = (sid, rel, text) => {
  const file = write(root, rel, text);
  runHook('track-edits.mjs', { session_id: sid, cwd: root, tool_name: 'Write', tool_input: { file_path: file } }, env());
  return file;
};
const stop = (sid, extra = {}) => runHook('stop-verify.mjs', { session_id: sid, cwd: root, stop_hook_active: false, ...extra }, env());

describe('stop-verify: TypeScript', { skip: TS ? false : 'TypeScript not installed in this checkout (set CDC_TEST_TYPESCRIPT_DIR)' }, () => {
  test("a type error in the session's own file blocks the stop", () => {
    edit('t1', 'app/src/lib.ts', "export const n: number = 'x';\n");
    const r = stop('t1');
    assert.equal(r.code, 2, r.stderr);
    assert.match(r.stderr, /STOP-VERIFY/);
    assert.match(r.stderr, /lib\.ts\(1,14\): TS2322/);
  });
  test('the same unchanged files are not checked again (no loop)', () => {
    assert.equal(stop('t1').code, 0);
  });
  test('fixing the file lets the session stop', () => {
    edit('t1', 'app/src/lib.ts', 'export const n: number = 2;\n');
    const r = stop('t1');
    assert.equal(r.code, 0, r.stderr);
  });
  test('fallout in an untouched, unchanged file still blocks', () => {
    edit('t1', 'app/src/lib.ts', "export const n: string = 'x';\n");
    const r = stop('t1');
    assert.equal(r.code, 2, r.stderr);
    assert.match(r.stderr, /use\.ts\(2,14\): TS2322/);
    edit('t1', 'app/src/lib.ts', 'export const n: number = 1;\n');
    assert.equal(stop('t1').code, 0);
  });
  test("another session's uncommitted file is never blamed", () => {
    write(root, 'app/src/other.ts', "export const o: number = 'x';\n"); // dirty in git, edited by someone else
    edit('t2', 'app/src/lib.ts', 'export const n: number = 3;\n');
    const r = stop('t2');
    assert.equal(r.code, 0, r.stderr);
    write(root, 'app/src/other.ts', 'export const o = 1;\n');
  });
  test('gives up after three blocks in a row and lets Claude report it', () => {
    edit('t3', 'app/src/lib.ts', "export const n: number = 'broken';\n");
    fs.writeFileSync(path.join(state, 't3.verify.json'), JSON.stringify({ fingerprint: 'older', blocks: 3 }));
    assert.equal(stop('t3', { stop_hook_active: true }).code, 0);
    assert.equal(JSON.parse(fs.readFileSync(path.join(state, 't3.verify.json'), 'utf8')).result, 'gave-up');
    edit('t3', 'app/src/lib.ts', 'export const n: number = 1;\n');
  });
});

describe('stop-verify: JSON, locales and edge cases', () => {
  test('invalid JSON blocks; fixing it passes', () => {
    edit('j1', 'app/data.json', '{ "a": 1, }\n');
    const r = stop('j1');
    assert.equal(r.code, 2);
    assert.match(r.stderr, /data\.json — invalid JSON/);
    edit('j1', 'app/data.json', '{ "a": 1 }\n');
    assert.equal(stop('j1').code, 0);
  });
  test('JSONC config files (tsconfig with comments) are not parsed as JSON', () => {
    edit('j2', 'app/tsconfig.base.json', '{\n  // shared options\n  "compilerOptions": {}\n}\n');
    assert.equal(stop('j2').code, 0);
  });
  test('a locale key missing in one language blocks', () => {
    edit('l1', 'Frontend/public/locales/ka/common.json', '{ "hello": "გამარჯობა" }\n');
    const r = stop('l1');
    assert.equal(r.code, 2);
    assert.match(r.stderr, /locale key parity failed/);
    edit('l1', 'Frontend/public/locales/ka/common.json', '{ "hello": "გამარჯობა", "bye": "ნახვამდის" }\n');
    assert.equal(stop('l1').code, 0);
  });
  test('a session that edited nothing stops silently', () => {
    const r = stop('nothing-here');
    assert.equal(r.code, 0);
    assert.equal(r.stderr, '');
  });
  test('a TS project without TypeScript installed is noted, never blocks', () => {
    write(root, 'bare/tsconfig.json', '{ "include": ["x.ts"] }\n');
    edit('b1', 'bare/x.ts', "const z: number = 'nope';\n");
    assert.equal(stop('b1').code, 0);
    const cli = runHook('stop-verify.mjs', '', env(), ['--files', path.join(root, 'bare/x.ts')]);
    assert.equal(cli.code, 0);
    assert.match(cli.stdout, /not checked — TypeScript is not installed here/);
  });
  test('manual --files mode exits 1 on a problem', () => {
    const bad = write(root, 'app/broken.json', '{ nope');
    const r = runHook('stop-verify.mjs', '', env(), ['--files', bad]);
    assert.equal(r.code, 1);
    assert.match(r.stdout, /broken\.json — invalid JSON/);
  });
  test('an unreadable payload never traps the session', () => {
    assert.equal(runHook('stop-verify.mjs', 'garbage', env()).code, 0);
  });
});
