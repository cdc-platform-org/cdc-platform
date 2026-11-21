# CI on Azure DevOps

> **მფლობელისთვის — ერთჯერადი ჩართვა (≈5 წუთი).** GitHub-ის ძველი შემოწმებები Azure-ზე აღარ ეშვება, ამიტომ ახლა
> PR-ს არავინ ამოწმებს. ეს pipeline ყოველ PR-ზე და ყოველ `main`-ზე ავტომატურად გაუშვებს Backend-ისა და Frontend-ის
> ტესტებს, ტიპების შემოწმებას და build-ს.
> 1. Azure DevOps → **Pipelines → New pipeline → Azure Repos Git → cdc-platform → Existing Azure Pipelines YAML file**
>    → Branch `main`, Path `/azure-pipelines.yml` → **Run**.
> 2. თუ პირველი გაშვება წერს „No hosted parallelism has been purchased or granted", ახალ ორგანიზაციას უფასო აგენტი
>    ჯერ არ აქვს: შეავსე უფასო მოთხოვნის ფორმა https://aka.ms/azpipelines-parallelism-request (პასუხი ჩვეულებრივ
>    2–3 სამუშაო დღეში მოდის), ან Organization settings → Billing-ში ჩართე 1 Microsoft-hosted parallel job.
> 3. **Repos → Branches → `main`-ის გვერდით ⋯ → Branch policies → Build validation → +** → აირჩიე ეს pipeline →
>    Trigger: Automatic · Policy requirement: **Required** · Build expiration: Immediately when main is updated → Save.
>    ამის შემდეგ PR მხოლოდ მწვანე შემოწმებით შეერთდება.

The pipeline is `azure-pipelines.yml` at the repository root. It replaces the GitHub Actions checks
(`.github/workflows/`), which no longer run since the code moved to Azure Repos.

## What runs

| Job | Steps | Notes |
|---|---|---|
| backend | pnpm install → `prisma generate` → wait for Postgres → `prisma migrate deploy` → `tsc --noEmit` → lint → `jest --ci --forceExit` → build → hook drill | Postgres 16 runs as a service container next to the job; every env value is a CI-only dummy |
| frontend | pnpm install → `tsc --noEmit` → lint → `check-locale-parity.js` → `next build` | no secrets; `NEXT_PUBLIC_*` values the build needs come from defaults in code |

Triggers: every push to `main` (`trigger:`), and every pull request through the **build-validation branch policy**
(Azure Repos ignores YAML `pr:` triggers). With one hosted parallel job the two jobs run one after the other.

## Running the same checks locally

```bash
cd Backend && npx tsc --noEmit && pnpm run lint && npx jest && pnpm run build
cd Frontend && npx tsc --noEmit && pnpm run lint && node scripts/check-locale-parity.js && pnpm run build
node --test ".claude/hooks/tests/*.test.mjs"
```
Jest uses `TEST_DATABASE_URL` (default: the local `cdc_platform_test` database, see
`Backend/src/test/setupEnv.ts`); apply migrations to it first with
`DATABASE_URL=<that url> npx prisma migrate deploy`. Never point tests at the dev or production database.

## Known behaviour

- Jest reports "did not exit one second after the test run" on several suites (an open handle that predates this
  pipeline); `--forceExit` keeps CI from waiting on it.
- Lint passes with warnings only (no errors); warnings do not fail the build.
- `iakoRateLimit.test.ts` runs Prisma interactive transactions with the default 5 s timeout; on an overloaded
  machine one can expire (P2028) and the test times out. It passed on re-run every time it was checked
  (2026-11-21) — re-run before suspecting the change under review.
