/**
 * Verification core for the Stop hook (stop-verify.mjs) and the /verify skill: given the files a
 * session edited, run the fast deterministic checks that cover them — JSON syntax, locale key
 * parity, and `tsc --noEmit` per TypeScript project — and keep only the problems this session is
 * responsible for (errors in its own files, or in files nobody changed, i.e. fallout of its edits).
 * Slow checks (jest, next build) stay in /verify and the verifier subagent.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { git } from './git.mjs';
import { canon as norm } from './io.mjs';

const JSONC_RE = /(?:^|[\\/])(?:tsconfig|jsconfig)[^\\/]*\.json$|[\\/]\.vscode[\\/]|[\\/]\.devcontainer[\\/]|\.jsonc$/i;
const SKIP_RE = /[\\/](?:node_modules|\.next|dist|out|coverage)[\\/]/i;
const MAX_PROJECTS = 4;

export function classify(files) {
  const json = [];
  const ts = [];
  const locales = [];
  for (const f of files) {
    if (SKIP_RE.test(f)) continue;
    const n = f.replace(/\\/g, '/');
    if (/\.json$/i.test(n) && !JSONC_RE.test(n)) json.push(f);
    if (/\.(?:ts|tsx|mts|cts)$/i.test(n) && !/\.d\.ts$/i.test(n)) ts.push(f);
    if (/\/public\/locales\/[^/]+\/[^/]+\.json$/i.test(n)) locales.push(f);
  }
  return { json, ts, locales };
}

export function fingerprint(files) {
  const h = crypto.createHash('sha1');
  for (const f of [...new Set(files)].sort()) {
    try {
      const s = fs.statSync(f);
      h.update(`${f}|${s.mtimeMs}|${s.size}\n`);
    } catch {
      h.update(`${f}|gone\n`);
    }
  }
  return h.digest('hex');
}

export function checkJson(files) {
  const problems = [];
  for (const f of files) {
    let text;
    try {
      text = fs.readFileSync(f, 'utf8');
    } catch {
      continue;
    }
    try {
      JSON.parse(text.replace(/^﻿/, ''));
    } catch (e) {
      problems.push({ file: f, error: String(e.message).split('\n')[0] });
    }
  }
  return problems;
}

/** Nearest folder holding tsconfig.json, without leaving the checkout the file belongs to. */
export function tsProjectOf(file) {
  let dir = path.dirname(path.resolve(file));
  for (let k = 0; k < 40; k++) {
    if (fs.existsSync(path.join(dir, 'tsconfig.json'))) return dir;
    if (fs.existsSync(path.join(dir, '.git'))) return null;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
  return null;
}

function run(cmd, args, { cwd, timeoutMs }) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, windowsHide: true, env: { ...process.env, FORCE_COLOR: '0' } });
    let out = '';
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out: String(e.message), timedOut }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out, timedOut }); });
  });
}

const tail = (text, n) => String(text).trim().split(/\r?\n/).slice(-n).join('\n');

/** Files git reports as changed or untracked in the checkout of `dir` (normalized), or null. */
function dirtyFiles(dir) {
  const top = git(['rev-parse', '--show-toplevel'], dir);
  const st = top && git(['status', '--porcelain=v1', '-z', '--untracked-files=all'], top, { timeout: 15000 });
  if (st == null) return null;
  const set = new Set();
  const parts = st.split('\0');
  for (let k = 0; k < parts.length; k++) {
    const e = parts[k];
    if (e.length < 4) continue;
    set.add(norm(path.join(top, e.slice(3))));
    if (e[0] === 'R' || e[0] === 'C') k++; // rename/copy: the next entry is the old path
  }
  return set;
}

