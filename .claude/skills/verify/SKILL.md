---
name: verify
description: Run CDC's verification for what changed — tsc per workspace, related Backend jest tests, locale parity, JSON syntax, optionally the Next build — and report the real results to the owner in Georgian. Use before saying any code change is done or works, before /ship, and whenever the owner asks "did you check it?".
argument-hint: "[full]   (full = also next build + the whole Backend jest suite)"
---

# /verify — prove it, don't promise it

1. **What changed**: `git status --porcelain` and
   `git diff --name-only $(git merge-base HEAD azure/main)` (if azure/main is missing: `HEAD~1`).
2. **Run what covers it** (from the repo root), keep each exit code:
   | changed | command |
   |---|---|
   | `Backend/**/*.ts` | `cd Backend && npx tsc --noEmit -p tsconfig.json` then `npx jest --findRelatedTests <files> --passWithNoTests` |
   | `Frontend/**/*.ts(x)` | `cd Frontend && npx tsc --noEmit -p tsconfig.json` |
   | `Frontend/public/locales/**` | `cd Frontend && node scripts/check-locale-parity.js` |
   | any `.json` | `node .claude/hooks/stop-verify.mjs --files <files>` |
   | `Backend/prisma/schema.prisma` | `cd Backend && npx prisma validate && npx prisma generate` |
   | pages, `next.config.*`, `package.json`, or `full` | `cd Frontend && npx next build` |
   | `full` | `cd Backend && npm test && npm run build` |
   A jest DB-connection error means the local test database is down — report it as not verified.
   On Windows a locked `.next` folder is environmental: close the dev server, retry once.
3. **Money, auth, uploads or AI touched?** Launch the `verifier` subagent with your claims, and the
   matching critic lens (`critic-correctness`, `critic-security`) on the diff. Fix CRITICAL/HIGH
   findings (two rounds at most, then tell the owner what is still open).
4. **Report in Georgian**, one line per check: ✅ / ❌ / ⏭ (skipped, with why) and the command.
   For a failure: what broke in plain words, the first errors, and the plan. Say plainly what was
   *not* verified (e.g. "UI not opened in a browser", "production not tested"). Never write
   "works" without output that shows it.
