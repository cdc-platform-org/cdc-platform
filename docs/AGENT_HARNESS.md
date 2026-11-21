# Agent harness — how Claude Code is kept safe and honest in this repo

> **მოკლედ მფლობელისთვის.** CLAUDE.md-ის წესები თხოვნაა — Claude-ს შეიძლება დაავიწყდეს. ეს „აღკაზმულობა" (harness) კი
> ავტომატურად მუშაობს: **guard** Claude-ის ყოველ ბრძანებას შესრულებამდე ამოწმებს (საიდუმლოს წაკითხვას, GitHub-ზე
> ატვირთვას, force push-ს უარს ეუბნება; deploy-ზე, main-ზე push-სა და პროდაქშენზე ჩაწერაზე შენ გეკითხება);
> **STOP-VERIFY** პასუხის დასრულებამდე Claude-ის შეცვლილ ფაილებს TypeScript-ითა და JSON-ის შემოწმებით ამოწმებს;
> **სესიის ბრიფი** ყოველ დაწყებაზე ეუბნება Claude-ს, სად დგას რეპო; **pre-commit** ყოველ commit-ში გასაღებებს ეძებს.
> შემმოწმებელი აგენტები და `/verify`, `/ship`, `/reflect` ბრძანებები ხარისხს ამოწმებენ.

Instructions are requests; hooks are enforced. Everything here is plain Node (no install step) and
is exercised by a drill of ~200 cases: `node --test ".claude/hooks/tests/*.test.mjs"`.

## Components

| What | File | When it runs | Effect |
|---|---|---|---|
| Guard | `.claude/hooks/guard.mjs` (+ `lib/guard-shell.mjs`, `lib/guard-prod.mjs`, `lib/guard-edit.mjs`) | PreToolUse: Bash, PowerShell, Edit, Write, MultiEdit, NotebookEdit | `deny` or `ask` with a reason Claude sees; silent otherwise (never auto-approves). `onFailure: block` — a crashed guard blocks the call |
| Edit tracker | `.claude/hooks/track-edits.mjs` | PostToolUse: Edit, Write, MultiEdit, NotebookEdit | records the files THIS session changed |
| Stop verify | `.claude/hooks/stop-verify.mjs` (+ `lib/verify.mjs`) | Stop | JSON syntax, locale parity, `tsc --noEmit` per TS project for the session's files; exit 2 sends the problems back to Claude |
| Session brief | `.claude/hooks/session-brief.mjs` | SessionStart: startup, resume, clear, compact | branch vs azure/main, unpushed/uncommitted work, unmerged branches, worktrees (~1 KB of context) |
| Pre-commit scan | `.githooks/pre-commit` → `.githooks/secret-scan.mjs` | `git commit` (once enabled, see below) | stops staged secret files, credentials on added lines, broken JSON |
| Permission rules | `.claude/settings.json` | every tool call | deny reading/editing `.env*`, keys, `~/.ssh`, `~/.aws`, `~/.azure`; deny force-push/GitHub push/`--no-verify` prefixes |
| Reviewers | `.claude/agents/*.md` | on request | `verifier` (haiku), `critic-correctness` / `critic-security` (opus), `critic-quality` / `refuter` (sonnet) |
| Context rules | `.claude/rules/*.md` | when Claude reads/edits matching files | payments & pricing, AI calls, Prisma, backend routes, translations |
| Skills | `.claude/skills/{verify,ship,reflect}` | `/verify`, `/ship`, `/reflect` (or Claude decides) | verification report · feature branch → azure → PR link · harness improvement proposals |
| Review contract | `REVIEW.md` | every review | severity scale, CDC domain invariants, finding format |

## Guard rules

