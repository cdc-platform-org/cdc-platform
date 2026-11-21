---
paths:
  - "Backend/prisma/**"
  - "Backend/src/lib/prisma.ts"
---

# Database and migrations — loaded because you are touching Prisma

- **Never edit a migration folder that already exists** (it ran in production; Prisma checksums it
  and the deploy fails). A change is a new migration: `cd Backend && npx prisma migrate dev --name <slug>`.
- Run migrations against the **local** database only. `npx prisma migrate status` names the host
  without printing secrets — it must be localhost. Production migrations run only when the owner
  deploys with `scripts/deploy-prod.ps1 -AcknowledgeStartupMigrations` (the container runs
  `prisma migrate deploy` on start).
- Migrations are **additive**: new columns nullable or with a default; no drop/rename of a live column
  without a two-step plan the owner approved; data migrations are idempotent.
- Money columns are `Int` (minor units). Adding an enum value is fine; removing one needs a plan.
- After a schema change: `npx prisma generate`, `npx tsc --noEmit`, the related jest tests — and say
  "contains a migration" in the PR description so the owner knows the deploy touches the database.
- One PrismaClient: always import `prisma` from `src/lib/prisma.ts`.
