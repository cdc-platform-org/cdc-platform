# CDC Platform — Architecture Map

A short map of where things live, so a human or an AI agent can jump straight
to the right file instead of reading the whole tree. For *what* the bigger
subsystems do (pricing, escrow, AI fallback, rights protection) see
[`PROJECT_CONTEXT.md`](../PROJECT_CONTEXT.md).

---

## 1. Big picture

```
Browser ──► Frontend (Next.js, Vercel + Cloudflare)
              │  axios via src/services/apiClient.ts
              ▼
            Backend API (Express, Azure App Service container)  ── /api/*
              │  Prisma
              ▼
            PostgreSQL (Azure)      + Azure Blob / Bunny CDN (files)
                                    + Gemini / Azure OpenAI (AI)
                                    + BOG / Stripe (payments)
```

| Layer    | Tech                                              | Entry point                    |
|----------|---------------------------------------------------|--------------------------------|
| Frontend | Next.js **Pages Router**, React, Tailwind, next-i18next | `Frontend/pages/_app.tsx`  |
| Backend  | Express + TypeScript, Zod validation, Jest tests   | `Backend/src/server.ts`        |
| Database | PostgreSQL via Prisma                              | `Backend/prisma/schema.prisma` |

Money is always stored as `Int` minor units (tetri / cents), never `Float`.

---

## 2. Repository layout

```
/
├─ Backend/                 Express API
│  ├─ src/
│  │  ├─ server.ts          App setup + the full route mount table (/api/...)
│  │  ├─ routes/            One file (or folder) per URL area — thin HTTP layer
│  │  │  ├─ admin/          Every /api/admin* router
│  │  │  └─ auth/, courses/, payments/   Big areas split into sub-routers
│  │  ├─ services/          Business logic, grouped by domain:
│  │  │  ├─ account/        Access grants, audit log, KYC, moderation, cleanup
│  │  │  ├─ ai/             AI providers + fallback chain (aiAgentService), speech, agents
│  │  │  ├─ childrensBook/  Children's book generation, narration, animation, PDF
│  │  │  ├─ content/        Blog helpers
│  │  │  ├─ educator/       Educator Hub, teacher quiz, English tutor
│  │  │  ├─ courseMentorAgent/  AI Course Mentor: teacher docs -> dated course plan (see its README.md)
│  │  │  ├─ exams/          AI exams, proctoring, exam sessions/reports
│  │  │  ├─ iako/           Iako assistant
│  │  │  ├─ integrations/   E-mail, WhatsApp, Bunny, Azure Blob, Google Calendar/Classroom
│  │  │  ├─ learning/       Courses, live trainings, certificates, mentorship scheduling
│  │  │  ├─ marketplace/    Digital store products, gigs, listings
│  │  │  ├─ productAgent/   AI agent that creates store products daily (generators/, template/ = cdc-template/1 → PDF)
│  │  │  ├─ bookStudio/     standalone Book Studio (KDP geometry, cost guard, preflight, Bible, outline/chapter pipeline, QA); must not import productAgent (ESLint)
│  │  │  ├─ payments/       BOG/Stripe, billing, invoices, escrow, coupons, gift cards
│  │  │  └─ storage/        Storage adapters (Azure Blob / Bunny / local)
│  │  ├─ schemas/           Zod request schemas used by routes
│  │  ├─ middleware/        auth (authenticate, requireRole, requireAdminRole…), rate limits, errors
│  │  ├─ utils/             Small pure helpers (env, slugify, exam scoring…)
│  │  ├─ lib/prisma.ts      The single shared PrismaClient
│  │  └─ config/, data/     Static config / seed-like data
│  ├─ prisma/               schema.prisma, migrations/, seed scripts
│  ├─ scripts/              One-off maintenance / pilot scripts (not part of the app)
│  └─ Dockerfile            Production image (migrations run on container start)
│
├─ Frontend/                Next.js app
│  ├─ pages/                Routes = URLs (pages/courses/[id]/learn.tsx → /courses/:id/learn)
│  │  ├─ admin/             Admin panel screens
│  │  ├─ dashboard/         Logged-in user area (dashboard.tsx is the main hub)
│  │  └─ api/               A few Next.js API routes (cron hooks, chat, tts proxy)
│  ├─ src/
│  │  ├─ components/        UI, grouped by feature (admin/, dashboard/, courses/, store/…)
│  │  ├─ services/          One API client module per backend area (courseService.ts…)
│  │  ├─ context/           React contexts (Auth, AuthModal, AdminLang, VerificationDrawer)
│  │  ├─ hooks/             Reusable hooks
│  │  ├─ types/             Shared TypeScript types
│  │  ├─ utils/             Pure helpers (pricing, locale, seo…)
│  │  └─ data/              Static content (legal texts, catalogs)
│  ├─ public/locales/<lang>/<namespace>.json   Translations (ka is the default)
│  └─ e2e/                  Playwright tests
│
├─ docs/                    Architecture + feature docs (this file; agent harness: AGENT_HARNESS.md;
│                           AI cost rule + audit: DETERMINISTIC_FIRST.md)
├─ scripts/deploy-prod.ps1  Manual production deploy (needs explicit approval)
├─ .claude/                 Claude Code harness: hooks (guard, stop-verify, session brief) + their
│                           tests, reviewer agents, path-scoped rules, skills — see docs/AGENT_HARNESS.md
├─ .githooks/               pre-commit secret/JSON scan (enable: git config core.hooksPath .githooks)
├─ REVIEW.md                Review contract: severity scale + CDC domain invariants
├─ azure-pipelines.yml      CI on Azure DevOps: Backend + Frontend checks on main and every PR (docs/CI.md)
└─ .github/workflows/       Legacy GitHub workflows (no longer run — code lives on Azure DevOps)
```

