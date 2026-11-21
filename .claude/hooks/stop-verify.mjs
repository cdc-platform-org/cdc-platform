#!/usr/bin/env node
/**
 * Stop hook: before Claude hands the turn back, check the files THIS session edited (recorded by
 * track-edits.mjs) — JSON syntax, locale key parity, `tsc --noEmit` per TypeScript project. If its
 * own changes broke something, exit 2: the report goes back to Claude, which keeps working and fixes
 * it before the owner sees a broken tree. Checks live in lib/verify.mjs.
 *
 * Never loops: an unchanged set of files is not re-checked (fingerprint), and after 3 blocks in a
 * row Claude may stop and must tell the owner what is still broken.
 *
 * Manual use (also used by /verify):  node .claude/hooks/stop-verify.mjs --files <file> [<file> …]
 */
import fs from 'node:fs';
import path from 'node:path';
import { readPayload, sessionFile, stateDir } from './lib/io.mjs';
import { classify, fingerprint, report, verifyFiles } from './lib/verify.mjs';

const MAX_BLOCKS = 3;
const argv = process.argv.slice(2);

if (argv[0] === '--files') {
  const files = argv.slice(1).map((f) => path.resolve(f)).filter((f) => fs.existsSync(f));
  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const r = report(await verifyFiles(files, { stateDir: stateDir() }), root);
  const out = r.blocking ? ['STOP-VERIFY: problems found:', ...r.lines] : ['STOP-VERIFY: all checks passed.'];
  process.stdout.write(`${[...out, ...r.notes.map((n) => `  ${n}`)].join('\n')}\n`);
  process.exit(r.blocking ? 1 : 0);
}

let payload;
try {
  payload = await readPayload();
} catch {
  process.exit(0); // never trap the session in a turn because the payload was unreadable
}

const touchedFile = sessionFile(payload.session_id, 'touched');
const stateFile = sessionFile(payload.session_id, 'verify.json');
let touched = [];
try {
  touched = [...new Set(fs.readFileSync(touchedFile, 'utf8').split(/\r?\n/).filter(Boolean))].filter((f) => fs.existsSync(f));
} catch {
  process.exit(0); // this session edited nothing
}
const { json, ts, locales } = classify(touched);
const relevant = [...new Set([...json, ...ts, ...locales])];
if (!relevant.length) process.exit(0);

let state = {};
try {
  state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
} catch {
  state = {};
}
const fp = fingerprint(relevant);
const save = (s) => fs.writeFileSync(stateFile, JSON.stringify({ ...s, at: new Date().toISOString() }));
if (state.fingerprint === fp) process.exit(0); // nothing changed since the last verdict
if (payload.stop_hook_active && (state.blocks ?? 0) >= MAX_BLOCKS) {
  save({ fingerprint: fp, result: 'gave-up', blocks: 0 });
  process.exit(0);
}

const root = process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd();
const r = report(await verifyFiles(relevant, { touched, stateDir: stateDir() }), root);
if (!r.blocking) {
  save({ fingerprint: fp, result: 'pass', blocks: 0, notes: r.notes });
  process.exit(0);
}
const blocks = (state.blocks ?? 0) + 1;
save({ fingerprint: fp, result: 'fail', blocks });
const last = blocks >= MAX_BLOCKS
  ? 'This is the last automatic retry: if you cannot fix it, stop and tell the owner in plain Georgian what is still broken and why.'
  : 'Fix them before handing back. If an error is not caused by your edits, say so plainly to the owner instead of hiding it.';
process.stderr.write([
  "STOP-VERIFY: this session's edits left problems:",
  ...r.lines,
  last,
  '(.claude/hooks/stop-verify.mjs — re-run by hand: node .claude/hooks/stop-verify.mjs --files <files>)',
].join('\n') + '\n');
process.exit(2);