| Id | Decision | Trigger |
|---|---|---|
| S0 | deny | the command hides its text (undecodable `-EncodedCommand`, nesting too deep) |
| S1 | deny / ask | reading, copying, staging or redirecting into a secret file (`.env*` except `.example/.sample/.template`, keys, `~/.ssh` …); recursive `grep` over the repo (it reads gitignored `.env`) → ask |
| S2 | deny / ask | printing the environment or a secret-named variable (`env`, `printenv`, `echo $X_KEY`, `console.log(process.env)` …); cloud commands that print secrets (`az … appsettings list`, `keys list`, `get-access-token`) → ask |
| S3 | deny / ask | `git push` to a GitHub remote (resolved through `git remote get-url`) → deny; mutating `gh` commands → ask |
| S4 | deny | force-push, `+refspec`, `--mirror` |
| S5 | deny / ask | `--no-verify`, `git commit -n`, `-c core.hooksPath`, `GIT_CONFIG_*` → deny; `git config core.hooksPath …` → ask |
| S6 | ask / deny | discarding work: `reset --hard`, `checkout -- …`, `restore`, `clean -f`, `stash drop`, `branch -D`, `worktree remove --force`, remote branch delete → ask; recursive delete of the project, `.git`, a drive or home → deny |
| S7 | ask | `scripts/deploy-prod.ps1`, `az acr build`, `az webapp restart/deploy/sitecontainers/config … set`, Postgres/storage/keyvault changes, `vercel --prod`/`env`/`promote`, `prisma migrate deploy`/`db push`, `psql` to a non-local host, POST/PUT/PATCH/DELETE to `*.azurewebsites.net` or `cdc.org.ge`, push to `main`, `db:seed` |
| S8 | ask | `npm install`/`ci`/`update`…, `yarn add` — this repo uses pnpm |
| S9 | deny / ask | shutdown/restart of the PC → deny; killing apps by name, stopping services or WSL → ask |
| S10 | ask | shell writes to the harness (`.claude/settings*.json`, `.claude/{hooks,agents,skills,rules}`, `.githooks`, `CLAUDE.md`, `REVIEW.md`, `.mcp.json`) |
| E1 | deny | Edit/Write of a secret file |
| E2 | deny | new text contains a live-looking credential (patterns in `lib/secrets.mjs`; value masked in the reason) |
| E3 | ask | Edit/Write of a harness file (same list as S10) |
| E4 | deny | hand-editing a lockfile |
| E5 | ask | editing an existing Prisma migration or `migration_lock.toml` |
| X1 / X2 | block | unreadable payload / guard crash — fails closed |

The shell reader (`lib/shell.mjs`) splits commands the way the shell runs them: quotes, `;` `&&` `||`
`|`, comments, `$(…)`, backticks, heredocs (data for most commands, code for shells and
interpreters), `bash -c`, `pwsh -Command`/`-EncodedCommand`, `cmd /c`, `eval`, `find -exec`, and
wrappers such as `env`, `sudo`, `xargs`, `timeout`.

## Everyday operations

- **Run the drill** (after any change under `.claude/hooks/` or `.githooks/`):
  `node --test ".claude/hooks/tests/*.test.mjs"`. In a worktree without `node_modules`, point the tsc
  cases at an installed TypeScript: `CDC_TEST_TYPESCRIPT_DIR=<repo>/Backend/node_modules/typescript`.
  Every new rule gets a blocking case **and** an allowed neighbour case.
- **Enable the pre-commit scan** once per clone: `git config core.hooksPath .githooks`
  (undo: `git config --unset core.hooksPath`). It runs for every worktree of the clone whose branch
  contains `.githooks/`.
- **Check a file by hand**: `node .claude/hooks/stop-verify.mjs --files <file> …`
- **Hook state** lives outside the repo in `~/.claude/cdc-hook-state/` (edited-file lists, Stop-hook
  verdicts, `audit.log` with rule ids only — never command text); files older than 14 days are pruned.
- **Turning a hook off** is the owner's call: `/hooks` in Claude Code, or edit `.claude/settings.json`
  (the guard asks before any harness edit).

## Honest limits

- A speed bump with an audit trail, not a sandbox: a program Claude runs can still read `.env`
  itself (e.g. dotenv inside a script), and a value passed through an unquoted variable is not
  resolved. The pre-commit scan and code review are the next layers; native Windows has no Claude
  Code sandbox (WSL2 does).
- The Stop hook sees files changed through Edit/Write; files changed by shell commands are not tracked.
- On a branch created before this harness, `.claude/hooks/` does not exist and the hook commands exit
  quietly — the protection returns when the branch is rebased on current `azure/main`.
- Errors in files another session is editing (dirty in git, untouched by this session) are not blamed
  on this session; errors in untouched clean files are (they are fallout of the session's edits).

## Origin and roadmap

Adapted from [agent-foundation-kit](https://github.com/tornikebolokadze1-cyber/agent-foundation-kit)
(MIT; see `.claude/THIRD_PARTY_NOTICES.md`): guard, Stop gate, working-memory brief, lens critics,
refuter, review contract and the drill idea. Left out on purpose: the intent → spec → plan stage
machine with `/approve`, the Obsidian knowledge graph, auto-summarised session episodes and the
maker–checker orchestration — they fit a new single-track project, not a live product with dozens of
parallel branches (an in-repo state file would conflict on every branch).

Next candidates (owner decides):
1. **Output sentinel** — a PostToolUse hook that replaces credentials in command output with
   `[REDACTED]` before Claude sees them (`updatedToolOutput`).
2. **Status line** — model, context %, compaction count, prompt-cache warm/cold.
3. **Lessons in the repo** — the durable lessons from the machine-local memory, so cloud sessions and
   other machines see them.
4. **CI on Azure DevOps** — an `azure-pipelines.yml` PR check (tsc, jest, build, this drill); the old
   GitHub Actions no longer run.
5. **Cost and audit report** — what agents did and spent per session, from Claude Code's transcripts.
