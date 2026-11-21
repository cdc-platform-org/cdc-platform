#!/usr/bin/env node
/**
 * PostToolUse hook (Edit, Write, MultiEdit, NotebookEdit): remembers which files THIS session
 * changed, so the Stop hook (stop-verify.mjs) checks only them and never blames this session for
 * another session's work in the same folder. One line per edit in the per-user state folder.
 * Silent and never blocking.
 */
import fs from 'node:fs';
import path from 'node:path';
import { readPayload, sessionFile } from './lib/io.mjs';

try {
  const p = await readPayload();
  const file = p.tool_input?.file_path ?? p.tool_input?.notebook_path;
  if (file) fs.appendFileSync(sessionFile(p.session_id, 'touched'), `${path.resolve(p.cwd || process.cwd(), file)}\n`);
} catch {
  // a lost record only means one file goes unchecked at Stop — never break the edit over it
}
process.exit(0);
