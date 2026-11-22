#!/usr/bin/env node
/**
 * Pre-commit check (run by .githooks/pre-commit): looks at what is being committed — never the
 * whole tree — and stops the commit when
 *   1. a secret file is staged (.env, keys, .claude/settings.local.json),
 *   2. an ADDED line holds a credential (patterns in .claude/hooks/lib/secrets.mjs),
 *   3. a staged JSON file does not parse (locale files break silently otherwise),
 *   4. an ADDED line holds a sentinel redaction marker (a real value was overwritten by it).
 * Values are masked in the report. Enable per clone: git config core.hooksPath .githooks
 */
import { git } from '../.claude/hooks/lib/git.mjs';
import { findSecret, isSecretFile, mask } from '../.claude/hooks/lib/secrets.mjs';
import { MARKER_RE } from '../.claude/hooks/lib/redact.mjs';

const JSONC_RE = /(?:^|\/)(?:tsconfig|jsconfig)[^/]*\.json$|(?:^|\/)\.vscode\/|(?:^|\/)\.devcontainer\/|\.jsonc$/i;
const cwd = process.cwd();
const problems = [];

const staged = (git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'], cwd, { timeout: 30000 }) ?? '').split('\0').filter(Boolean);
for (const name of staged) {
  if (isSecretFile(name) || /(?:^|\/)\.claude\/settings\.local\.json$/i.test(name)) problems.push(`${name}: secret/local-only file must not be committed (unstage it: git restore --staged "${name}")`);
}

const diff = git(['diff', '--cached', '-U0', '--no-color', '--no-ext-diff', '--diff-filter=ACMR'], cwd, { timeout: 60000 }) ?? '';
let file = null;
let lineNo = 0;
for (const line of diff.split('\n')) {
  if (line.startsWith('+++ ')) { file = line.slice(4).replace(/^b\//, ''); continue; }
  const hunk = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
  if (hunk) { lineNo = Number(hunk[1]); continue; }
  if (line.startsWith('+') && file && file !== '/dev/null') {
    const hit = findSecret(line.slice(1));
    if (hit) problems.push(`${file}:${lineNo}: looks like a live credential (${hit.id}: ${mask(hit.value)}) — move it to an environment variable`);
    if (MARKER_RE.test(line)) problems.push(`${file}:${lineNo}: holds a sentinel redaction marker — a real value was replaced by it; restore the original (ask the owner)`);
    lineNo++;
  }
}

for (const name of staged.filter((n) => /\.json$/i.test(n) && !JSONC_RE.test(n))) {
  const text = git(['show', `:${name}`], cwd, { timeout: 15000 });
  if (text == null) continue;
  try {
    JSON.parse(text.replace(/^﻿/, ''));
  } catch (e) {
    problems.push(`${name}: invalid JSON — ${String(e.message).split('\n')[0]}`);
  }
}

if (problems.length) {
  process.stderr.write(['pre-commit: commit stopped (.githooks/secret-scan.mjs):', ...problems.map((p) => `  ${p}`),
    'Fix the files and commit again. If a credential was real, tell the owner so it can be rotated.'].join('\n') + '\n');
  process.exit(1);
}
process.exit(0);
