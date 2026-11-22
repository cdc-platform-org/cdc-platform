/**
 * Drill for session-brief.mjs: the facts it injects at session start must be right (ahead/behind,
 * local-only commits on main, uncommitted work, unmerged branches), short, and it must never fail
 * a session start — not outside a repository, not on a garbage payload.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo, rm, runHook, sh, tmpDir, write } from './helpers.mjs';

let bare;
let repo;
let state;

before(() => {
  state = tmpDir('cdc-brief-state-');
  bare = tmpDir('cdc-brief-remote-');
  sh(bare, 'init', '-q', '--bare');
  repo = makeRepo('cdc-brief-');
  sh(repo, 'remote', 'add', 'azure', bare);
  sh(repo, 'push', '-q', 'azure', 'main');
  sh(repo, 'fetch', '-q', 'azure');
  sh(repo, 'branch', '-q', '--set-upstream-to=azure/main', 'main');
});
after(() => { rm(repo); rm(bare); rm(state); });

const brief = (payload, dir = repo) => runHook('session-brief.mjs', payload, { CLAUDE_PROJECT_DIR: dir, CDC_HOOK_STATE_DIR: state });

test('on main with a local-only commit: warns, counts, stays short', () => {
  write(repo, 'a.txt', 'x\n');
  sh(repo, 'add', 'a.txt');
  sh(repo, 'commit', '-q', '-m', 'local only');
  write(repo, 'wip.txt', 'uncommitted\n');
  const r = brief({ source: 'startup' });
  assert.equal(r.code, 0);
  assert.match(r.stdout, /Branch: main · vs azure\/main: 1 ahead, 0 behind · upstream azure\/main, 1 unpushed/);
  assert.match(r.stdout, /On main: azure\/main is the live code/);
  assert.match(r.stdout, /Local main has 1 commit\(s\) that are not on azure\/main/);
  assert.match(r.stdout, /1 untracked/);
  assert.ok(r.stdout.length < 10_000, 'Claude Code caps SessionStart context at 10,000 characters');
});

test('feature branch: lists unmerged sibling branches, no main warning', () => {
  sh(repo, 'switch', '-q', '-c', 'feat/a');
  write(repo, 'b.txt', 'b\n');
  sh(repo, 'add', 'b.txt');
  sh(repo, 'commit', '-q', '-m', 'feature a');
  sh(repo, 'switch', '-q', '-c', 'feat/b');
  const r = brief({ source: 'resume' });
  assert.equal(r.code, 0);
  assert.match(r.stdout, /Branch: feat\/b/);
  assert.match(r.stdout, /no upstream yet/);
  assert.match(r.stdout, /Not merged into azure\/main: .*feat\/a \(\d{4}-\d\d-\d\d, \+2\)/);
  assert.doesNotMatch(r.stdout, /On main/);
});

test('after compaction the brief says it is fresh', () => {
  assert.match(brief({ source: 'compact' }).stdout, /fresh after compaction/);
});

test('outside a git checkout it says so and exits 0', () => {
  const dir = tmpDir('cdc-brief-nogit-');
  const r = brief({ source: 'startup' }, dir);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /not a git checkout/);
  rm(dir);
});

test('a garbage payload never fails the session start', () => {
  const r = runHook('session-brief.mjs', 'not json', { CLAUDE_PROJECT_DIR: repo, CDC_HOOK_STATE_DIR: state });
  assert.equal(r.code, 0);
  assert.match(r.stdout, /CDC session brief/);
});
