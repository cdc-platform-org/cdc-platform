/**
 * Tiny synchronous git runner for the hooks (guard push checks, session brief, stop-verify).
 * Returns trimmed stdout, or null when git fails or times out — callers treat null as "unknown".
 */
import { spawnSync } from 'node:child_process';

// Windows looks for a program in the current folder before PATH unless this is set; the current
// folder is the project, where a planted git.exe would otherwise run inside every hook.
process.env.NoDefaultCurrentDirectoryInExePath = '1';

export function git(args, cwd, { timeout = 5000 } = {}) {
  const r = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    timeout,
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' },
  });
  if (r.error || r.status !== 0) return null;
  return r.stdout.replace(/\s+$/, '');
}
