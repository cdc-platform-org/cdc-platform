/**
 * File-edit rules of the CDC guard (PreToolUse on Edit, Write, MultiEdit, NotebookEdit).
 *   E1 deny — writing a secret file (.env, keys)        E2 deny — new text holds a live credential
 *   E4 deny — hand-editing a lockfile                   E5 ask  — changing an existing Prisma migration
 *   E6 deny — writing a sentinel redaction marker back (it would replace the real value)
 *   E3 ask  — changing the agent harness itself (hooks, settings, agents, skills, rules, CLAUDE.md …)
 * Shell rules live in lib/guard-shell.mjs; cases in tests/guard.test.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { findSecret, isHarnessPath, isSecretFile, mask } from './secrets.mjs';
import { MARKER_RE } from './redact.mjs';

const deny = (rule, reason) => ({ decision: 'deny', rule, reason });
const ask = (rule, reason) => ({ decision: 'ask', rule, reason });

function newTexts(tool, input) {
  if (tool === 'Write') return [input.content];
  if (tool === 'Edit') return [input.new_string];
  if (tool === 'MultiEdit') return (input.edits ?? []).map((e) => e?.new_string);
  if (tool === 'NotebookEdit') return [input.new_source];
  return [];
}

export function checkEdit(tool, input, ctx) {
  const file = input.file_path ?? input.notebook_path ?? '';
  if (!file) return null;
  const abs = path.resolve(ctx.cwd, file);
  const shown = path.relative(ctx.projectDir, abs).startsWith('..') ? abs : path.relative(ctx.projectDir, abs);
  if (isSecretFile(abs)) {
    return deny('E1', `writes a secret file (${shown}) — only the owner edits secrets. Add the variable NAME to the matching .env.example and tell the owner what value to set.`);
  }
  for (const text of newTexts(tool, input)) {
    const hit = findSecret(text);
    if (hit) return deny('E2', `the new text contains what looks like a live credential (${hit.id}: ${mask(hit.value)}). Read it from an environment variable (process.env.NAME) and keep the value in .env, which only the owner edits.`);
    if (MARKER_RE.test(text ?? '')) return deny('E6', 'the new text contains a redaction marker — the sentinel hid a real value from you there, and writing the marker back would destroy it. Edit only the other lines (choose an old_string that leaves the redacted line out), or ask the owner to change that value.');
  }
  const base = path.basename(abs);
  if (/^(?:pnpm-lock\.yaml|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock)$/i.test(base)) {
    return deny('E4', 'lockfiles are generated — change package.json and run pnpm in that workspace instead.');
  }
  const norm = abs.replace(/\\/g, '/');
  if (/\/prisma\/migrations\/[^/]+\/migration\.sql$/i.test(norm) && fs.existsSync(abs)) {
    return ask('E5', 'edits an existing Prisma migration. A migration that ran anywhere must never change (Prisma checksums it and the production deploy fails) — create a new one with `npx prisma migrate dev --name <slug>`. Approve only if this migration never left this machine.');
  }
  if (/\/prisma\/migrations\/migration_lock\.toml$/i.test(norm)) return ask('E5', 'migration_lock.toml is managed by Prisma.');
  if (isHarnessPath(norm)) {
    return ask('E3', `changes the agent harness (${shown}) — hooks, settings, agents, skills, rules, CLAUDE.md, REVIEW.md and .githooks are the owner's decision.`);
  }
  return null;
}