> **Legacy folders.** `Frontend/components/` and `Frontend/context/` are older
> copies (only `GroupTrainingModal` is still used, by `pages/trainings`). New UI
> code goes under `Frontend/src/`. `Frontend/lib/` is live: it holds the
> server-side helpers of the `pages/api/chat.ts` assistant.

---

## 3. How a request flows

1. A page in `Frontend/pages/**` calls a function from `Frontend/src/services/<area>Service.ts`.
2. That service uses the shared axios client `apiClient.ts` → `GET/POST /api/<area>/...`.
3. `Backend/src/server.ts` mounts the matching router from `Backend/src/routes/<area>.ts`.
4. The route validates input (`schemas/`), checks auth (`middleware/auth.ts`),
   and calls a service in `Backend/src/services/`.
5. The service talks to the DB through `lib/prisma.ts` and to external providers.

**To find the backend code for a URL:** search `server.ts` for the path prefix
(e.g. `'/api/payments'`) → that tells you the route file.

---

## 4. Feature index — where to look

| Feature | Backend route(s) | Key backend services | Frontend |
|---|---|---|---|
| Auth, registration, OAuth, 2FA/step-up | `routes/auth/` | `utils/stepUpAuth`, `emailService`, `services/account/sessionClaims` (strict session-JWT shape), `sessionRevocation` (fail-closed) | `pages/auth/*`, `src/context/AuthContext.tsx` |
| Courses & lessons | `courses/`, `instructorCourses.ts`, `adminCourseModeration.ts` | `coursePricing`, `courseSaleService`, `certificateService` | `pages/courses/**`, `pages/admin/courses.tsx`, `dashboard/instructor-studio` |
| Aia stage demo ("Lego architect": voice orb + live course canvas, admin-only, Azure OpenAI + Speech only) | `aiaDemo.ts` (`/api/aia-demo`; speech via `liveAvatar.ts`) | `aiaDemo/` (canvas schema + plan math, prompts, scripted scenes), `languageTeacher/meteredLlm` | `pages/dashboard/aia-demo.tsx`, `src/components/aiaDemo/**` |
| Aia saved personal plan (one open plan per user: progress %, pause/resume, saved conversation + module mini chats, 12-month chat retention) | `aiaPlans.ts` (`/api/aia-plan`; `module-ask` takes an optional `moduleId` in `aiaDemo.ts`) | `aiaPlan/` (planService, retention), `aiaDemo/canvas` (re-validation + schedule), tables `aia_learning_plans` / `aia_plan_modules` / `aia_chat_messages` | `src/services/aiaPlanService.ts`, `src/components/aiaDemo/useAiaPlan.ts`, `canvas/PlanProgress.tsx` |
| Update e-mails (opt-in news about new courses/workshops/platform updates; RFC 8058 one-click unsubscribe; queue `update_notification_logs`, unique per event+user; transactional mail never reads the flag) | `updateEmails.ts` (`/api/notifications/email-preferences`, `/unsubscribe`, `/resubscribe`), `admin/adminUpdateAnnouncements.ts`, `cron.ts` (`/send-update-notifications`), publish hooks in `courses/catalog.ts`, `admin/adminCourseModeration.ts`, `admin/adminLiveTrainings.ts`; registration flag in `auth/credentials.ts` | `updateNotifications/` (token, queue, template, copy in 9 languages, announcements), tables `update_notification_logs`, `platform_update_announcements`, `users.emailUpdatesOptIn*` | `pages/unsubscribe.tsx`, `src/components/settings/EmailUpdatesCard.tsx`, `pages/admin/update-emails.tsx`, register checkbox in `pages/auth/register.tsx`, namespace `emailUpdates` |
| Knowledge library + curator agent (folders, stages VERIFIED/PENDING/TRASH = PUBLISHED/DRAFT/ARCHIVED (`knowledgeBase/lifecycle.ts`; hard delete admin-only, from the trash), PUBLIC/INTERNAL, chunks + embeddings, contextual hybrid search (title + folder context, BM25 + vectors; `docs/AIA_RAG_RETRIEVAL.md`), official-source curator, link freshness; versions per canonicalKey (identical text skipped, older version -> trash "ჩანაცვლდა განახლებული ვერსიით"), dead-link / changed-source / folder staleness TTL sweep (daily cron + admin button), bulk JSON import, folder discovery + transcript distillation into original Georgian PENDING notes (originUrl admin-only), media = CDC's own only; only PUBLISHED + PUBLIC reaches visitors / Aia) | `adminKnowledge.ts` (public `GET /api/admin/knowledge`, versioned `upload`), `adminKnowledgeLibrary.ts` (folders, documents, reindex, `curator/run`, `curator/freshness`), `adminKnowledgeIngestion.ts` (`bulk-import`, `discover`, `distill`), `cron.ts` (`knowledge-freshness`) | `knowledgeBase/` (index, chunkContext, hybridSearch, embeddingIndex, documents, folders, versioning, canonical, mediaPolicy, lifecycle), `knowledgeCurator/` (urlGuard, sourceRegistry, curatorFetch, curatorAgent, freshness, runBudget, distill, distillPrompt, discovery, bulkImport, ingestTargets), `aiaKnowledge/grounding.ts`; tables `knowledge_folders`, `cdc_knowledge_chunks`, new columns on `cdc_knowledge_documents` | `pages/admin/aia/knowledge.tsx` (old `/admin/bot-knowledge` redirects there; `?tab=sources` = ingestion panel + library with the trash), `src/components/admin/knowledgeBase/**` (`KnowledgeIngestionPanel.tsx`), `src/components/admin/aiaHub/**` |
| Aia knowledge check ("the base is still being filled" + admin "resources to add" list; switch `AIA_REQUIRE_KNOWLEDGE`, off = record only) | `adminKnowledge.ts` (`/api/admin/knowledge/gaps`), gate called from `aiaDemo/aiaDemoService.ts` | `aiaKnowledge/` (topicSearch over `cdc_knowledge_documents`, knowledgeGate, gapService, messages), table `aia_knowledge_gaps` | `pages/admin/aia/knowledge.tsx` (sources tab), `src/components/admin/knowledgeGaps/KnowledgeGapsPanel.tsx`, `CuratorTopicRun.tsx` |
| "Lego Aia" personal courses (learner's own AI-built courses with a priority FOCUS_NOW / ACTIVE / BACKLOG: 4-question screening, syllabus from the knowledge base, lessons generated on first open, self-check quiz, in-lesson personal mentor with a sliding-window context; access from the trial / 7-day pass / 30-day pass, AI cost in the mentor token ledger) | `personalCourses.ts` (`/api/personal-courses`) | `personalCourses/` (plan, priority, knowledge, generation, board, courseService, lessonService, mentorService, contextWindow), `aiaKnowledge/grounding` (RAG), `courseMentorAgent/` (aiCostLedger, usageLimits, mentorModels), `config/learningPassPricing.ts`; tables `personal_courses` / `personal_course_modules` / `personal_course_lessons` / `personal_mentor_messages` | `pages/dashboard/my-learning/**`, `src/components/personalCourses/**`, `src/services/personalCourseService.ts`, entry card `dashboard/home/PersonalGoalsCard.tsx`, locales `personalCourses.json` |
| Aia on its own domain `aia.cdc.org.ge` (same API + DB: host routing `/` → `/aia`, Aia-only robots/sitemap, opt-in shared sign-in cookie `__Secure-cdc_sso` on `.cdc.org.ge`, CORS + OAuth/BOG return-origin allow-list from `AIA_HOSTS`; public certificate check also returns a passport: modules, included tools, verified skills, never the exam score). Env: `NEXT_PUBLIC_AIA_HOSTS`, `NEXT_PUBLIC_AUTH_COOKIE_DOMAIN` (Vercel, baked at build), `AIA_HOSTS` (Azure, opt-in: empty trusts no Aia domain) | `courses/examAndCertificates.ts` (`GET /api/courses/verify/:code` → `passport`) | `config/corsOrigins.ts` (`aiaAppOrigins`, `standaloneReturnOrigin`), `learning/certificatePassport.ts` (reuses `certificateCourseDetails`, `config/digitalTools`, `VerifiedSkill`) | `middleware.ts`, `src/utils/aiaHosts.ts`, `src/utils/sharedSession.ts` (+ `authStorage.ts`, `hooks/useAuth.ts`), `pages/aia/**`, `src/components/aia/**`, `src/components/verify/CertificatePassportBlock.tsx`, locales `aiaLanding.json` |
| "AI Business English for Startups" (first commercial AI-led course, 300 GEL = 30000 tetri, self-paced: 5 modules / 15 lessons all open from day one, a lesson counts at >= 70% averaged over ALL its tasks (an unanswered task = 0), certificate at 100% of catalog lessons, no Exam; study notes live as PUBLISHED + PUBLIC library documents; role-play mentor prompt) + the human-in-the-loop 30-day course refresh (agent writes only DRAFT proposals from official sources of the last N days; admin sees Before / After, edits, confirms or rejects; students' progress and certificates are never touched) | `adminCourseAgent.ts` (`/api/admin/course-agent`: `pending-updates`, `versions/:id/review`, `versions/:id/items/:key`, config incl. `officialSourcesOnly` / `newsWindowDays` / `lessonPassScore`); the lesson-done route in `courses/learning.ts` refuses AI-teacher lessons | `aiBusinessEnglish/` (`courseSetup`, `knowledgeImport`; data in `data/aiBusinessEnglish/`; CLI `scripts/seedAiBusinessEnglish.ts`, dry-run unless `--apply`), `courseKnowledge/` (`refreshService`, `review`, `publish`, `defang`), `courseAgent/progressBridge.ts` (pass bar, catalog progress, access re-check), `courseMentorAgent/lessonRunner.ts` | `pages/admin/course-updates.tsx`, `src/components/admin/courseUpdates/ReviewPanel.tsx`, `pages/admin/course-agent/[courseId].tsx` |
| Course format + Focus Guard (Course.deliveryMode LIVE_WORKSHOP / AI_AGENT_COURSE with unlimited seats; anti-cheat for individual AI-agent lessons and their exam: rules gate, tab-switch / screenshot-key / copy-paste reports, watermark, warnings n/max, lesson pause + admin flag; browser signals + `course_proctoring_events` log, no camera, no AI cost; the AI teacher introduces the rules in its first message) | `courseProctoring.ts` (`/api/course-proctoring`: `policy`, `events`), `admin/adminCourseProctoring.ts` (`/api/admin/course-proctoring/:courseId/summary`), `courses/catalog.ts` (`withDeliveryModeRules`) | `courseProctoring/` (`policy`, pure rules in `state`, `eventLog`, `adminSummary`), pause checks in `courseMentorAgent/lessonRunner.ts` + `taskService.ts`, rules block in `prompts/tutorPrompts.ts` | `pages/admin/courses.tsx` (`CourseForm` + `CourseDeliveryModeFields` + `CourseProctoringPanel`), `src/components/courseProctoring/` (`FocusGuardShell`, `useFocusGuard`, `ProctoringRulesGate`), wired into `dashboard/tools/course-mentor/learn/[courseId].tsx` and `courses/[id]/exam.tsx`; locales `courseProctoring.json`; spec `e2e/course-focus-guard.spec.ts` |
| Live trainings | `liveTrainings.ts`, `adminLiveTrainings*.ts`, `liveTrainingInvites.ts`, `trainingGuides.ts` | `liveTrainingSaleService`, `liveTrainingPricing`, `trainingGuideService` | `pages/live-trainings/**`, `pages/admin/live-trainings/**` |
| Checkout & payments (BOG) | `payments/` (one file per checkout type; webhook in `bogCallback.ts`) | `bogPaymentService`, `paymentGatewayService`, `learningCheckoutService`, `learningPaymentFulfillment`, `paymentReconciliationService` | `pages/payments/bog/result.tsx` |
| Payments (Stripe) | `stripePayments.ts` | `stripePaymentService`, `subscriptionStateService` | `pages/payments/stripe/result.tsx` |
| Billing, invoices, wallet, payouts | `billing.ts`, `invoices.ts`, `wallet.ts`, `adminPayouts.ts`, `adminFinance.ts` | `billingService`, `invoiceService`, `bogPayoutService` | `dashboard/billing.tsx`, `wallet.tsx` |
| Digital store (products) | `products.ts`, `adminProducts.ts`, `productReviews.ts` | `productSaleService`, `productPricing`, `productFileDelivery`, `productImageProtection` | `pages/store/**`, `pages/marketplace/` |
| Design editor (edit purchased templates, PDF/PNG export) | `designs.ts`, `admin/adminProductTemplates.ts` | `services/designs/` (designService, designAssets), schema `schemas/designTemplateSchemas.ts` | `pages/dashboard/designs/**`, `src/components/designEditor/`, format doc `docs/design-templates/` |
| AI product agent | `admin/adminProductAgent.ts` (+ hourly job in `server.ts`) | `productAgent/` (runner `index.ts`, `generators/<category>.ts`, `mockups.ts`, `publish.ts`) | `pages/admin/product-agent.tsx`, `src/components/admin/productAgent/` |
| Book Studio (standalone publishing studio; isolated from the product agent) | `admin/bookStudio/index.ts` → `/api/admin/book-studio` | `bookStudio/` (`cost/costGuard.ts`, `kdp/kdpSpecs.ts`, `preflight/`, `bible/`, `pipeline/`, `qa/`, `languages/`, `settings.ts`, `modules.ts`); routes `admin/bookStudio/pipeline.ts`; Typst templates `Backend/assets/book-studio/typst/` | `pages/admin/book-studio/`, `src/components/bookStudio/` |
| Gigs, vacancies, escrow | `gigs.ts`, `vacancies.ts`, `directOffers.ts`, `orders.ts` | `escrowService`, `gigApprovalService` | `pages/gigs/**`, `pages/vacancies/**` |
| Mentorship | `mentorship.ts`, `mentorApplications.ts`, `adminMentorship.ts` | `mentorshipEscrowService`, `mentorAvailabilityService` | `pages/mentors.tsx`, `dashboard/mentorship*.tsx` |
| HR support | `hrSupport.ts`, `adminHRSupport.ts` | `hrSupportEscrowService`, `hrPricingService` | `dashboard/hr-support/**` |
| Exams & proctoring | `examProctoring.ts`, `proctoredPractice.ts`, `freelancerExam.ts`, `skillTests.ts` | `examProctoringService`, `examSessionService`, `aiExamService`, `sessionAnomalyService` | `pages/exam/**`, `src/components/dashboard/ExamProctoringTab.tsx` |
| Exam violation evidence (camera picture saved with a violation of a candidate exam; switch `EXAM_EVIDENCE_ENABLED`, retention `EXAM_EVIDENCE_RETENTION_DAYS`) | `examEvidence.ts` (`/api/exam-proctoring/evidence`), cron `POST /api/cron/purge-exam-evidence` | `examEvidence/` (policy, image gate, evidenceService), table `proctoring_evidence`, private blobs `exam-evidence/` | `src/components/exam/evidence/` (capture hook, `EvidenceGallery`), `pages/exam/[token].tsx`, `ExamProctoringTab.tsx` |
| Children's book | `childrensBook.ts`, `bookAnimation.ts` | `book*Service` files | `dashboard/tools/childrens-book*`, `pages/book/[token].tsx` |
| Educator Hub / AI tools | `educatorHub.ts`, `mediaStudio.ts`, `aiAgentsSuite.ts`, `ai.ts`, `tts.ts` | `aiAgentService` (central AI fallback chain), `educatorHubAiService`, `azureSpeechService` | `dashboard/tools/**` |
| AI Course Mentor | `courseMentor.ts` | `courseMentorAgent/` (ingestion, retrieval, curriculumPlanner) | `dashboard/tools/course-mentor/**` |
| Trainer's private course material (consent, deletion, two-layer course tutor) | `instructor/materials.ts`, `middleware/courseTeacher.ts` | `materialRights/`, `courseAssistant/sources.ts` | `components/instructorStudio/MaterialsStep.tsx` |
| Aia RAG auto-ingestion (Course Mentor uploads of every approved teacher with a verified e-mail + staff uploads of trainer material / IAKO assistant files copied into the knowledge base as PENDING + AI_ONLY after a usefulness filter (`quality.ts`), `aia-auto/<sha256>` dedup, a changed original = its next version via `knowledgeBase/versioning.ts` (older copy -> trash), `<subject>/<course>` folders, every version removed with the original; a teacher's copy is locked AI_ONLY (originConsentId = site-terms basis); non-staff catalog-course trainers only via their consent copy; switches `AIA_RAG_AUTO_INGEST=false`, `AIA_RAG_TEACHER_INGEST=false`) | hooks in `courseMentorAgent/documentIngestion.ts` (ingestDocument / ingestUrl / ingestText only) and `iako/iakoKnowledgeService.ts` | `aiaRagIngestion/` (policy, folders, ingest, sources) | review in `pages/admin/aia/knowledge.tsx` |
| Iako assistant | `iako.ts`, `adminIako.ts` | `iakoAssistantService`, `iakoKnowledgeService` | `src/components/iako/` |
| English tutor | `englishTutor.ts`, `adminEnglishTutor.ts` | `englishTutorService`, `englishTutor*Service` | `dashboard/english-tutor/` |
| Aia language teacher (4 skills, live avatar, per-user daily cost/limits) | `aiaTeacher.ts` (`/api/aia-teacher`), `liveAvatar.ts` (`/api/live-avatar`: session, speech, stt) | `services/languageTeacher/` (attempts, exercises, demo), `services/liveAvatar/` (usage ledger, video metering), config in `config/languageTeacher/` (languages, limits, pricing, demo scripts) | `dashboard/language-teacher`, `src/components/languageTeacher/`, `src/components/liveAvatar/` |
| Public intro block ("What is CDC / why learn with us") + presentation video | — (static; the video is a recorded file, never a live AI session) | — | `src/components/cdcIntro/` (compact on `pages/index.tsx`, full in `about/AboutHubPage.tsx`), video source in `src/config/presentationVideo.ts`, copy `public/locales/*/cdcIntro.json`; copy rules enforced by `Backend/src/config/__tests__/cdcIntroCopy.test.ts` |
| NFC business cards (a team member's digital card behind a secret link written on an NTAG213 chip: `https://<site>/c/ia-xxxxxxxxxxxx` (12 random characters, 36 bytes); unlisted + noindex everywhere, 404 when switched off or the token is wrong, vCard 3.0 "Save to Contacts" with a 300x300 photo, QR, token rotation, plain tap / save counters, 0 AI cost; the route is rendered "bare" in `_app.tsx` and never reaches page-view analytics) | `publicNfcCards.ts` (`/api/public/nfc-cards/:token`, `/tap`, `/vcard`), `admin/adminNfcCards.ts` (`/api/admin/nfc-cards`, SUPER_ADMIN / MANAGER) | `nfcCards/` (`cardService`, `token`, `vcard`, `photo`, `qr`, `seedCards`; CLI `scripts/seedNfcCards.ts`, dry-run unless `--apply`), schema `schemas/nfcCardSchemas.ts`, table `nfc_business_cards`, guard test `routes/__tests__/nfcCardsHidden.test.ts` | `pages/c/[secretToken].tsx`, `src/components/nfcCard/**` (card face + themes), `pages/admin/nfc-cards.tsx`, `src/components/admin/nfcCards/**` (list, editor with live preview), `src/services/nfcCardService.ts`, locales `nfcCard.json` |
| Messages & chat moderation | `messages.ts`, `chatRequests.ts`, `adminChatModeration.ts` | `chatConsentService`, `contentModerationService` | `pages/messages/` |
| Blog, CMS, site content | `blog.ts`, `adminBlog.ts`, `adminCms.ts`, `siteContent.ts` | `blogAgentService`, `blogSlugService` | `pages/blog/**`, `pages/admin/blog.tsx` |
| Forum / community | `forum.ts`, `adminForum.ts` | — | `pages/forum/**`, `community.tsx` |
| Notifications & e-mail | `notifications.ts`, `adminNotifications.ts` | `emailService`, `whatsappService` | `dashboard/notifications.tsx` |
| Admin panel (general) | `admin.ts`, `adminPanel.ts`, `admin*.ts` | `auditLogService`, `accessGrantService` | `pages/admin/**` |
| Gift cards & promos | `giftCards.ts`, `adminGiftCards.ts`, `promos.ts`, `adminPromos.ts` | `giftCardService`, `couponService` | `pages/gift-cards/**` |
| File storage | `upload.ts` | `services/storage/` (Azure Blob / Bunny / local adapters), `privateBlobStorage` | `src/utils/imageUpload.ts` |
| Scheduled jobs | `cron.ts` | `utils/scheduler.ts`, `listingExpiryService`, `accountCleanupService` | — |
| Funnel: free public skill test (level, strengths, gaps, recommended course); **goal flow** = AI-written questions for the visitor's own goal (`/goal/start`, `/goal/submit`: sealed AES-GCM session, per-IP + global daily budget, per-goal cache) | `skillDiagnostic.ts` (`/api/skill-diagnostic`, public, rate limited, signed expiring session) | `services/skillDiagnostic/` (session, scoring, recommend; goal flow: `goalQuestions`, `goalSession`, `goalScoring`, `goalLimits`, `goalService`), bank in `data/skillDiagnostic/` | `pages/skill-test.tsx` (Aia frame), `src/components/skillTest/` (goal step, questions, report, skip link, market slot), hand-off to the syllabus builder in `src/utils/aiaDiagnosticHandoff.ts`, namespace `skillTest` (also listed in `next-i18next.config.js`) |
| Funnel: free 7-day learning trial (one per account), passes, course-access decision | `learningTrial.ts` (`/api/learning-trial`); access checks in `courses/shared.ts` | `services/learning/learningAccessService.ts` (enrollment OR pass OR trial course), `learningTrialService.ts` (`learning_trials.userId` UNIQUE) | `src/components/learning/TrialBanner.tsx`, `src/components/courses/lessonFlow/` (progress strip, next step, summary) |
| Personal mentor AI cost ledger (35 GEL / learner / month) and trial limits | — | `courseMentorAgent/aiCostLedger.ts`, `config/aiCostBudget.ts`, `usageLimits.ts`, `mentorModels.ts` (meters real token counts) | — |

---

## 5. Conventions

- **Routes stay thin.** HTTP parsing, auth and validation live in `routes/`;
  anything reusable or money-related belongs in `services/`.
- **One PrismaClient.** Always import `prisma` from `Backend/src/lib/prisma.ts`.
- **AI calls** go through `aiAgentService.callTextModel()` so the multi-vendor
  fallback applies.
- **Deterministic-First / Minimal-AI** (mandatory, [`DETERMINISTIC_FIRST.md`](DETERMINISTIC_FIRST.md)):
  code, SQL, algorithms and stored banks first; a cached answer next; a model call
  last, bounded and justified with the "AI cost" block. Scores, progress, mastery,
  gates and closed-answer grading never call a model. The same file keeps the
  prioritised AI-cost audit (P1–P3).
- **Translations:** user-visible text goes into `Frontend/public/locales/*/<ns>.json`;
  run `npm --workspace Frontend run check:locales` after adding keys.
- **File header comment:** every non-trivial file starts with a short block
  saying what it is for and what it is *not* for, e.g.

  ```ts
  /**
   * Course checkout (BOG) — creates the gateway order and the pending payment row.
   * Fulfillment after the gateway callback lives in learningPaymentFulfillment.ts.
   */
  ```

  Inside the file, comment the *why* of non-obvious logic (business rules,
  race conditions, provider quirks), not what each line does.
- **Size guideline:** aim for files under ~400 lines. When a file grows past
  that, split it by sub-feature into a folder with an `index.ts`.

---

## 6. Checks before every commit

```bash
cd Backend && npx tsc --noEmit && npm test && npm run build
cd Frontend && npx tsc --noEmit && npm run build
node --test ".claude/hooks/tests/*.test.mjs"   # only when .claude/hooks or .githooks changed
```

For Claude Code these run through `/verify`; the Stop hook already type-checks the files a session
edited, and `.githooks/pre-commit` scans every commit for credentials and broken JSON. The same
checks (plus lint, locale parity and Jest against a throw-away Postgres) run in CI on every pull
request — `azure-pipelines.yml`, set up as described in `docs/CI.md`.

Production deploys go only through `scripts/deploy-prod.ps1`, with explicit
approval. Code is hosted on Azure DevOps (`azure` remote); `main` there is the
live code.