export async function checkTypes(tsFiles, { touched, stateDir, timeoutMs = 180_000 }) {
  const groups = new Map();
  for (const f of tsFiles) {
    const proj = tsProjectOf(f);
    if (proj && !groups.has(proj)) groups.set(proj, true);
  }
  const mine = new Set(touched.map(norm));
  return Promise.all([...groups.keys()].slice(0, MAX_PROJECTS).map(async (proj) => {
    let tsc;
    try {
      tsc = createRequire(path.join(proj, 'package.json')).resolve('typescript/bin/tsc');
    } catch {
      return { proj, skipped: 'TypeScript is not installed here (no node_modules)' };
    }
    const id = crypto.createHash('sha1').update(norm(proj)).digest('hex').slice(0, 12);
    const r = await run(process.execPath, [tsc, '--noEmit', '-p', path.join(proj, 'tsconfig.json'), '--pretty', 'false',
      '--incremental', '--tsBuildInfoFile', path.join(stateDir, `tsc-${id}.tsbuildinfo`)], { cwd: proj, timeoutMs });
    if (r.timedOut) return { proj, skipped: `tsc did not finish within ${timeoutMs / 1000}s` };
    const errors = [];
    for (const line of r.out.split(/\r?\n/)) {
      const m = line.match(/^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/);
      if (m) errors.push({ file: path.resolve(proj, m[1]), line: m[2], col: m[3], code: m[4], msg: m[5] });
    }
    if (r.code !== 0 && !errors.length) return { proj, failed: tail(r.out, 12) || `tsc exited with ${r.code}` };
    const dirty = errors.length ? dirtyFiles(proj) : null;
    const blocking = errors.filter((e) => mine.has(norm(e.file)) || (dirty && !dirty.has(norm(e.file))));
    return { proj, total: errors.length, blocking };
  }));
}

export async function checkLocales(localeFiles) {
  const problems = [];
  const frontends = new Set(localeFiles.map((f) => f.replace(/\\/g, '/').replace(/\/public\/locales\/.*$/i, '')));
  for (const fe of frontends) {
    const script = path.join(fe, 'scripts', 'check-locale-parity.js');
    if (!fs.existsSync(script)) continue;
    const r = await run(process.execPath, [script], { cwd: fe, timeoutMs: 60_000 });
    if (r.code !== 0) problems.push(`locale key parity failed (${script}):\n${tail(r.out, 12)}`);
  }
  return problems;
}

/** Run every check that covers `files`; `touched` = all files this session edited. */
export async function verifyFiles(files, { touched = files, stateDir }) {
  const { json, ts, locales } = classify(files);
  const [types, localeProblems] = await Promise.all([
    ts.length ? checkTypes(ts, { touched, stateDir }) : [],
    locales.length ? checkLocales(locales) : [],
  ]);
  return { checked: { json: json.length, ts: ts.length, locales: locales.length }, json: checkJson(json), locales: localeProblems, types };
}

/** Plain-text report; `blocking` is true when something this session caused is broken. */
export function report(result, root) {
  const rel = (p) => {
    const r = path.relative(root, p);
    return r.startsWith('..') ? p : r;
  };
  const lines = [];
  let blocking = 0;
  for (const p of result.json) { lines.push(`  json: ${rel(p.file)} — invalid JSON: ${p.error}`); blocking++; }
  for (const p of result.locales) { lines.push(`  ${p.replace(/\n/g, '\n    ')}`); blocking++; }
  const notes = [];
  for (const t of result.types) {
    const where = `tsc ${rel(t.proj) || '.'}`;
    if (t.skipped) notes.push(`${where}: not checked — ${t.skipped}`);
    else if (t.failed) { lines.push(`  ${where}: tsc failed to run:\n    ${t.failed.replace(/\n/g, '\n    ')}`); blocking++; }
    else if (t.blocking.length) {
      lines.push(`  ${where}: ${t.blocking.length} error(s) from this session's changes${t.total > t.blocking.length ? ` (+${t.total - t.blocking.length} in files others are editing)` : ''}:`);
      for (const e of t.blocking.slice(0, 15)) lines.push(`    ${rel(e.file)}(${e.line},${e.col}): ${e.code} ${e.msg}`);
      if (t.blocking.length > 15) lines.push(`    … ${t.blocking.length - 15} more`);
      blocking += t.blocking.length;
    } else notes.push(`${where}: ok${t.total ? ` (${t.total} error(s) only in files others are editing)` : ''}`);
  }
  return { blocking: blocking > 0, lines, notes };
}
