/**
 * Shell rules of the CDC guard (PreToolUse on Bash and PowerShell). Each rule reads one simple
 * command from lib/shell.mjs and returns a finding { decision: 'deny' | 'ask', rule, reason } or null.
 *   deny — secrets (S1, S2), GitHub pushes (S3), force-push (S4), skipped git hooks (S5),
 *          deleting the project/repo/drive (S6), shutting the PC down (S9)
 *   ask  — the owner decides: discarding work (S6), production actions (S7, lib/guard-prod.mjs),
 *          npm/yarn in this pnpm repo (S8), killing apps (S9), harness changes (S10)
 * Rule ids are documented in docs/AGENT_HARNESS.md; every rule has cases in tests/guard.test.mjs.
 */
import path from 'node:path';
import { cmdName, parse, unwrap } from './shell.mjs';
import { secretPathsIn, isHarnessPath } from './secrets.mjs';
import { git } from './git.mjs';
import { canon } from './io.mjs';
import { prodRules } from './guard-prod.mjs';

export const deny = (rule, reason) => ({ decision: 'deny', rule, reason });
export const ask = (rule, reason) => ({ decision: 'ask', rule, reason });

const SAFE_NAMERS = new Set(['ls', 'dir', 'stat', 'test', '[', '[[', 'wc', 'file', 'du', 'echo', 'printf', 'write-output', 'write-host', 'test-path', 'get-item', 'gi', 'get-childitem', 'gci', 'tree', 'basename', 'dirname', 'realpath', 'readlink', 'cd', 'set-location', 'sl', 'pushd']);
const GREP_LIKE = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'findstr', 'select-string', 'sls']);
const PROGRAM_FIRST = new Set(['sed', 'awk', 'gawk', 'mawk', 'perl', 'jq']);
const PRINTERS = new Set(['echo', 'printf', 'write-output', 'write-host', 'write-information', 'write-verbose', 'print']);
const COMMIT_VALUE_LONG = new Set(['--message', '--file', '--author', '--date', '--template', '--reuse-message', '--reedit-message', '--fixup', '--squash', '--trailer', '--cleanup']);
const SECRET_VAR_RE = /^(?=[A-Za-z0-9_]*[A-Za-z])[A-Za-z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|PASSPHRASE|API_?KEY|ACCESS_?KEY|ACCOUNT_?KEY|PRIVATE_?KEY|CONN(?:ECTION)?_?STR(?:ING)?|DATABASE_URL|DB_URL|CREDENTIALS?|_SAS|_KEY|_PAT)[A-Za-z0-9_]*$/i;

export function isSecretVar(name) {
  return SECRET_VAR_RE.test(name) && !/^NEXT_PUBLIC_/i.test(name);
}

/** Drop the pattern argument of grep-like tools: it is a regex, not a file. */
function dropGrepPattern(name, args) {
  const rest = [];
  let patternGiven = false;
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (['-e', '--regexp', '-f', '--file', '-pattern'].includes(a.toLowerCase())) { patternGiven = true; k++; continue; }
    if (/^--regexp=|^-e./.test(a)) { patternGiven = true; continue; }
    rest.push(a);
  }
  if (patternGiven) return rest;
  const k = rest.findIndex((a) => !a.startsWith('-') && !(name === 'findstr' && a.startsWith('/')));
  return k < 0 ? rest : rest.filter((_, j) => j !== k);
}

function dropFirstProgram(args) {
  if (args.some((a) => a === '-e' || a === '-f' || a === '--expression')) return args;
  const k = args.findIndex((a) => !a.startsWith('-'));
  return k < 0 ? args : args.filter((_, j) => j !== k);
}

function dropValues(args, shortValue, longValue) {
  const out = [];
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (longValue.has(a)) { k++; continue; }
    if (/^--[\w-]+=/.test(a) && longValue.has(a.split('=')[0])) continue;
    if (/^-[A-Za-z]+$/.test(a)) {
      const letters = a.slice(1);
      const p = [...letters].findIndex((ch) => shortValue.includes(ch));
      if (p >= 0 && p === letters.length - 1) k++;
      continue;
    }
    out.push(a);
  }
  return out;
}

