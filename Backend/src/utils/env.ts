import dotenv from 'dotenv';
dotenv.config();

/**
 * დამხმარე ფუნქცია, რომელიც ამოწმებს გარემო ცვლადის არსებობას.
 * თუ ცვლადი არ არის გაწერილი .env ფაილში, აპლიკაცია არ ჩაირთვება და დააბრუნებს შეცდომას.
 */
function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}. Check your .env file.`);
  }
  return value;
}

// აპლიკაციის ძირითადი კონფიგურაცია
export const DATABASE_URL = requireEnv('DATABASE_URL');
export const JWT_SECRET = requireEnv('JWT_SECRET');
// Key material for the public Digital Passport codes (services/passportCode.ts).
// Optional: falls back to JWT_SECRET so nothing has to be configured to deploy,
// but a dedicated value lets the owner rotate JWT_SECRET without silently
// breaking every printed passport QR (and vice versa: changing this value
// deliberately invalidates every shared passport link at once).
// A student holds one known (id, code) pair, so a short secret could be brute-forced offline: refuse it.
if (process.env.PASSPORT_CODE_SECRET && process.env.PASSPORT_CODE_SECRET.length < 32) {
  throw new Error('PASSPORT_CODE_SECRET must be at least 32 characters (or leave it unset).');
}
export const PASSPORT_CODE_SECRET = process.env.PASSPORT_CODE_SECRET || JWT_SECRET;
// Key material for the one-click unsubscribe links in update e-mails
// (services/updateNotifications/unsubscribeToken.ts). Same posture as
// PASSPORT_CODE_SECRET: optional, falls back to JWT_SECRET; a dedicated value
// lets JWT_SECRET rotate without breaking links already sitting in inboxes
// (changing it deliberately invalidates every existing unsubscribe link).
if (process.env.EMAIL_UPDATES_SECRET && process.env.EMAIL_UPDATES_SECRET.length < 32) {
  throw new Error('EMAIL_UPDATES_SECRET must be at least 32 characters (or leave it unset).');
}
export const EMAIL_UPDATES_SECRET = process.env.EMAIL_UPDATES_SECRET || JWT_SECRET;
// Public base URL of THIS API as mail clients must reach it for the RFC 8058
// one-click POST (List-Unsubscribe header), e.g. "https://api.cdc.org.ge".
// Optional: falls back to BACKEND_URL (see below). Never hard-coded in the mail.
export const EMAIL_UPDATES_API_BASE_URL = (process.env.EMAIL_UPDATES_API_BASE_URL || '').replace(/\/$/, '');
export const PORT = Number(requireEnv('PORT'));
// e.g. "https://<account>.blob.core.windows.net" — no key or connection string;
// auth is via Managed Identity / Azure AD (see routes/upload.ts).
export const AZURE_STORAGE_ACCOUNT_URL = requireEnv('AZURE_STORAGE_ACCOUNT_URL');
export const AZURE_STORAGE_CONTAINER_NAME = requireEnv('AZURE_STORAGE_CONTAINER_NAME');
// Shared secret an external scheduler (Azure Logic App, GitHub Actions cron,
// cron-job.org, etc.) sends as the X-Cron-Secret header when hitting
// POST /api/cron/auto-approve — see routes/cron.ts.
export const CRON_SECRET = requireEnv('CRON_SECRET');
// Deliberately NOT requireEnv() — unlike the vars above, the app boots fine
// without this; POST /api/auth/google just responds 501 until it's set.
// Must match the client ID the frontend's NEXT_PUBLIC_GOOGLE_CLIENT_ID uses
// (see Frontend/src/components/auth/AuthModal.tsx), both from the same
// Google Cloud OAuth 2.0 Client ID (Google Cloud Console → APIs & Services →
// Credentials → OAuth client ID → Web application).
// Trimmed and stripped of accidental wrapping quotes: hosting dashboards
// (Azure App Service, Vercel, etc.) store whatever string you paste
// verbatim — a value copied as `"816...apps.googleusercontent.com"` (quotes
// included) becomes part of the literal client ID, so it never matches the
// `aud` claim on the ID token and every Google sign-in fails verification
// with no indication why (same failure mode as the GEMINI_API_KEY fix).
export const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || '').trim().replace(/^['"]|['"]$/g, '');

// GitHub/Facebook use the traditional server-side redirect + code-exchange
// OAuth flow (unlike Google above, which verifies a client-side ID token
// and never needs a secret for that) — see routes/auth's /github and
// /facebook routes. Same defensive trim/quote-strip as GOOGLE_CLIENT_ID.
function cleanEnv(value: string | undefined): string {
  return (value || '').trim().replace(/^['"]|['"]$/g, '');
}
export const GITHUB_CLIENT_ID = cleanEnv(process.env.GITHUB_CLIENT_ID);
export const GITHUB_CLIENT_SECRET = cleanEnv(process.env.GITHUB_CLIENT_SECRET);
export const FACEBOOK_CLIENT_ID = cleanEnv(process.env.FACEBOOK_CLIENT_ID);
export const FACEBOOK_CLIENT_SECRET = cleanEnv(process.env.FACEBOOK_CLIENT_SECRET);
// Deliberately NOT requireEnv() — Bank of Georgia payment routes fall back to
// the Admin Panel's BogSettings DB record (see services/bogPaymentService.ts)
// when these are unset, so the app must still boot without them.
export const BOG_CLIENT_ID = process.env.BOG_CLIENT_ID || '';
export const BOG_SECRET_KEY = process.env.BOG_SECRET_KEY || '';
// Deliberately NOT requireEnv() — the app (and course browsing/purchasing)
// must still boot without a Bunny Stream account configured yet; video
// upload/playback routes just respond 501 until these are set (see
// services/bunnyStreamService.ts).
export const BUNNY_STREAM_API_KEY = process.env.BUNNY_STREAM_API_KEY || '';
export const BUNNY_STREAM_LIBRARY_ID = process.env.BUNNY_STREAM_LIBRARY_ID || '';
// The library's "Token authentication key" (Security page, not the API key). Empty = player links are not signed.
export const BUNNY_STREAM_TOKEN_KEY = process.env.BUNNY_STREAM_TOKEN_KEY || '';
// Pull-zone hostname for direct asset delivery (thumbnails), e.g. "vz-xxxxx.b-cdn.net".
// Distinct from the fixed player.mediadelivery.net embed domain, which is not configurable.
export const BUNNY_CDN_HOSTNAME = process.env.BUNNY_CDN_HOSTNAME || '';
// Deliberately NOT requireEnv() — comma-separated e-mail addresses of the
// platform owners: the recipients of "new inquiry / waitlist / booking" alerts
// (services/integrations/emailService.ts). It grants NO rights: nothing signs a
// user up as an admin because their address is listed (security audit F2,
// 2026-12-05) — admin tiers come from POST /api/admin/team or prisma/seed.ts.
export const SUPER_ADMIN_EMAILS = (process.env.SUPER_ADMIN_EMAILS || '')
  .split(',')
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);
// Who gets alerted when an employer pays for a new HR Assistance request.
// Same comma-separated env override as SUPER_ADMIN_EMAILS, but with a real
// default so this works out of the box — deliberately NOT hardcoded inline
// wherever the alert is sent, so changing recipients later is a config
// change, not a deploy.
export const HR_SUPPORT_NOTIFICATION_EMAILS = (
  process.env.HR_SUPPORT_NOTIFICATION_EMAILS || 'iakodigital@gmail.com,martikovi.imedo@gmail.com'
)
  .split(',')
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);
// Deliberately NOT requireEnv() — the app must still boot without a Resend
// account configured; email sends fall back to console-logging the link
// instead (see services/emailService.ts). Same reasoning as GOOGLE_CLIENT_ID.
export const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
export const EMAIL_FROM = process.env.EMAIL_FROM || 'CDC / Center of Digital Careers <contact@cdc.org.ge>';
// Meta WhatsApp Business Cloud API (services/whatsappService.ts) — same
// "boot without it, degrade per-call" posture as RESEND_API_KEY/
// GEMINI_API_KEY above: a missing WHATSAPP_TOKEN logs a warning and skips
// the send rather than failing the registration/payment request it's
// attached to. WHATSAPP_API_VERSION defaults to the version current as of
// this integration — bump the env var, not this fallback, once Meta
// deprecates it.
export const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN || '';
export const WHATSAPP_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || '';
export const WHATSAPP_BUSINESS_ACCOUNT_ID = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '';
export const WHATSAPP_API_VERSION = process.env.WHATSAPP_API_VERSION || 'v20.0';
// Deliberately NOT requireEnv() — the app must still boot without a Gemini
// account configured; exam question generation just responds 501 until this
// is set (see services/aiExamService.ts), same pattern as Bunny/BOG above.
// Also powers the automated lesson subtitle pipeline (services/subtitleService.ts).
// Same key as Frontend's GEMINI_API_KEY (used server-side there too, in
// pages/api/chat.ts — never exposed to the browser).
export const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
// Bunny Storage (a plain object-storage zone — distinct from Bunny Stream
// above, which is video-specific). Deliberately NOT requireEnv() — the app
// must still boot without it configured; image upload routes just respond
// 501 until these are set (see services/bunnyStorage.ts).
export const BUNNY_STORAGE_ZONE_NAME = process.env.BUNNY_STORAGE_ZONE_NAME || '';
export const BUNNY_STORAGE_API_KEY = process.env.BUNNY_STORAGE_API_KEY || '';
export const BUNNY_STORAGE_HOST = process.env.BUNNY_STORAGE_HOST || 'storage.bunnycdn.com';
// Public pull-zone base URL for reading back what was uploaded, e.g.
// "https://cdc-storage.b-cdn.net" — no trailing slash.
export const BUNNY_CDN_URL = process.env.BUNNY_CDN_URL || '';
// This server's own public origin, e.g. "https://api.cdc.org.ge" — no
// trailing slash. Used only to build a URL for the local-disk image-upload
// fallback (services/imageStorage.ts) when Bunny Storage isn't configured;
// same pattern/fallback as routes/payments's BACKEND_URL.
export const BACKEND_URL = (process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 4000}`).replace(/\/$/, '');
// GitHub/Facebook's redirect_uri must match character-for-character what's
// registered in that provider's OAuth App dashboard (GitHub → Settings →
// Developer settings → OAuth Apps; Facebook → App Dashboard → Facebook
// Login → Settings) — a mismatch (including scheme) is exactly what
// produces GitHub's "The redirect_uri is not associated with this
// application". Same https-forcing safety net as routes/payments's
// resolveHttpsCallbackUrl(): BACKEND_URL degrading to its http://localhost
// dev fallback in production (e.g. an unset Azure App Setting) would
// otherwise silently send a redirect_uri neither provider ever accepts, with
// no indication why. GITHUB_CALLBACK_URL/FACEBOOK_CALLBACK_URL are optional
// explicit overrides for when the public URL a provider must redirect back
// to differs from BACKEND_URL itself (e.g. behind a different reverse-proxy
// path) — unset by default, falling back to BACKEND_URL + the fixed path.
function resolveHttpsUrl(path: string): string {
  const httpsBase = BACKEND_URL.startsWith('https://') ? BACKEND_URL : `https://${BACKEND_URL.replace(/^https?:\/\//, '')}`;
  return `${httpsBase}${path}`;
}
export const GITHUB_CALLBACK_URL = cleanEnv(process.env.GITHUB_CALLBACK_URL) || resolveHttpsUrl('/api/auth/github/callback');
export const FACEBOOK_CALLBACK_URL = cleanEnv(process.env.FACEBOOK_CALLBACK_URL) || resolveHttpsUrl('/api/auth/facebook/callback');
// Name printed on the left-hand ("დირექტორი / Director") signature rule of
// every course certificate — see services/certificateService.ts. Deliberately
// NOT requireEnv() and deliberately not defaulted to a placeholder person:
// when it's unset the rule is left blank with only its role caption printed,
// rather than signing certificates with a fabricated name.
//
// This must be the person whose SCANNED SIGNATURE is baked into
// public/templates/certificate-template.pdf (the signature image sits directly
// above this rule and is part of the artwork, so it cannot follow the env var).
// Setting a different name here prints one person's name under another's
// signature. Re-export the template if the signatory changes.
export const CERTIFICATE_DIRECTOR_NAME = process.env.CERTIFICATE_DIRECTOR_NAME || '';
// Google Calendar — creates a real event (with Google Meet link, both
// student and mentor invited) on the Center's own calendar once a
// mentorship BogPayment completes. Deliberately NOT requireEnv() — the app
// (and mentorship checkout) must still boot without this configured;
// services/googleCalendarService.ts just records calendarSyncError on the
// MentorshipBooking and never blocks payment/enrollment on it.
//
// Requires a Google Cloud service account with domain-wide delegation
// impersonating GOOGLE_CALENDAR_ID (Workspace Admin Console → Security →
// API Controls → Domain-wide Delegation, authorized for the
// https://www.googleapis.com/auth/calendar scope) — a plain OAuth client
// (like GOOGLE_CLIENT_ID above) cannot create events as another mailbox.
export const GOOGLE_CALENDAR_CLIENT_EMAIL = (process.env.GOOGLE_CALENDAR_CLIENT_EMAIL || '').trim();
// Service account private keys are typically pasted into hosting dashboards
// with literal "\n" sequences instead of real newlines — un-escape them,
// same failure mode as GEMINI_API_KEY/GOOGLE_CLIENT_ID above.
export const GOOGLE_CALENDAR_PRIVATE_KEY = (process.env.GOOGLE_CALENDAR_PRIVATE_KEY || '').trim().replace(/\\n/g, '\n');
export const GOOGLE_CALENDAR_ID = (process.env.GOOGLE_CALENDAR_ID || 'contact@cdc.org.ge').trim();
// Deliberately NOT requireEnv() — the app must still boot without an Azure
// OpenAI resource configured. This is the 4th-rung fallback in
// services/azureOpenAiService.ts, reached only once every model in the
// Gemini fallback chain (examProctoringService.ts / aiAgentService.ts) has
// already failed — a Google-wide Gemini outage no longer takes down exam
// generation/grading if this is set, same "optional until configured"
// pattern as GEMINI_API_KEY itself.
export const AZURE_OPENAI_API_KEY = (process.env.AZURE_OPENAI_API_KEY || '').trim();
export const AZURE_OPENAI_ENDPOINT = (process.env.AZURE_OPENAI_ENDPOINT || '').trim().replace(/\/$/, '');
// Falls back to the older AZURE_OPENAI_DEPLOYMENT name (no _NAME suffix) —
// that was the var this platform's Azure App Service was actually
// provisioned with before the naming was standardized to match
// azureOpenAiService.ts's convention (see utils/azureOpenai.ts's own audit-
// note comment). Without this fallback, a production environment whose
// Azure App Service Configuration was never updated to add the new name
// would have every Azure OpenAI call fail outright (empty deployment ->
// every region 404s -> the "AI service temporarily overloaded" message the
// admin blog generator surfaces) the moment this codebase started requiring
// the new name — this is a defensive backward-compat shim, not a style
// preference; do not remove it without confirming the real Azure resource's
// App Service Configuration actually has AZURE_OPENAI_DEPLOYMENT_NAME set.
export const AZURE_OPENAI_DEPLOYMENT_NAME = (process.env.AZURE_OPENAI_DEPLOYMENT_NAME || process.env.AZURE_OPENAI_DEPLOYMENT || '').trim();
// Azure OpenAI requires an explicit API version per request — unlike Gemini,
// there's no "-latest" alias, so this is pinned to a known-GA version rather
// than guessed. Override via env if your deployment needs a different one.
export const AZURE_OPENAI_API_VERSION = (process.env.AZURE_OPENAI_API_VERSION || '2024-10-21').trim();
// DALL-E 3 image generation — a separate Azure OpenAI deployment from
// AZURE_OPENAI_DEPLOYMENT_NAME above (image and chat models are always
// distinct deployments on the same resource), reusing the same
// API_KEY/ENDPOINT. Deliberately NOT requireEnv() — same "optional until
// configured" posture as every other AI provider here; see
// aiAgentService.generateCoverImage's own comment for what it falls back
// to when this is unset. The Images API requires its own api-version
// (chat completions and image generation are versioned independently on
// Azure OpenAI, and don't always share a GA date) — pinned separately
// rather than reusing AZURE_OPENAI_API_VERSION so bumping one doesn't
// silently risk breaking the other.
export const AZURE_OPENAI_DALLE_DEPLOYMENT_NAME = (process.env.AZURE_OPENAI_DALLE_DEPLOYMENT_NAME || '').trim();
export const AZURE_OPENAI_DALLE_API_VERSION = (process.env.AZURE_OPENAI_DALLE_API_VERSION || '2024-04-01-preview').trim();

