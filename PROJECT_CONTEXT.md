# CDC Platform — Project Context

Master reference for the platform's major subsystems. This complements `CLAUDE.md` (agent operating rules) rather than replacing it — this file documents *what the system does and how*, not how an agent should behave while working on it.

Stack: Express + Prisma (Backend), Next.js Pages Router + next-i18next (Frontend). Money is stored as `Int` minor units (tetri/cents) throughout — never `Float` — to avoid floating-point rounding on real currency values.

---

## Digital Rights & Copyright Protection

Three independent layers protecting Digital Store listings, added because the original upload flow stored both preview images and purchasable files on the same public, unauthenticated Bunny CDN path.

**Preview image protection** (`Backend/src/services/marketplace/productImageProtection.ts`) — runs only on `products.ts`/`adminProducts.ts`'s `/upload-image`, never on the shared `imageStorage.ts` used by avatars/course thumbnails/blog covers:
- Resizes to a 1600px longest-edge cap (`MAX_PREVIEW_DIMENSION`) — a legible preview, not a sellable-quality export.
- Tiles a diagonal, semi-transparent "CDC.ORG.GE" watermark (`sharp` SVG composite, `tile: true`) across the full frame.
- Recompresses to JPEG at quality 82. Never throws — a processing failure falls back to storing the original buffer untouched.

**Private file delivery** (`Backend/src/services/marketplace/productFileDelivery.ts` + `privateBlobStorage.ts`) — `/upload-file` now stores purchasable assets in the same private Azure Blob container `routes/upload.ts` already used for lesson videos (no anonymous reads; `DefaultAzureCredential` managed identity, no shared keys). `DigitalProduct.fileUrl` holds a `cdcblob://<blobName>` marker instead of a real URL; `GET /products/:id/download` mints a fresh 15-minute user-delegation-key-signed SAS URL from it (`DOWNLOAD_SAS_EXPIRY_MINUTES`), only after verifying a `COMPLETED` `ProductPurchase`. Pre-existing rows or an admin-pasted external URL pass through unchanged — same protection level they always had, not a regression. The marker format was chosen specifically to avoid a breaking schema/contract change: it still satisfies `z.string().url()` and every existing Frontend call site that reads `fileUrl`.