/** True when a short-flag cluster (-anm …) holds `letter` before any value-taking flag. */
export function hasShortFlag(args, letter, shortValue, longValue = new Set()) {
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (a === '--') break;
    if (a.startsWith('--')) { if (longValue.has(a)) k++; continue; }
    if (!/^-[A-Za-z]/.test(a)) continue;
    const letters = a.slice(1);
    for (let p = 0; p < letters.length; p++) {
      if (letters[p] === letter) return true;
      if (shortValue.includes(letters[p])) { if (p === letters.length - 1) k++; break; }
    }
  }
  return false;
}

function parseGit(args, cwd) {
  const configs = [];
  let dir = cwd;
  let k = 0;
  for (; k < args.length; k++) {
    const a = args[k];
    if (a === '-C') { dir = path.resolve(dir, args[++k] ?? '.'); continue; }
    if (a === '-c') { configs.push((args[++k] ?? '').split('=')[0]); continue; }
    if (a.startsWith('--config-env=')) { configs.push(a.slice(13).split('=')[0]); continue; }
    if (a === '--config-env') { configs.push((args[++k] ?? '').split('=')[0]); continue; }
    if (/^--(?:git-dir|work-tree|namespace|exec-path)$/.test(a)) { k++; continue; }
    if (a.startsWith('-')) continue;
    break;
  }
  return { sub: (args[k] ?? '').toLowerCase(), subArgs: args.slice(k + 1), configs, cwd: dir };
}

function ruleSecretFiles(c) {
  let words = c.args;
  if (GREP_LIKE.has(c.name) || (c.git && c.git.sub === 'grep')) words = dropGrepPattern(c.name, c.git ? c.git.subArgs : c.args);
  else if (PROGRAM_FIRST.has(c.name)) words = dropFirstProgram(c.args);
  else if (c.git && c.git.sub === 'commit') words = dropValues(c.git.subArgs, ['m', 'F', 'C', 'c', 't'], COMMIT_VALUE_LONG);
  else if (c.git && c.git.sub === 'tag') words = dropValues(c.git.subArgs, ['m', 'F'], new Set(['--message', '--file']));
  const redirected = c.redirects.find((r) => secretPathsIn(r.target).length);
  if (redirected) return deny('S1', `writes a secret file (${redirected.target}) through a redirect — only the owner edits secrets.`);
  const named = words.flatMap((w) => secretPathsIn(w));
  if (!named.length) return null;
  const safe = c.git
    ? ['check-ignore', 'ls-files', 'status'].includes(c.git.sub)
    : c.name === 'find'
      ? !c.args.some((a) => /^-(?:exec|execdir|ok|okdir|delete|fprint\w*|fls)$/.test(a))
      : SAFE_NAMERS.has(c.name);
  if (safe) return null;
  return deny('S1', `reads or touches a secret file (${named[0]}). Secrets stay out of the conversation: ask the owner to check or change the value, or read the variable NAMES from the matching .env.example.`);
}

function ruleRecursiveGrep(c, ctx) {
  if (!['grep', 'egrep', 'fgrep', 'findstr'].includes(c.name)) return null;
  const a = c.args;
  const recursive = c.name === 'findstr'
    ? a.some((x) => /^\/s$/i.test(x))
    : a.some((x) => x === '--recursive' || x === '--dereference-recursive' || x === '--directories=recurse' || /^-[a-zA-Z]*[rR][a-zA-Z]*$/.test(x));
  if (!recursive) return null;
  if (a.some((x) => /^--(?:include|exclude)(?:-from)?=/.test(x) || x === '--include' || x === '--exclude')) return null;
  const files = dropGrepPattern(c.name, a).filter((x) => !x.startsWith('-') && !(c.name === 'findstr' && x.startsWith('/')));
  const broad = (f) =>
    /^(?:\.|\.\/|\.\.|\.\.\/|\*|\.\/\*|backend\/?|frontend\/?|~\/?|[a-z]:[\\/]?)$/i.test(f) ||
    canon(path.resolve(ctx.cwd, f)) === canon(ctx.projectDir);
  if (files.length && !files.some(broad)) return null;
  return ask('S1', "recursive grep also reads the gitignored .env files and would print their secret values — use the Grep tool or rg (both skip gitignored files), or add --exclude='.env*'.");
}