// Embedding deployment for the AI Course Mentor's document search
// (services/courseMentorAgent/embeddings.ts), e.g. text-embedding-3-small on
// the same resource as AZURE_OPENAI_DEPLOYMENT_NAME. Optional: when unset the
// mentor falls back to keyword retrieval, so nothing breaks before it exists.
export const AZURE_OPENAI_EMBEDDING_DEPLOYMENT = (process.env.AZURE_OPENAI_EMBEDDING_DEPLOYMENT || '').trim();

// gpt-image-2 (Children's Book generator, Phase 1 smoke test) — a THIRD,
// fully separate Azure OpenAI resource ("cdc-book-images", own key/
// endpoint/deployment) addressed via the newer "v1" data-plane surface
// (POST {endpoint}/openai/v1/images/generations?api-version=preview), the
// same surface services/azureChatCompletionService.ts's secondary resource
// already uses — see services/azureImageService.ts. Deliberately NOT
// requireEnv(): optional until a human adds the key, same "unconfigured
// until set" posture as every other AI provider here.
export const AZURE_IMAGE_ENDPOINT = (process.env.AZURE_IMAGE_ENDPOINT || '').trim();
export const AZURE_IMAGE_API_KEY = (process.env.AZURE_IMAGE_API_KEY || '').trim();
export const AZURE_IMAGE_DEPLOYMENT = (process.env.AZURE_IMAGE_DEPLOYMENT || '').trim();

