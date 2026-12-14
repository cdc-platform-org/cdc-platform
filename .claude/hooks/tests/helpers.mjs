/**
 * Test helpers for the hook drill (node --test .claude/hooks/tests): run a hook the way Claude Code
 * does — JSON on stdin, exit code + stdout/stderr back — and build throw-away git repositories.
 * Fake credentials are assembled at runtime so no literal key ever sits in the repo.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOOKS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_ROOT = path.resolve(HOOKS, '..', '..');

export const FAKE = {
  stripe: ['sk', 'live', 'A1b2C3d4E5f6G7h8I9j0K1l2'].join('_'),
  privateKey: ['-----BEGIN', 'RSA', 'PRIVATE', 'KEY-----'].join(' '),
  google: 'AI' + 'za' + 'Sy' + 'B'.repeat(33),
  dbUrl: 'postgresql://' + 'cdcadmin' + ':' + 'Zx9' + 'kLmN2pQ' + '@' + 'cdc-db.postgres.database.azure.com:5432/cdc',
};

export function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function rm(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may hold a handle for a moment */ }
}

export function runHook(script, payload, env = {}, args = []) {
  const r = spawnSync(process.execPath, [path.join(HOOKS, script), ...args], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 300_000,
    // The default maxBuffer is 1 MiB on some Node versions; the "megabyte of output" sentinel test echoes ~1 MiB back,
    // which was cut off on the CI agent (ENOBUFS) and parsed as null.
    maxBuffer: 64 * 1024 * 1024,
  });
  let json = null;
  try { json = JSON.parse(r.stdout || 'null'); } catch { json = null; }
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', json };
}

/** allow | deny | ask | block (exit 2) */
export function decisionOf(r) {
  if (r.code === 2) return 'block';
  return r.json?.hookSpecificOutput?.permissionDecision ?? 'allow';
}

export function sh(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
}

/** A fresh repository with one commit, a committer identity and line-ending conversion off. */
export function makeRepo(prefix = 'cdc-hooks-repo-') {
  const dir = tmpDir(prefix);
  sh(dir, 'init', '-q', '-b', 'main');
  sh(dir, 'config', 'user.email', 'drill@example.invalid');
  sh(dir, 'config', 'user.name', 'Hook Drill');
  sh(dir, 'config', 'core.autocrlf', 'false');
  sh(dir, 'config', 'commit.gpgsign', 'false');
  fs.writeFileSync(path.join(dir, 'README.md'), '# drill\n');
  sh(dir, 'add', 'README.md');
  sh(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

export function write(dir, rel, text) {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}
