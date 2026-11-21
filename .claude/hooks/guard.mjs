#!/usr/bin/env node
/**
 * PreToolUse guard for Claude Code in the CDC repo (wired in .claude/settings.json with
 * "onFailure": "block"). It reads the tool call and answers deny / ask, or stays silent so the
 * normal permission flow decides — it never auto-approves anything.
 * Rules: lib/guard-shell.mjs + lib/guard-prod.mjs (Bash, PowerShell) and lib/guard-edit.mjs
 * (Edit, Write, MultiEdit, NotebookEdit); ids and reasons in docs/AGENT_HARNESS.md.
 * Honest limit: this is a speed bump with an audit trail, not a sandbox — a determined program can
 * get around pattern checks, which is why commits also pass .githooks/pre-commit.
 */
import { audit, preToolDecision, readPayload } from './lib/io.mjs';
import { checkShell } from './lib/guard-shell.mjs';
import { checkEdit } from './lib/guard-edit.mjs';

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

function block(message) {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

let payload;
try {
  payload = await readPayload();
} catch {
  block('GUARD[X1] the hook payload was not readable JSON, so the call is blocked. Tell the owner (Claude Code update or broken hook wiring).');
}

const tool = payload.tool_name ?? '';
const input = payload.tool_input ?? {};
const projectDir = process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd();
const ctx = { cwd: payload.cwd || projectDir, projectDir };

let verdict = null;
try {
  if (tool === 'Bash' || tool === 'PowerShell') verdict = checkShell(String(input.command ?? ''), tool === 'PowerShell' ? 'ps' : 'bash', ctx);
  else if (EDIT_TOOLS.has(tool)) verdict = checkEdit(tool, input, ctx);
} catch (err) {
  block(`GUARD[X2] the guard crashed (${err?.message ?? err}), so the call is blocked. Tell the owner; the owner can disable hooks in /hooks while it is fixed.`);
}

if (!verdict) process.exit(0);
audit(`guard ${verdict.decision} ${verdict.rule} tool=${tool} session=${String(payload.session_id ?? '').slice(0, 8)}`);
process.stdout.write(`${preToolDecision(verdict.decision, `GUARD[${verdict.rule}] ${verdict.reason}`)}\n`);
process.exit(0);
