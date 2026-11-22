/**
 * Drill for the pre-commit scan (.githooks/secret-scan.mjs): a credential on an added line, a
 * staged secret file or broken JSON stops the commit (value masked); a clean change passes; and the
 * real .githooks/pre-commit, wired through core.hooksPath, blocks an actual `git commit`.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { FAKE, REPO_ROOT, makeRepo, rm, sh, write } from './helpers.mjs';

let repo;
before(() => { repo = makeRepo('cdc-scan-'); });
after(() => rm(repo));

const scan = () => spawnSync(process.execPath, [path.join(REPO_ROOT, '.githooks', 'secret-scan.mjs')], { cwd: repo, encoding: 'utf8' });
const unstageAll = () => { sh(repo, 'reset', '-q'); };

test('a clean staged change passes', () => {
  write(repo, 'src/a.ts', 'export const a = process.env.STRIPE_SECRET_KEY;\n');
  sh(repo, 'add', 'src/a.ts');
  const r = scan();
  assert.equal(r.status, 0, r.stderr);
  unstageAll();
});

test('a credential on an added line stops the commit, masked', () => {
  write(repo, 'src/b.ts', `export const key = '${FAKE.stripe}';\n`);
  sh(repo, 'add', 'src/b.ts');
  const r = scan();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /src\/b\.ts:1: looks like a live credential \(stripe-live-key/);
  assert.ok(!r.stderr.includes(FAKE.stripe), 'the report must not print the credential');
  unstageAll();
});

test('a staged secret file stops the commit', () => {
  write(repo, '.env', 'JWT_SECRET=x\n');
  write(repo, '.claude/settings.local.json', '{}\n');
  sh(repo, 'add', '-f', '.env', '.claude/settings.local.json');
  const r = scan();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /\.env: secret\/local-only file/);
  assert.match(r.stderr, /settings\.local\.json: secret\/local-only file/);
  unstageAll();
});

test('broken JSON stops the commit; JSONC tsconfig passes', () => {
  write(repo, 'Frontend/public/locales/ka/common.json', '{ "a": 1, }\n');
  write(repo, 'tsconfig.json', '{\n  // comment\n  "compilerOptions": {}\n}\n');
  sh(repo, 'add', 'Frontend/public/locales/ka/common.json', 'tsconfig.json');
  const r = scan();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /common\.json: invalid JSON/);
  assert.doesNotMatch(r.stderr, /tsconfig\.json/);
  unstageAll();
});

test('a redaction marker on an added line stops the commit', () => {
  write(repo, 'src/m.ts', `export const k = "${'[' + 'REDACTED:'}jwt]";\n`);
  sh(repo, 'add', 'src/m.ts');
  const r = scan();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /src\/m\.ts:1: holds a sentinel redaction marker/);
  unstageAll();
});

test('end to end: the real pre-commit hook blocks `git commit`', () => {
  fs.cpSync(path.join(REPO_ROOT, '.githooks'), path.join(repo, '.githooks'), { recursive: true });
  fs.cpSync(path.join(REPO_ROOT, '.claude', 'hooks', 'lib'), path.join(repo, '.claude', 'hooks', 'lib'), { recursive: true });
  fs.chmodSync(path.join(repo, '.githooks', 'pre-commit'), 0o755);
  sh(repo, 'config', 'core.hooksPath', '.githooks');
  const before = sh(repo, 'rev-parse', 'HEAD');
  write(repo, 'src/c.ts', `const g = "${FAKE.google}";\n`);
  sh(repo, 'add', 'src/c.ts');
  const blocked = spawnSync('git', ['commit', '-q', '-m', 'should be stopped'], { cwd: repo, encoding: 'utf8' });
  assert.notEqual(blocked.status, 0, 'the commit must fail');
  assert.match(blocked.stderr, /google-api-key/);
  assert.equal(sh(repo, 'rev-parse', 'HEAD'), before);
  unstageAll();
  write(repo, 'src/d.ts', 'export const d = 1;\n');
  sh(repo, 'add', 'src/d.ts');
  const ok = spawnSync('git', ['commit', '-q', '-m', 'clean commit'], { cwd: repo, encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
});