// Azure AI Content Safety ("cdc-content-safety", westeurope) — screens the
// coloring-page tool's topic text and finished images for sexual, hate,
// violence and self-harm content. Optional like every AI provider here:
// when unset the coloring tool refuses to generate (fails closed).
export const AZURE_CONTENT_SAFETY_ENDPOINT = (process.env.AZURE_CONTENT_SAFETY_ENDPOINT || '').trim().replace(/\/+$/, '');
export const AZURE_CONTENT_SAFETY_KEY = (process.env.AZURE_CONTENT_SAFETY_KEY || '').trim();

// Secondary Azure OpenAI resource (a separate region/deployment) — see
// services/azureChatCompletionService.ts's multi-region failover. On the
// newer Azure OpenAI "v1" API surface, so it's addressed with the plain
// OpenAI SDK client (baseURL + apiKey), not the AzureOpenAI class the
// primary resource above uses (which needs a separate api-version/
// deployment-binding config that surface doesn't use). Deliberately NOT
// requireEnv() — same "optional until configured" posture as every other
// AI provider here; failover is skipped (not an error) when unset.
export const AZURE_OPENAI_KEY_SECONDARY = (process.env.AZURE_OPENAI_KEY_SECONDARY || '').trim();
export const AZURE_OPENAI_ENDPOINT_SECONDARY = (process.env.AZURE_OPENAI_ENDPOINT_SECONDARY || '').trim().replace(/\/$/, '');
// Deployment/model name on the secondary resource — falls back to the
// primary's AZURE_OPENAI_DEPLOYMENT_NAME when unset, since a matching
// multi-region setup commonly names both deployments the same.
export const AZURE_OPENAI_DEPLOYMENT_NAME_SECONDARY = (process.env.AZURE_OPENAI_DEPLOYMENT_NAME_SECONDARY || '').trim();
// Stripe Checkout — the international (USD/EUR) counterpart to BOG (GEL/ka
// users), see services/stripePaymentService.ts. Deliberately NOT
// requireEnv() — same "optional until configured" posture as BOG/Bunny/
// Gemini above; Stripe checkout routes respond 501 until this is set.
// No Admin Panel DB fallback (unlike BogSettings) — Stripe keys aren't
// rotated per-deployment the way BOG merchant credentials are.
export const STRIPE_SECRET_KEY = cleanEnv(process.env.STRIPE_SECRET_KEY);
// Signing secret for the /api/payments/stripe/webhook endpoint (Stripe
// Dashboard -> Developers -> Webhooks -> your endpoint -> Signing secret,
// or `stripe listen`'s printed secret for local dev). Required for the
// webhook to verify authenticity — see stripe.webhooks.constructEvent in
// routes/stripePayments.ts.
export const STRIPE_WEBHOOK_SECRET = cleanEnv(process.env.STRIPE_WEBHOOK_SECRET);
// Every priced entity (Course/DigitalProduct/Gig bid/mentorHourlyRate) is
// stored in GEL only — there is no live FX-rate service anywhere in this
// codebase. Rather than add a new external FX API dependency, Stripe
// checkout converts using this manually-set, admin-configurable rate
// (defaults match the approximate values already used by the Frontend cart
// mockup). This is NOT live market FX — update it periodically by hand, or
// wire in a real rate provider before this sees meaningful volume.
export const STRIPE_GEL_TO_USD_RATE = Number(process.env.STRIPE_GEL_TO_USD_RATE || '0.36');
export const STRIPE_GEL_TO_EUR_RATE = Number(process.env.STRIPE_GEL_TO_EUR_RATE || '0.33');
// Azure AI Speech (Cognitive Services) — text-to-speech for the Media
// Studio tool's voice narration feature (services/azureSpeechService.ts).
// Deliberately NOT requireEnv() — same "optional until configured, 501
// until set" posture as every other paid AI provider above; the /api/tts
// routes respond 501 until both of these are set. A Speech resource's
// region (e.g. "westeurope") is required alongside the key — unlike
// Gemini's single global endpoint, Azure Speech is called per-region.
export const AZURE_SPEECH_KEY = cleanEnv(process.env.AZURE_SPEECH_KEY);
export const AZURE_SPEECH_REGION = cleanEnv(process.env.AZURE_SPEECH_REGION);
// Children's Book audio narration voices (services/bookNarrationProviders.ts)
// — optional, with defaults. AZURE_SPEECH_VOICE is the Georgian (KA) book
// voice; AZURE_SPEECH_VOICE_EN is used for English books. Any Azure Neural
// voice short name works (e.g. ka-GE-GiorgiNeural); its locale is derived
// from the name's first two segments.
export const AZURE_SPEECH_VOICE = cleanEnv(process.env.AZURE_SPEECH_VOICE) || 'ka-GE-EkaNeural';
export const AZURE_SPEECH_VOICE_EN = cleanEnv(process.env.AZURE_SPEECH_VOICE_EN) || 'en-US-JennyNeural';
// Simli live video avatar (services/liveAvatar). Server-only: the API key
// never reaches the browser — it mints a short-lived session token instead.
// Both optional; /api/live-avatar answers 501 until they are set.
export const SIMLI_API_KEY = cleanEnv(process.env.SIMLI_API_KEY);
export const SIMLI_FACE_ID = cleanEnv(process.env.SIMLI_FACE_ID);
// Children's Book product (Phase 5+/Batch A+) — controls whether AI calls
// (story plan/character preview/final generation) are mocked locally
// instead of hitting real Azure. Mocking is HARD-forced in production
// regardless of this value; only a non-production process can ever set
// BOOK_FORCE_REAL_AI=true to intentionally use real Azure during manual
// testing (see services/bookMockConfig.ts).
export const BOOK_FORCE_REAL_AI = process.env.BOOK_FORCE_REAL_AI === 'true';
// Enables POST /api/childrens-books/:id/payment/dev-simulate, a route that
// marks a book's PENDING payment COMPLETED without a real BOG/Stripe
// charge — for local wizard QA only. Requires NODE_ENV !== 'production' AND
// this flag, so it can never be enabled by accident in a deployed
// environment (see services/bookMockConfig.ts / routes/childrensBook.ts).
export const ENABLE_BOOK_DEV_PAYMENT_SIMULATION = process.env.ENABLE_BOOK_DEV_PAYMENT_SIMULATION === 'true';
// Whether Children's Book PDFs/preview images go to the real private Azure
// Blob container (privateBlobStorage.ts) or a local-disk fallback
// (bookStorageService.ts). Hard-forced true in production; opt-in
// elsewhere, since DefaultAzureCredential (Managed Identity) generally
// cannot authenticate from a developer machine without its own `az login`
// / service-principal env vars, which this feature doesn't want to require
// just to run the wizard locally.
export const BOOK_USE_CLOUD_STORAGE = process.env.BOOK_USE_CLOUD_STORAGE === 'true';
// Children's Book QA payment discount (BOOK_QA_DISCOUNT_BOOK_ID /
// BOOK_QA_DISCOUNT_AMOUNT_TETRI) — lets ONE specific, operator-named
// BookProject be charged a reduced real amount during a controlled local
// BOG payment test, without touching the real 15 GEL list price anywhere
// (BookProject.priceGel, the DB CHECK constraint, and every other
// checkout stay at 1500 tetri). Deliberately NOT re-exported as a frozen
// constant here — see services/bookMockConfig.ts's resolveBookPayableAmountTetri(),
// which reads process.env directly (and hard-forces this off in
// production) for its own stated reason.