function varRefs(word) {
  const out = [];
  for (const m of word.matchAll(/\$\{?(?:env:)?([A-Za-z_][A-Za-z0-9_]*)\}?/gi)) out.push(m[1]);
  for (const m of word.matchAll(/%([A-Za-z_][A-Za-z0-9_]*)%/g)) out.push(m[1]);
  return out;
}

function ruleEnvDump(c, original) {
  const n = c.name;
  const a = c.args;
  const all = 'prints the environment, where API keys live. Check one variable without printing it: test -n "$NAME" && echo set.';
  if (original.wrappedBy === 'env' && c.argv.length === 0) return deny('S2', all);
  if (n === 'printenv' && (a.length === 0 || a.some(isSecretVar))) return deny('S2', all);
  if (n === 'set' && a.length === 0 && c.dialect === 'bash') return deny('S2', all);
  if (['export', 'declare', 'typeset'].includes(n) && (a.length === 0 || a.every((x) => /^-[pxr]+$/.test(x)))) return deny('S2', all);
  if (['get-childitem', 'gci', 'ls', 'dir', 'get-item', 'gi', 'get-content', 'gc', 'cat', 'type'].includes(n) &&
      a.some((x) => /^env:[\\/]?\*?$/i.test(x) || (/^env:[\\/]?([\w]+)$/i.test(x) && isSecretVar(x.replace(/^env:[\\/]?/i, ''))))) return deny('S2', all);
  const solo = c.argv.length === 1 ? c.argv[0].match(/^\$\{?env:([\w]+)\}?$/i) : null;
  if (solo && isSecretVar(solo[1])) return deny('S2', `prints the secret variable ${solo[1]}.`);
  if (PRINTERS.has(n)) {
    for (const w of a) for (const v of varRefs(w)) if (isSecretVar(v)) return deny('S2', `prints the secret variable ${v}. Check presence without printing it: test -n "$${v}" && echo set.`);
  }
  const text = c.argv.join(' ');
  if (/\[(?:System\.)?Environment\]::GetEnvironmentVariables\s*\(/i.test(text)) return deny('S2', all);
  if (/\b(?:console\.(?:log|dir|error|info|warn|table|debug)|JSON\.stringify|util\.inspect|process\.stdout\.write)\s*\(\s*(?:Object\.(?:entries|keys|values)\s*\(\s*)?process\.env\b(?!\s*(?:\.\s*\w|\[))/.test(text)) return deny('S2', all);
  if (/\bprint\s*\(\s*(?:dict\s*\(\s*)?os\.environ\s*\)?\s*\)/.test(text)) return deny('S2', all);
  const m = text.match(/\b(?:console\.\w+|print|process\.stdout\.write)\s*\([^)]*?(?:process\.env(?:\.|\[\s*['"`])|os\.environ(?:\.get\s*\(\s*|\s*\[\s*)['"]|os\.getenv\s*\(\s*['"])([A-Za-z0-9_]+)/);
  if (m && isSecretVar(m[1])) return deny('S2', `prints the secret variable ${m[1]}.`);
  return null;
}

function rulePush(c) {
  const a = c.git.subArgs;
  const cwd = c.git.cwd;
  const pos = [];
  let force = false; let del = false; let all = false; let mirror = false;
  for (let k = 0; k < a.length; k++) {
    const x = a[k];
    if (x === '--') { pos.push(...a.slice(k + 1)); break; }
    if (/^--force(?:-with-lease(?:=.*)?|-if-includes)?$/.test(x)) { force = true; continue; }
    if (x === '--mirror') { mirror = true; continue; }
    if (x === '--all' || x === '--branches') { all = true; continue; }
    if (x === '--delete') { del = true; continue; }
    if (x.startsWith('--repo=')) { pos.unshift(x.slice(7)); continue; }
    if (['-o', '--push-option', '--receive-pack', '--exec', '--repo'].includes(x)) { if (x === '--repo') pos.unshift(a[k + 1] ?? ''); k++; continue; }
    if (/^-[A-Za-z]+$/.test(x)) {
      if (x.includes('f')) force = true;
      if (x.includes('d')) del = true;
      if (x.endsWith('o')) k++;
      continue;
    }
    if (x.startsWith('-')) continue;
    pos.push(x);
  }
  const [remoteArg, ...refspecs] = pos;
  const current = git(['branch', '--show-current'], cwd) || '';
  const remote = remoteArg ?? (
    (current && git(['config', `branch.${current}.pushRemote`], cwd)) ||
    git(['config', 'remote.pushDefault'], cwd) ||
    (current && git(['config', `branch.${current}.remote`], cwd)) ||
    'origin');
  const url = /[:/@]/.test(remote) ? remote : (git(['remote', 'get-url', '--push', remote], cwd) || git(['remote', 'get-url', remote], cwd) || '');
  if (/github\.com/i.test(url) || /github\.com/i.test(remote)) {
    return deny('S3', `pushes to GitHub (${remote}). GitHub is frozen for this project — code goes to the Azure DevOps remote \`azure\` (CLAUDE.md §6), and a GitHub push can start the paid QA autofix.`);
  }
  if (force || mirror || refspecs.some((r) => r.startsWith('+'))) return deny('S4', 'force-push / mirror rewrites history on the remote. Push a new commit instead, or ask the owner.');
  if (del || refspecs.some((r) => r.startsWith(':'))) return ask('S6', 'deletes a branch on the remote.');
  if (all) return ask('S7', 'pushes every local branch at once — push one branch.');
  const upstream = (current && git(['config', `branch.${current}.merge`], cwd)) || '';
  const targets = refspecs.length
    ? refspecs.map((r) => { const dst = r.includes(':') ? r.split(':').pop() : r; return !dst || dst === 'HEAD' ? current : dst; })
    : [upstream || current];
  if (targets.some((t) => /^(?:refs\/heads\/)?(?:main|master)$/.test(t))) {
    return ask('S7', 'pushes straight to main — on azure that is the live code. Push a feature branch and open a PR (/ship) unless the owner asked for exactly this push.');
  }
  return null;
}

function ruleGit(c) {
  if (!c.git) return null;
  const { sub, subArgs, configs } = c.git;
  if (configs.some((k) => /hookspath|^include\.|^includeif\./i.test(k))) return deny('S5', 'overrides git configuration that can switch off the commit hooks (core.hooksPath / include).');
  if (c.assigns.some((x) => /^GIT_CONFIG_/i.test(x))) return deny('S5', 'sets GIT_CONFIG_* variables, which can switch off the commit hooks.');
  if (subArgs.some((x) => /^--no-ver(?:i(?:f(?:y)?)?)?$/i.test(x))) return deny('S5', '--no-verify skips the commit hooks. Fix what the hook reports instead.');
  if (sub === 'commit' && hasShortFlag(subArgs, 'n', ['m', 'F', 'C', 'c', 't'], COMMIT_VALUE_LONG)) return deny('S5', '`git commit -n` skips the commit hooks. Fix what the hook reports instead.');
  if (sub === 'push') return rulePush(c);
  const lose = (what) => ask('S6', `${what} — the working tree may hold the owner's or another session's uncommitted changes.`);
  if (sub === 'config' && subArgs.some((x) => /^core\.hookspath$/i.test(x)) && !subArgs.some((x) => /^(?:--get|--get-all|--list|-l|--show-origin)$/.test(x)) &&
      (subArgs.filter((x) => !x.startsWith('-')).length >= 2 || subArgs.some((x) => x.startsWith('--unset')))) return ask('S5', 'changes where git looks for hooks (core.hooksPath).');
  if (sub === 'reset' && subArgs.some((x) => x === '--hard' || x === '--merge')) return lose('git reset --hard discards uncommitted work');
  if (sub === 'checkout' && subArgs.some((x) => x === '--' || x === '.' || x === '-f' || x === '--force')) return lose('git checkout over files discards their uncommitted changes');
  if (sub === 'restore' && !(subArgs.some((x) => x === '--staged' || x === '-S') && !subArgs.some((x) => x === '--worktree' || x === '-W'))) return lose('git restore discards uncommitted changes');
  if (sub === 'clean' && subArgs.some((x) => x === '--force' || /^-[a-zA-Z]*f/.test(x)) && !subArgs.some((x) => x === '-n' || x === '--dry-run')) return lose('git clean deletes untracked files');
  if (sub === 'stash' && ['drop', 'clear'].includes(subArgs[0])) return lose('dropping a stash loses saved work');
  if (sub === 'branch' && subArgs.some((x) => /^-[a-zA-Z]*D/.test(x) || (x === '--force' && subArgs.includes('--delete')))) return lose('git branch -D deletes a branch even when it is not merged');
  if (sub === 'worktree' && subArgs[0] === 'remove' && subArgs.some((x) => x === '-f' || x === '--force')) return lose('removing a worktree with --force deletes its uncommitted work');
  if (['filter-branch', 'filter-repo', 'replace'].includes(sub)) return ask('S6', 'rewrites git history.');
  if ((sub === 'update-ref' && subArgs.includes('-d')) || (sub === 'reflog' && subArgs[0] === 'expire') || (sub === 'gc' && subArgs.some((x) => x.startsWith('--prune')))) return ask('S6', 'deletes git history or references.');
  return null;
}

function ruleDangerousDelete(c, ctx) {
  let recursive = false;
  let targets = [];
  if (c.name === 'rm') {
    recursive = c.args.some((x) => x === '--recursive' || /^-[a-zA-Z]*[rR]/.test(x));
    targets = c.args.filter((x) => !x.startsWith('-'));
  } else if (['remove-item', 'ri', 'del', 'erase', 'rd', 'rmdir'].includes(c.name)) {
    recursive = c.name === 'rd' || c.name === 'rmdir' || c.args.some((x) => /^-r(?:e(?:c(?:u(?:r(?:s(?:e)?)?)?)?)?)?$/i.test(x) || /^\/s$/i.test(x));
    targets = c.args.filter((x) => !/^[-/]/.test(x) || /^[A-Za-z]:/.test(x));
  } else return null;
  if (!recursive) return null;
  const root = canon(ctx.projectDir);
  const bad = targets.find((t) => {
    const s = t.replace(/[\\/]+$/, '').replace(/\\/g, '/');
    if (s === '' || /^(?:\.|\.\/\*|\*|\.\.|~|~\/\*|\$HOME|\$\{HOME\}|\$env:USERPROFILE|[A-Za-z]:|\/|\/\*|\.git)$/i.test(s)) return true;
    const abs = canon(path.resolve(ctx.cwd, t));
    return abs === root || abs === `${root}/.git`;
  });
  return bad ? deny('S6', `recursive delete of ${bad} — that is the project, the repository, a drive or the home folder.`) : null;
}

function rulePackageManager(c) {
  const p = c.args.filter((x) => !x.startsWith('-')).map((x) => x.toLowerCase());
  const npmWrites = ['install', 'i', 'in', 'ins', 'inst', 'insta', 'instal', 'isnt', 'isnta', 'isntal', 'add', 'ci', 'clean-install', 'uninstall', 'un', 'unlink', 'remove', 'rm', 'r', 'update', 'up', 'upgrade', 'udpate', 'dedupe', 'ddp', 'prune', 'link', 'ln'];
  const why = 'this repository uses pnpm (a pnpm-lock.yaml per workspace, node-linker=hoisted); npm/yarn would write a foreign lockfile and reshuffle node_modules. Use pnpm in that workspace (pnpm add / pnpm install).';
  if (c.name === 'npm' && (npmWrites.includes(p[0]) || (p[0] === 'audit' && p[1] === 'fix'))) return ask('S8', why);
  if (c.name === 'yarn' && (p.length === 0 || ['add', 'install', 'remove', 'upgrade', 'up', 'dedupe'].includes(p[0]))) return ask('S8', why);
  return null;
}

function ruleSystem(c) {
  const l = c.args.map((x) => x.toLowerCase());
  if (['shutdown', 'stop-computer', 'restart-computer', 'logoff', 'poweroff', 'reboot', 'halt'].includes(c.name)) {
    if (c.name === 'shutdown' && l.some((x) => x === '/a' || x === '-a' || x === '-c')) return null; // aborting a pending shutdown is fine
    return deny('S9', "shuts down or restarts the owner's computer — never do this (standing rule); tell the owner instead.");
  }
  if (c.name === 'kill' && l.includes('-1')) return deny('S9', 'kill -1 ends every process of the user.');
  const apps = "kills processes by name — that can close the owner's apps. Kill the specific PID you started instead.";
  if (c.name === 'taskkill' && (l.includes('/im') || (l.includes('/f') && !l.includes('/pid')))) return ask('S9', apps);
  if (['stop-process', 'spps'].includes(c.name) && l.some((x) => /^-n(?:a(?:m(?:e)?)?)?$/.test(x))) return ask('S9', apps);
  if (['pkill', 'killall'].includes(c.name)) return ask('S9', apps);
  if (['stop-service', 'spsv', 'restart-service'].includes(c.name) || (['net', 'sc'].includes(c.name) && ['stop', 'pause'].includes(l[0])) ||
      (c.name === 'wsl' && l.some((x) => ['--shutdown', '--terminate', '-t'].includes(x)))) return ask('S9', 'stops a system service or WSL — the owner decides.');
  return null;
}

const WRITE_VERBS = new Set(['rm', 'mv', 'cp', 'tee', 'sed', 'perl', 'truncate', 'chmod', 'chown', 'ln', 'install', 'dd', 'unlink', 'set-content', 'sc', 'add-content', 'ac', 'out-file', 'remove-item', 'ri', 'del', 'erase', 'move-item', 'mi', 'move', 'copy-item', 'cpi', 'copy', 'new-item', 'ni', 'rename-item', 'rni', 'ren', 'clear-content', 'clc', 'rmdir', 'rd']);

function ruleHarness(c) {
  let hit = c.redirects.some((r) => r.op.includes('>') && isHarnessPath(r.target));
  if (!hit && WRITE_VERBS.has(c.name)) {
    const pos = c.args.filter((x) => !x.startsWith('-'));
    if ((c.name === 'sed' || c.name === 'perl') && !c.args.some((x) => /^-[a-zA-Z]*i/.test(x) || x.startsWith('--in-place'))) hit = false;
    else if (['cp', 'copy', 'copy-item', 'cpi'].includes(c.name)) hit = isHarnessPath(pos[pos.length - 1] ?? '');
    else hit = c.args.some((x) => isHarnessPath(x));
  }
  if (!hit && c.git && ['rm', 'mv'].includes(c.git.sub)) hit = c.git.subArgs.some((x) => isHarnessPath(x));
  return hit ? ask('S10', 'changes the agent harness (hooks, settings, agents, skills, rules, CLAUDE.md, REVIEW.md, .githooks) — the owner decides harness changes.') : null;
}

const RULES = [ruleSecretFiles, ruleRecursiveGrep, ruleEnvDump, ruleGit, ruleDangerousDelete, rulePackageManager, ruleSystem, ruleHarness, prodRules];

/** Judge a whole Bash/PowerShell command line. Returns the strongest finding, or null to let it run. */
export function checkShell(text, dialect, ctx) {
  const findings = [];
  let cwd = ctx.cwd;
  for (const simple of parse(text, dialect)) {
    const original = unwrap(simple.argv);
    if (!original.argv.length) {
      if (original.wrappedBy === 'env') findings.push(deny('S2', 'prints every environment variable, API keys included.'));
      continue;
    }
    const name = cmdName(original.argv[0]);
    if (name === '__undecodable_encoded_command__' || name === '__too_deeply_nested__') {
      findings.push(deny('S0', 'the command hides its real text (encoded or nested too deep), so the guard cannot read it — write it out plainly.'));
      continue;
    }
    const args = original.argv.slice(1);
    const c = { name, argv: original.argv, args, assigns: original.assigns, redirects: simple.redirects, dialect: simple.dialect, git: null };
    if (name === 'git') c.git = parseGit(args, cwd);
    for (const rule of RULES) {
      const f = rule(c, { ...ctx, cwd }, original);
      if (f) findings.push(f);
    }
    if (['cd', 'set-location', 'sl', 'pushd'].includes(name) && args[0] && !args[0].startsWith('-')) cwd = path.resolve(cwd, args[0]);
  }
  return findings.find((f) => f.decision === 'deny') ?? findings.find((f) => f.decision === 'ask') ?? null;
}
