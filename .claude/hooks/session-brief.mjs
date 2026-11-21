#!/usr/bin/env node
/**
 * SessionStart hook (startup, resume, clear, compact): a short, freshly computed brief of where the
 * repository stands — branch vs azure/main, unpushed and uncommitted work, unmerged branches,
 * worktrees — so Claude starts from facts instead of guessing. Nothing is stored in the repo: with
 * many parallel branches a status file would conflict everywhere, so the brief is rebuilt from git
 * every time. Plain stdout becomes context (Claude Code caps it at 10,000 characters; this stays ~1–2K).
 * Never fails a session start.
 */
import fs from 'node:fs';
import path from 'node:path';
import { projectDir, pruneState, readPayload } from './lib/io.mjs';
import { git } from './lib/git.mjs';

function brief(dir, source) {
  const top = git(['rev-parse', '--show-toplevel'], dir);
  if (!top) return ['CDC session brief: this folder is not a git checkout.'];
  const out = [`CDC session brief${source === 'compact' ? ' (fresh after compaction)' : ''} — .claude/hooks/session-brief.mjs`];

  const branch = git(['branch', '--show-current'], top) || '';
  const head = branch || `detached at ${git(['rev-parse', '--short', 'HEAD'], top) ?? '?'}`;
  const mainRef = ['azure/main', 'origin/main', 'main'].find((r) => git(['rev-parse', '--verify', '--quiet', r], top) !== null);
  let ahead = 0;
  let line = `- Branch: ${head}`;
  if (mainRef) {
    const lr = git(['rev-list', '--left-right', '--count', `${mainRef}...HEAD`], top);
    if (lr) {
      const [behind, a] = lr.split(/\s+/).map(Number);
      ahead = a;
      line += ` · vs ${mainRef}: ${a} ahead, ${behind} behind`;
    }
  }
  const upstream = branch ? git(['rev-parse', '--abbrev-ref', '@{u}'], top) : null;
  if (upstream) {
    const unpushed = Number(git(['rev-list', '--count', '@{u}..HEAD'], top) ?? 0);
    line += ` · upstream ${upstream}${unpushed ? `, ${unpushed} unpushed` : ''}`;
  } else if (branch) line += ' · no upstream yet';
  out.push(line);
  if (/^(?:main|master)$/.test(branch)) {
    out.push(`  ! On ${branch}: azure/main is the live code. Make code changes on a feature branch (git switch -c feat/<slug>) or in a worktree, and ship with /ship.`);
    if (ahead > 0 && mainRef && mainRef !== branch) out.push(`  ! Local ${branch} has ${ahead} commit(s) that are not on ${mainRef} — unshipped work; never reset or overwrite it.`);
  }

  const st = git(['status', '--porcelain=v1', '--untracked-files=normal'], top, { timeout: 8000 });
  if (st !== null) {
    const rows = st ? st.split('\n') : [];
    const count = (re) => rows.filter((r) => re.test(r)).length;
    const staged = count(/^[MADRC]/);
    const modified = count(/^.M/);
    const deleted = count(/^.D|^D/);
    const untracked = count(/^\?\?/);
    out.push(rows.length
      ? `- Uncommitted: ${modified} modified, ${staged} staged, ${deleted} deleted, ${untracked} untracked — may be the owner's or another session's work; commit only files you changed (git add <paths>).`
      : '- Working tree clean.');
  }

  const common = git(['rev-parse', '--git-common-dir'], top);
  try {
    const hours = Math.round((Date.now() - fs.statSync(path.resolve(top, common ?? '.git', 'FETCH_HEAD')).mtimeMs) / 3_600_000);
    if (hours >= 12) out.push(`- Last fetch ${hours}h ago — run \`git fetch azure\` before comparing with azure/main.`);
  } catch {
    out.push('- Never fetched in this clone — run `git fetch azure` before comparing with azure/main.');
  }

  if (mainRef) {
    const raw = git(['for-each-ref', '--sort=-committerdate', '--format=%(refname:short)|%(committerdate:short)', '--no-merged', mainRef, 'refs/heads'], top, { timeout: 6000 });
    const rows = (raw ? raw.split('\n') : []).map((r) => r.split('|')).filter(([b]) => b && b !== branch && !/^(?:main|master)$/.test(b));
    if (rows.length) {
      const shown = rows.slice(0, 6).map(([b, d]) => `${b} (${d}, +${git(['rev-list', '--count', `${mainRef}..${b}`], top) ?? '?'})`);
      out.push(`- Not merged into ${mainRef}: ${rows.length} branch(es); newest: ${shown.join(', ')}.`);
    }
  }

  const wt = git(['worktree', 'list', '--porcelain'], top);
  const worktrees = wt ? (wt.match(/^worktree /gm) ?? []).length : 0;
  if (worktrees > 1) out.push(`- Worktrees: ${worktrees} (git worktree list) — other sessions may be working in them.`);

  out.push('- Harness: GUARD refuses or asks before risky commands; STOP-VERIFY checks the TS/JSON files you edit before you finish; SENTINEL hides credentials in tool output as [REDACTED:<kind>] (never write that marker back); reviewers in .claude/agents; skills /verify, /ship, /reflect; review contract REVIEW.md.');
  return out;
}

try {
  const payload = await readPayload().catch(() => ({}));
  try { pruneState(14); } catch { /* cleanup is optional */ }
  process.stdout.write(`${brief(projectDir(payload), payload.source).join('\n')}\n`);
} catch (err) {
  process.stdout.write(`CDC session brief unavailable (${err?.message ?? err}).\n`);
}
process.exit(0);
