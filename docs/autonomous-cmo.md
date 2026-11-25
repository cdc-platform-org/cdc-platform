# Autonomous CMO & Sales Director

The new `Backend/src/services/cmo/` module extends the approved Studio product lifecycle. It does not edit original artwork, product files, preview URLs, the Studio generation runner, existing Social Publisher posts, or frontend components. Existing approval and manual publishing flows continue to work.

## Delivered behavior

1. Marketing assets: five JPEG slides (mockup, detail, frame/palette tip, proportion examples, CTA), a separate H.264 1080×1920 MP4 of approximately 12 seconds, JPEG Stories at 1080×1920, and JPEG Pins at 1000×1500. Bundled font outlines support Georgian on Linux without system fonts. All derivatives use the same subtle CDC Studio footer, palette and typography. The original art is untouched. JPEGs go directly to durable Bunny storage, bypassing the existing WebP optimizer required by other UI images.
2. A durable calendar for launch, video reach, education, and reminder on days 1/2/4/7. Launch schedules Facebook and Instagram carousels, Stories and a Pinterest Pin; day 2 schedules both Reels. Day 4 provides a design tip; day 7 reminds without inventing testimonials. Tasks and assets are prepared atomically per campaign. Product approval is checked again before delivery.
3. Separate GE/US/EU campaigns: Georgian copy and CDC links at 20:00 Tbilisi; English copy and an active Etsy listing at 19:00 New York/Berlin. These are configurable editorial defaults, not claims about measured audience peaks. IANA time zones handle DST. Missing/draft Etsy listings defer international campaigns. Missing Pinterest token or board skips the Pin successfully with a reason. Boards can be mapped by category and market.
4. Signed Meta webhooks capture comments and inbound DMs durably. `PRINT`, `LINK`, and `ფასი` trigger a single private reply with the product link and a configured valid promo code, then a public acknowledgement. Events must belong to the configured Page/account. DMs use the existing lead context, trusted product URLs or an exact title. Price comes from the existing pricing service. Optional AI consultation uses product facts and falls back when sizes are unspecified. No cold outbound DM campaigns. STOP/შეწყვეტა takes effect during ingestion; opted-out leads receive no further automation. Responses are limited to ten per lead per day and checked against the 7-day comment / 24-hour inbound message windows.
5. Every 48 hours, collect per-object Meta reach, interactions, saves and available link clicks, plus Etsy listing favorites/views when provided and distinct paid, uncanceled orders during the preceding 48 hours. Receipt pagination is complete before any order count is accepted; receipt/customer data is not stored. Story insights are additionally sampled hourly while live, because they expire before the 48-hour job. Missing/unsupported metrics stay `null` with an explanation. The latest snapshot per external object supplies aggregate feedback to daily trend briefs and the existing product theme context; lifetime snapshots are not added together and Etsy sales are not represented as proven social conversions.
6. CDC Studio branding is applied only to marketing derivatives, including localized Georgian/English overlays, proportion diagrams, Stories and Pins.

## Stage 1 update: per-post approval, brand kit, formats