**License metadata** (`ProductLicenseType` enum: `PERSONAL_USE` / `COMMERCIAL_USE` / `EXTENDED_COMMERCIAL`) — `DigitalProduct.licenseType` defaults to the most restrictive option (`PERSONAL_USE`). Snapshotted onto `ProductPurchase.licenseType` at fulfillment time (`productSaleService.ts`'s `completeProductPurchase`, and the free `/:id/claim` path) so a later catalog edit to the license never retroactively changes what an existing buyer already purchased. Surfaced on the store product page, both submission forms, and the buyer's download view.

---

## Flexible Pricing Engine

`DigitalProduct.discountedPrice` (absolute minor-unit sale price) + `saleEndsAt`, computed at *read time* via `Backend/src/services/marketplace/productPricing.ts` — never a cron job; an expired sale reverts to `price` automatically the next time it's read. Mirrors the pre-existing `Course.discountPercent`/`discountEndDate` pattern (`coursePricing.ts`) in shape, but deliberately a separate mechanism: a Digital Store seller sets an absolute floor price, not a percentage, and only `DigitalProduct` has a per-item creator commission split.

**Validation** (`productPricing.ts`'s `validateProductDiscount`, mirrored client-side in `productService.ts` for real-time form feedback):
- Must be a genuine reduction (`discountedPrice < price`).
- **2 GEL absolute floor** (`MIN_SALE_PRICE_MINOR = 200`) — covers BOG/Stripe per-transaction processing fees, shared with Course's own discount validation (`courseSchemas.ts`'s `validateCourseDiscount`) so the floor can't drift between the two mechanisms.
- **80% maximum discount** (`MAX_DISCOUNT_PERCENT`) — specific to `DigitalProduct`; `Course` keeps its own pre-existing, independent 90% cap unchanged.

**Checkout sync**: both BOG (`routes/payments/`) and Stripe (`routes/stripePayments.ts`) product checkout now charge `getCurrentProductPrice(product)` instead of the flat original price. The platform's 20% commission (`productSaleService.ts`) applies to whatever is actually charged — a 5 GEL sale nets the creator 4 GEL, same math as full price, no special-cased discount handling downstream.

Sale badges (`-X%`) and crossed-out original pricing are rendered on the marketplace listing, the product detail page, and the admin moderation queue.

---

## Post-Login Purchase Continuity

This app's guest auth flow is an **in-place modal** (`AuthModalContext`), not a `/login` page redirect — there is no `redirect`/`next` query-parameter pattern anywhere in this stack.

`openAuthModal({ onSuccess })` accepts a callback invoked with the freshly-authenticated user once login succeeds. The Digital Store product page (`pages/store/[id].tsx`) now wires this the same way course enrollment already did (`courses/[id]/index.tsx`'s `startCheckout`/`handleEnroll`): each buy/claim action is split into a pure action (`startCheckout`/`startClaim`, no auth check inside — a self-check there would read a stale `isAuthenticated` closure captured before login) and a gated dispatcher that either calls the action directly or opens the modal with it as `onSuccess`. A guest who logs in mid-purchase now resumes straight into checkout instead of landing back on the page having to click Buy again.

---

## Multi-Vendor AI Resilience

`Backend/src/services/ai/aiAgentService.ts`'s `callTextModel()` is the single choke point every AI feature (blog drafts, product moderation, grant scouting, marketing copy, exam generation, etc.) goes through — no caller constructs its own model client.

Fallback sequence (re-checked against `aiAgentService.ts` and `utils/geminiModels.ts` on 2026-12-20):
1. Azure OpenAI GPT-4o, primary region, then the secondary region — up to 3 attempts (`MAX_ATTEMPTS`); a malformed-JSON answer is retried, a 429 moves on at once.
2. Gemini (`GEMINI_MODEL_FALLBACK_SEQUENCE`: `gemini-3.5-flash`, then `gemini-3.5-flash-lite`) — the cross-vendor rung, reached only when Azure is exhausted (or skipped for a Gemini file reference); up to 3 attempts per model on capacity errors. Inline images work on both vendors. `azureOnly` calls stop before Gemini.

Every attempt that returned an answer was billed, also one rejected afterwards as bad JSON — one more reason to prefer structured output and cached results (below).

**Cost principle — Deterministic-First / Minimal-AI** (mandatory since 2026-12-20, `docs/DETERMINISTIC_FIRST.md`): code, SQL, algorithms and stored banks decide scores, progress, mastery, gates, statuses and closed-answer grades; a model is called only for free text, unstructured questions, explanations on request and first drafts, which are stored and reused per lesson / course / language instead of being generated per learner. A PR that adds an AI call states why code cannot do it, its estimated cost, and who pays for it.

---

## Session Revocation on Password Change

Login tokens are stateless 7-day JWTs (`routes/auth/shared.ts` `signToken`). Changing the password (`PUT /api/auth/me/password`) or completing a reset (`POST /api/auth/reset-password`) writes `User.sessionsRevokedAt` in the same update as the new hash; `middleware/auth.ts` (`authenticate`, `optionalAuthenticate`) then refuses every token whose `iat` predates it (`services/account/sessionRevocation.ts`, second precision, 30 s in-process cache, fails open if the lookup errors). The device that changed the password receives a fresh token in the response, which `Frontend/src/services/authService.ts` stores, so only the other sessions end.

---

## B2B Escrow Flow

Gig proposals are gated on `User.isVerifiedGraduate` (`routes/gigs.ts`) — set either by passing the freelancer skill exam or completing a CDC course. `services/payments/escrowService.ts` applies the same `PLATFORM_COMMISSION_RATE = 0.2` (20%) split as the Digital Store's own commission constant — independently defined in each service rather than shared, since they're two separate revenue streams that happen to share a number today, not one policy.

---

## i18n Coverage

6 locales: `ka` (default), `en`, `de`, `es`, `fr`, `uk` (`next-i18next.config.js`). Verified via direct key count across every locale's JSON namespace files: **658 keys per locale**, full structural parity — every locale defines the same key set, including i18next's `{{count}}`/`_Plural` pluralization pairs (e.g. `resultsCount`/`resultsCountPlural`).

Structural parity is not the same as translation completeness: `ka` and `en` are hand-authored; `de`/`es`/`fr`/`uk` were widened from ka/en-only dict objects with an **English fallback** for newer strings, not native translations, by deliberate scope decision (real de/es/fr/uk copy for legal/payment/certificate text needs native review and was explicitly left for later). Real external constraints — the BOG payment gateway's own language, AI-generated exam/skill-test content, and DB content (blog/mentor/success-story/studio-case) stored only in ka/en — stay 2-way at their call sites rather than being force-widened.

---

## Change Log Reference

### Live training checkout, video and learner ratings

The public live-training callback form collects first name, last name and a normalized phone number. Email remains optional for older clients. A saved callback request is a lead, not a paid enrollment; the page confirms that no payment was taken. Phone retries reuse the existing lead. The existing capacity policy counts leads and non-cancelled enrollments, with pending gateway orders reserving capacity while payable.

Paid course and live-training checkout share `learningCheckoutService.ts`: target row locks serialize seat claims across BOG, Stripe, free enrollment and callback registration. Promo usage is claimed atomically with the local payment/enrollment record. A matching pending checkout is reused; a different payable checkout must reach a terminal gateway state before another is created. `learningPaymentFulfillment.ts` commits payment completion, enrollment and course instructor credit together, so failed fulfillment remains retryable and repeated callbacks do not duplicate enrollment or payouts. Gateway reconciliation uses the same completion functions.

The live-training page derives enrollment success from the API, supports promo removal, places the main video above the description and labels the trainer introduction separately. Admins can preview supported videos and clear previously saved video/trainer fields. `VideoEmbed.tsx` supports YouTube, Vimeo (including unlisted hashes) and direct video files.

Course and live-training learner ratings use separate tables from editorial course review history and store product reviews. Only enrolled participants with active accounts can submit ratings for published learning content; cancelled live-training enrollments are ineligible. Each learner has one editable 1–5-star review per item. Public summaries aggregate all reviews while the displayed list is capped at 50; the caller's own review remains editable when older than that list. Catalog summaries use grouped queries. The additive migration also makes legacy live-training lead email nullable.

Regression coverage lives in the backend learning ratings, live-training leads and learning checkout tests, plus frontend learning-flow Playwright tests. Run tests against disposable PostgreSQL databases and mock payment gateways; production smoke tests must not submit a payment.

| Capability | Key files |
|---|---|
| Preview watermarking | `Backend/src/services/marketplace/productImageProtection.ts` |
| Private file delivery | `Backend/src/services/integrations/privateBlobStorage.ts`, `productFileDelivery.ts` |
| License metadata | `ProductLicenseType` (schema), `productSaleService.ts` |
| Discount pricing | `Backend/src/services/marketplace/productPricing.ts`, `pricingRules.ts` |
| Course discount floor | `Backend/src/services/learning/coursePricing.ts`, `schemas/courseSchemas.ts` |
| Checkout price sync | `Backend/src/routes/payments/`, `stripePayments.ts` |
| Purchase continuity | `Frontend/pages/store/[id].tsx`, `src/context/AuthModalContext.tsx` |
| AI fallback chain | `Backend/src/services/ai/aiAgentService.ts` |
| Sales count | `DigitalProduct.salesCount` (schema), `productSaleService.ts`, `products.ts`'s `/:id/claim` |
