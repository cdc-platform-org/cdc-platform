---
name: ship
description: Publish finished, verified work to Azure DevOps — make sure it sits on a feature branch (never main), stage only this session's files, commit, push the branch to the `azure` remote and hand the owner the pull-request link. Use after /verify passes, or when the owner says to save, commit, upload or push. Never deploys and never pushes to GitHub.
argument-hint: "[branch-name]"
---

# /ship — feature branch → azure → PR link

1. **Branch.** `git branch --show-current`. On `main`/`master` or detached: create a branch that keeps
   the working tree — `git switch -c <type>/<slug>` (`feat/`, `fix/`, `chore/`; the owner's name if
   given). Its base must be current `azure/main` (`git fetch azure`; if the branch was cut from a stale
   local main, say so instead of guessing).
2. **Stage only your files.** `git status --porcelain`; `git add <paths you changed in this session>`.
   Never `git add -A` / `git add .` — the tree may hold the owner's or another session's work. Never
   stage `.env*` or `.claude/settings.local.json` (the pre-commit scan stops them anyway).
3. **Verified?** If /verify has not run since the last edit, run it now. Do not ship red checks.
4. **Commit** with a conventional message (`feat(scope): …`, `fix(scope): …`): a subject line, then
   what changed and why; end with the Co-Authored-By trailer your instructions specify. Hooks run —
   if the pre-commit scan stops the commit, fix the cause (never `--no-verify`).
5. **Push** `git push -u azure <branch>` — never `origin` or `fork` (GitHub is frozen; the guard
   refuses it) and never straight to `main`.
6. **Hand over** in Georgian: branch, commit hash, what was verified and what was not, whether it
   contains a Prisma migration, and the PR link:
   `https://dev.azure.com/iakodigital/cdc-platform/_git/cdc-platform/pullrequestcreate?sourceRef=<branch>&targetRef=main`
   Merging and deploying (`scripts/deploy-prod.ps1`) are the owner's decisions.
