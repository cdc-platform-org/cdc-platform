# REVIEW.md — review contract for the CDC platform

> **მფლობელისთვის:** ეს ფაილი შემმოწმებლებისთვისაა — `.claude/agents/`-ის subagent-ებისთვის, `/code-review`-სთვის და ადამიანისთვის: რას ვამოწმებთ, რამდენად მძიმეა შეცდომა და რა ფორმით იწერება დასკვნა. ინგლისურადაა, რადგან მოდელებისთვის ასე უფრო ზუსტია.

Machine checks come first: a review never overrides a failing check (`tsc --noEmit`, jest,
`check-locale-parity`, build, the Stop hook, the pre-commit scan). A finding counts only when it is
**located** (file:line) and **evidenced** (a quote of the cited line, or command output a third party
can re-run).

## Severity — only CRITICAL and HIGH block

| Severity | Meaning | Blocks |
|---|---|---|
| CRITICAL | breaks a domain invariant below, loses or corrupts money or data, or is exploitable | yes |
| HIGH | fails a requirement, breaks the build or tests, gives users a wrong answer | yes |
| MEDIUM | maintainability, coverage or scope gap | no |
| LOW | naming, comments, wording | no |

Two fix rounds at most. A blocking finding that survives them is reported to the owner as
**UNVERIFIED** — never a third silent round, never rounded up to "done".

## Domain invariants (CRITICAL when broken)

1. **Money is `Int` minor units** (tetri/cents) end to end — never `Float`, never an amount sent by the
   client. Prices come from the pricing services; commission (20 %) is deterministic integer math.
2. **Payments are fulfilled only by verified gateway state** (BOG callback/status, Stripe signed
   webhook, reconciliation) through the shared completion functions; fulfillment is idempotent and
   seat/promo claims are atomic with the payment row. Production smoke tests never submit a payment.
3. **Paid content is private** — sold files only through private Blob storage and a short-lived SAS
   after a COMPLETED purchase; no public URL for anything sold.
4. **Authorization on every route** — `requireAdminRole`/`requireRole` on `/api/admin*`; ownership
   checks on user resources (no IDOR); step-up auth where neighbouring sensitive actions use it.
5. **AI through one choke point** — `aiAgentService.callTextModel()`. User and third-party text is
   fenced as data (prompt injection must not change tools, recipients, prices or permissions); model
   output is untrusted; a model drafts, deterministic code decides money, access, grades of record
   and publishing.
6. **Secrets** never in code, logs, error responses, prompts or commits; configuration via environment
   variables only.
7. **Database** — Prisma migrations are additive and never edited once created; one PrismaClient
   (`src/lib/prisma.ts`); a schema change ships with its migration and the owner's deploy approval.
8. **Translations** — user-visible text lives in `Frontend/public/locales/<lang>/<ns>.json` for every
   locale folder (ka default); `check-locale-parity` passes; Georgian copy is grammatical.
9. **Release** — code reaches `azure/main` through a PR; production deploys only via
   `scripts/deploy-prod.ps1` with the owner's explicit OK; nothing goes to GitHub.

## What to check

1. **Correctness** against the task or acceptance criteria; nothing outside the scope changed.
2. **Tests would fail if the behaviour were wrong** — a test that passes on broken code is HIGH when
   it guards a requirement or an invariant.
3. **The invariants above.**
4. **Security** — input validated at the boundary (Zod schemas in `Backend/src/schemas/`); no raw SQL
   built from input; no `dangerouslySetInnerHTML` with user or model text; no SSRF from user-supplied
   URLs; uploads confined to their container/path.
5. **Conventions** (CLAUDE.md §6, `docs/ARCHITECTURE.md` §5) — thin routes, header comment, files
   under ~400 lines, new UI under `Frontend/src/`.
6. **Deterministic-First / Minimal-AI** (`docs/DETERMINISTIC_FIRST.md`) — a new or widened AI call
   without the "AI cost" block, a model deciding what code can decide (scores, gates, closed-answer
   grading, sorting, template text), or per-learner generation of shareable material is MEDIUM; HIGH
   when the call is unbounded (no per-user cap, no global budget, whole documents or full history as
   context) or reachable without sign-in.

## Output format (every reviewer)

```
FINDING <n>
severity: critical | high | medium | low
where: <file:line>
claim: <what is wrong, one sentence>
evidence: <a quote of the cited line in backticks, then output or reasoning a third party can check>
fix: <smallest change that resolves it>

UNRESOLVED <n>
where: <file:line>
missing: <the one fact that would decide it>
who: <the person, file or command that can show it>

VERDICT: approve | changes-requested | blocked
```

The lens critics in `.claude/agents/` use their own compact row format; the rules above still apply.
