/**
 * Shared I/O for the CDC agent hooks: reading the hook payload from stdin, the per-user state
 * folder (outside the repo, so no hook ever dirties the working tree) and the PreToolUse
 * decision JSON. Hook wiring: .claude/settings.json. What each hook does: docs/AGENT_HARNESS.md.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export async function readStdin() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

/** The hook payload. Throws on text that is not JSON — the caller decides whether that blocks. */
export async function readPayload() {
  const text = (await readStdin()).replace(/^﻿/, '').trim();
  return text ? JSON.parse(text) : {};
}

export function stateDir() {
  const dir = process.env.CDC_HOOK_STATE_DIR || path.join(os.homedir(), '.claude', 'cdc-hook-state');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function sessionFile(sessionId, suffix) {
  const id = String(sessionId || 'no-session').replace(/[^\w.-]/g, '_').slice(0, 100);
  return path.join(stateDir(), `${id}.${suffix}`);
}

export function projectDir(payload = {}) {
  return process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd();
}

/**
 * One spelling per file, for comparisons only: Windows gives one folder several names (8.3 short
 * names like WINDOW~1, drive-letter case, slashes), and a hook that compares two spellings blames the
 * wrong file. Paths that do not exist yet are canonicalized through their nearest existing parent.
 */
export function canon(p) {
  const abs = path.resolve(String(p));
  try {
    return fs.realpathSync.native(abs).replace(/\\/g, '/').toLowerCase();
  } catch {
    const parent = path.dirname(abs);
    if (parent === abs) return abs.replace(/\\/g, '/').toLowerCase();
    return `${canon(parent)}/${path.basename(abs).toLowerCase()}`;
  }
}

/** Drop state files nobody touched for `days` days (called once per session start). */
export function pruneState(days = 14) {
  const dir = stateDir();
  const cutoff = Date.now() - days * 86_400_000;
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    try {
      if (fs.statSync(file).mtimeMs < cutoff) fs.rmSync(file, { force: true });
    } catch {
      // another session may be using or removing it — never fail a session start over cleanup
    }
  }
}

/** Append one line to the hook audit log (rule ids and tool names only — never command text). */
export function audit(line) {
  try {
    fs.appendFileSync(path.join(stateDir(), 'audit.log'), `${new Date().toISOString()} ${line}\n`);
  } catch {
    // the audit log is a convenience; a full disk must not block the agent
  }
}

export function preToolDecision(decision, reason) {
  return JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decision, permissionDecisionReason: reason },
  });
}