// Shared Azure AI gateway (services/aiGateway/): which chat deployment each
// tier uses and the per-deployment quota the gateway paces itself against.
// Both deployments fall back to AZURE_OPENAI_DEPLOYMENT_NAME, so leaving them
// unset keeps today's single-deployment behaviour. Limits are the Azure
// quota as configured on the deployment; the gateway works to 85% of it.
export const AZURE_OPENAI_MAIN_DEPLOYMENT = (process.env.AZURE_OPENAI_MAIN_DEPLOYMENT || '').trim();
export const AZURE_OPENAI_MINI_DEPLOYMENT = (process.env.AZURE_OPENAI_MINI_DEPLOYMENT || '').trim();
function positiveNumberEnv(key: string, fallback: number | undefined): number | undefined {
  const n = Number(process.env[key]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
export const AZURE_TPM_MAIN = positiveNumberEnv('AZURE_TPM_MAIN', 30_000) as number;
export const AZURE_TPM_MINI = positiveNumberEnv('AZURE_TPM_MINI', 60_000) as number;
// Optional: no requests-per-minute cap unless set.
export const AZURE_RPM_MAIN = positiveNumberEnv('AZURE_RPM_MAIN', undefined);
export const AZURE_RPM_MINI = positiveNumberEnv('AZURE_RPM_MINI', undefined);
export const AZURE_IMAGE_RPM = positiveNumberEnv('AZURE_IMAGE_RPM', 3) as number;

// STUDIO_CLI_TOKEN (Studio pipeline CLI, Backend/scripts/studio.ts) is read
// per request in middleware/studioCliAuth.ts, not here: ignored unless it is
// at least 32 characters.