- **Per-post approval (owner rule).** Approving a product no longer authorizes publishing. Each CmoTask that would publish is created as `PENDING_APPROVAL`, together with a mirrored `MarketingPost` DRAFT (`source = CMO`, linked by `cmo_tasks.marketingPostId`). That draft shows up in `/admin/marketing-planner`. Approving the post moves its task to `SCHEDULED`. The queue claims and publishes only tasks whose post is `APPROVED`, and it re-reads that approval right before the provider call. A rejected post marks its task `SKIPPED`; an unapproved post sends the task back to `PENDING_APPROVAL`. The approved caption (including admin edits) is the text that gets published. `POST /api/admin/cmo/campaigns/:id/approve` approves every draft of one campaign in a single action, which the planner card offers as "Approve whole campaign".
- **No double posting.** `MarketingPost.dedupeKey` = `productId:platform:format:market:stage` (`services/social/dedupe.ts`). It is unique and shared by the social publisher's drafts and the CMO queue. If a key is already taken, the other system keeps its task as `SKIPPED` without creating a post.
- **Brand kit** (`services/brandKit/`): Noto Serif/Sans Georgian outlines (Georgian, Latin and Latin-ext subsets, so `₾` renders too), wrapping layout, a 10 % corner watermark, and the templates hero, mockup, detail, sizeGuide (real print ratios from `productAgent/files.ts`), cta, story (IG safe zones), pin, reelHook and reelFrame. `cmo/media.ts` builds campaign assets with the brand kit whenever the product is known.
- **Reels**: `brandKit/reel.ts` normalises any preview MP4 to 1080x1920 H.264 High 30 fps yuv420p. It adds an AAC track (silent `anullsrc` when the source has none), applies faststart, caps the length at 15 s, and overlays a brand frame plus an opening hook card.
- **Social publisher formats** (`services/social/formatDrafts.ts`, kill switch `SOCIAL_FORMATS_ENABLED`): when a studio product is approved, it creates a carousel, a reel and a story draft per platform (FB + IG), all with brand-kit visuals, idempotent through `dedupeKey`. Graph support added: IG `STORIES`, FB `photo_stories`, and FB Reels via `/video_reels` (falling back to `/videos`).
- Migration `20261125180000_social_formats_brandkit` is additive: new MarketingPost columns, the CmoTask link, and the default status changed to `PENDING_APPROVAL`.

## Configuration

All new jobs are off unless `CMO_ENABLED=true`. Deploy the additive migration before enabling. Product discovery enrolls approved, agent-created products that belong to the Studio pipeline, including an existing backlog; it never enrolls other sellers' products. A paused campaign remains paused during discovery.

| Variable | Purpose |
| --- | --- |
| `CMO_ENABLED` | Enable the new module; default off |
| `CMO_REPLIES_ENABLED` | Enable DM/comment delivery; default off |
| `CMO_AI_REPLIES` | Enable grounded AI consultation; default off |
| `CMO_SCHEDULER_ENABLED` | Set `false` when using a single external scheduler |
| `CMO_GE_POST_HOUR`, `CMO_US_POST_HOUR`, `CMO_EU_POST_HOUR` | Local editorial posting hours, 0–23 |
| `META_WEBHOOK_VERIFY_TOKEN` | Dedicated webhook verification secret |
| `META_APP_SECRET` | Verify `X-Hub-Signature-256` against the exact raw body |
| Existing Meta Page token/Page ID/Instagram account ID | Reuse existing publisher credentials |
| Existing Bunny storage credentials and CDN URL | Durable JPEG/MP4 storage |
| `CMO_MEDIA_HOSTS` | Optional comma-separated allowlist of public HTTPS source image hosts; defaults to the Bunny CDN host |
| `PINTEREST_ACCESS_TOKEN` | Optional Pinterest OAuth token |
| `PINTEREST_BOARD_ID` or `PINTEREST_BOARD_ID_GE/US/EU` | Optional board defaults |
| `CMO_PINTEREST_BOARDS` | JSON map, e.g. `{"wall-art:GE":"123","wall-art:US":"456","wall-art":"789"}` |
| `CMO_CDC_PROMO_CODE` | Existing CDC coupon, checked for validity and product eligibility; gift cards excluded |
| `CMO_ETSY_PROMO_CODE` | Optional Etsy coupon already created and verified by the shop owner; CDC coupons are never sent as Etsy coupons |
| `ETSY_CMO_ANALYTICS_SCOPE` | `true` adds `transactions_r` to the existing OAuth connect flow; reconnect the shop to grant it |
| `CMO_FB_REACH_METRIC` | Override the current unique-viewer metric if required by the app's Graph version |

Register `https://<api-host>/api/integrations/meta/webhook` in Meta, subscribe to Instagram comments/messages and Page feed/messages, and enable the corresponding account subscriptions and permissions. Publishing permissions alone do not grant messaging or Insights access. Existing Etsy connections without `transactions_r` continue publishing; their order metric remains unavailable until reconnecting. Unsupported Etsy listing views remain unavailable rather than fabricated. No credentials or configuration values are returned in status responses.

## Operations

Admin endpoints require the existing SUPER_ADMIN/MANAGER authentication:

