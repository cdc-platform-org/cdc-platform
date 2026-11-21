---
paths:
  - "Backend/src/routes/**"
  - "Backend/src/middleware/**"
  - "Backend/src/schemas/**"
  - "Backend/src/server.ts"
---

# Backend routes — loaded because you are touching the HTTP layer

- **Thin routes**: parse → validate with a Zod schema from `src/schemas/` → authorize → call a service.
  Business logic and anything money-related lives in `src/services/<domain>/`.
- **Authorization** from `middleware/auth.ts`: `authenticate` (or `optionalAuthenticate`),
  `requireRole(...)`, `requireAdminRole(...)` on every `/api/admin*` route, `requireApproved` /
  `requireNotBannedOrDeleted` where neighbours use them. Resources owned by a user check ownership —
  changing an id in the URL must never reach someone else's data.
- New routers are mounted in the `server.ts` mount table; keep the URL prefix consistent with the area.
- Errors: use the existing error middleware; never return stack traces, internal ids of other users or
  secret values; log without personal data.
- Public write endpoints (auth, forms, AI) use the existing rate limiters.
- Each new endpoint gets a jest test in the style of its neighbours: unauthenticated → 401/403,
  invalid body → 400, happy path → expected shape.