- `GET /api/admin/cmo/status`, `/campaigns`, `/leads`, `/events`, `/feedback`
- `GET /api/admin/cmo/calendar?from=<ISO>&to=<ISO>` — up to 31 days, up to 500 tasks
- `POST /api/admin/cmo/products/:id/plan` — prepare an approved Studio product
- `POST /api/admin/cmo/campaigns/:id/pause` or `/resume`
- `POST /api/admin/cmo/tasks/:id/retry` — only FAILED, BLOCKED or SKIPPED tasks
- `POST /api/admin/cmo/tasks/:id/reconcile` — UNKNOWN tasks require a verified outcome: `{"outcome":"published","externalId":"..."}` or `{"outcome":"not_published","verifiedWithProvider":true}`. Only the latter can subsequently be retried.

Cron endpoints require `X-Cron-Secret` matching the existing `CRON_SECRET`:

- `POST /api/cron/cmo/discover` every 30 minutes
- `POST /api/cron/cmo/publish` every 5 minutes
- `POST /api/cron/cmo/leads` every minute
- `POST /api/cron/cmo/analytics` hourly (the database permits one collection per 48-hour bucket)
- `POST /api/cron/cmo/story-insights` hourly

The in-process timers supply these same defaults when enabled. Database unique constraints and compare-and-swap claims protect against duplicate workers. A 20-minute interrupted external write is quarantined as UNKNOWN, since a timeout cannot prove a remote post/message was not sent. The module does not blindly replay ambiguous sends. Pausing prevents subsequent task claims; a remote publication already in progress may finish. A launch Story more than 24 hours overdue is skipped.

## Validation and release

Run from `Backend/`:

```powershell
pnpm exec prisma generate
pnpm run build
pnpm exec jest --runInBand --forceExit src/services/cmo/__tests__ src/services/social/__tests__ src/services/etsy/__tests__ src/services/studioPipeline/__tests__ src/services/marketingPlanner/__tests__ src/services/trendIntel/__tests__
node scripts/verify-cmo-migration.cjs
```

`verify-cmo-migration.cjs` only accepts localhost databases ending in `_test`. It applies the new migration to its own disposable schema, compares it to Prisma, verifies concurrent claims/uniqueness/webhook replay/snapshot idempotency, and removes only that schema. It does not read `.env` or connect to production. Tests include a real 12-second 9:16 ffmpeg render and raw-body webhook HTTP checks; provider calls are mocked and no real social posts or DMs are sent by tests.

The new SQL creates six new tables only. Deploying this feature with all CMO flags off leaves existing publishing behavior intact. Enable the new publishing/reply switches after the account configuration is ready; Pinterest remains optional.

## PR #85 release evidence

The matching Social Publisher PR was Azure Repos PR #85, not a GitHub PR. It was completed into `main` as `d56bae34ad224bce41a40f726fdf9ecfabe37bd9` and deployed using `scripts/deploy-prod.ps1` from a separate clean worktree. The backend image is `cdcplatformacr.azurecr.io/cdc-platform-backend:d56bae34ad224bce41a40f726fdf9ecfabe37bd9`; previous image `e770220c8b84622475020fbf19c716df5baa8362` is recorded for rollback. Platform logs independently show this image being pulled and the container being created; application logs confirm `20261124210000_social_publisher` and all pending migrations applied successfully. Public API smoke checks passed (products/courses/studio cases 200; protected auth/trainer/iako endpoints 401). Existing `/api/health`, `/api/ready`, and `/api/version` routes return 404, so an in-process runtime SHA and these health endpoints are not available.

Frontend production deployment `dpl_Ds14YZc4qeFU1rjTvaSnYsNVfbwX` is READY, aliased to `https://www.cdc.org.ge`, and the home page returns 200. The new CMO feature is a separate change; these release results refer to PR #85.

## Provider references

- [Meta content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing)
- [Meta's Facebook Reels publishing collection](https://www.postman.com/meta/facebook/documentation/r56bjfd/facebook-api)
- [Instagram private replies](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/features/private-replies)
- [Instagram Insights](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights)
- [Facebook Insights](https://developers.facebook.com/docs/graph-api/reference/insights/)
- [Pinterest boards and Pins](https://dev.pinterest.com/docs/work-with-organic-content-and-users/create-boards-and-pins/)
- [Etsy API reference](https://developer.etsy.com/documentation/reference/)
