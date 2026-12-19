// Must be the very first import of all — Sentry needs to patch Node's core
// modules (http, etc.) before anything else requires them. See
// instrument.ts's own comment for why this can't just be folded into the
// two lines below.
import './instrument';
// Must be the first import after that: patches Express's router so rejected
// promises in async route handlers reach errorHandler below instead of
// crashing the process.
import 'express-async-errors';
import express from 'express';
import languageTeacherRoutes from './routes/languageTeacher'; // Add this import
import cors from 'cors';
import { buildAllowedOriginPatterns, originMatches } from './config/corsOrigins';
import path from 'path';
import swaggerUi from 'swagger-ui-express';
import * as Sentry from '@sentry/node';
import authRoutes from './routes/auth';
import courseRoutes from './routes/courses';
import { adminCourseDeletionRouter } from './routes/courses/catalog';
import readinessPassportRoutes from './routes/readinessPassport';
import liveClassroomRoutes from './routes/liveClassroom';
import { createLearningRatingsRouter } from './routes/learningRatings';
import trainingGuideRoutes from './routes/trainingGuides';
import adminTrainingGuideRoutes from './routes/admin/adminTrainingGuides';
import iakoRoutes from './routes/iako';
import adminIakoRoutes from './routes/admin/adminIako';
import adminAccessGrantRoutes from './routes/admin/adminAccessGrants';
import adminToolAccessRoutes from './routes/admin/adminToolAccess';
import adminLiveTrainingEnrollmentRoutes from './routes/admin/adminLiveTrainingEnrollments';
import liveTrainingInviteRoutes from './routes/liveTrainingInvites';
import adminTrainerRoutes from './routes/admin/adminTrainers';
import adminLiveTrainingTrainerRoutes from './routes/admin/adminLiveTrainingTrainers';
import trainerWorkspaceRoutes from './routes/trainerWorkspace';
import digitalToolRoutes from './routes/digitalTools';
import toolAccessRoutes from './routes/toolAccess';
import orderRoutes from './routes/orders';
import { securityHeaders } from './middleware/securityHeaders';
import uploadRoutes from './routes/upload';
import gigsRoutes from './routes/gigs';
import vacanciesRoutes from './routes/vacancies';
import adminRoutes from './routes/admin/admin';
import adminPanelRoutes from './routes/admin/adminPanel';
import walletRoutes from './routes/wallet';
import blogRoutes from './routes/blog';
import tutorialRoutes from './routes/tutorials';
import liveTrainingRoutes from './routes/liveTrainings';
import careerQuizRoutes from './routes/careerQuiz';
import adminLiveTrainingRoutes from './routes/admin/adminLiveTrainings';
import adminBlogRoutes from './routes/admin/adminBlog';
import reviewRoutes from './routes/reviews';
import directOfferRoutes from './routes/directOffers';
import messageRoutes from './routes/messages';
import chatRequestRoutes from './routes/chatRequests';
import cronRoutes from './routes/cron';
import { registerCmo } from './services/cmo/runtime';
import billingRoutes from './routes/billing';
import paymentRoutes from './routes/payments';
import stripePaymentRoutes from './routes/stripePayments';
import forumRoutes from './routes/forum';
import adminForumRoutes from './routes/admin/adminForum';
import mentorshipRoutes from './routes/mentorship';
import adminFinanceRoutes from './routes/admin/adminFinance';
import adminI18nRoutes from './routes/admin/adminI18n';
import adminSystemToolsRoutes from './routes/admin/adminSystemTools';
import adminAnalyticsRoutes from './routes/admin/adminAnalytics';
import trackRoutes from './routes/track';
import adminCommissionsRoutes from './routes/admin/adminCommissions';
import commissionsRoutes from './routes/commissions';
import adminPayoutsRoutes from './routes/admin/adminPayouts';
import adminDisputesRoutes from './routes/admin/adminDisputes';
import adminExamProctoringRoutes from './routes/admin/adminExamProctoring';
import adminMentorshipRoutes from './routes/admin/adminMentorship';
import adminCourseAgentRoutes from './routes/admin/adminCourseAgent';
import adminReadyCoursesRoutes from './routes/admin/adminReadyCourses';
import courseAgentRoutes from './routes/courseAgent';
import adminTranslateRoutes from './routes/admin/adminTranslate';
import courseProctoringRoutes from './routes/courseProctoring';
import adminCourseProctoringRoutes from './routes/admin/adminCourseProctoring';
import adminCopilotRoutes from './routes/admin/adminCopilot';
import { runDueRefreshes } from './services/courseKnowledge';
import mentorApplicationRoutes from './routes/mentorApplications';
import adminMentorApplicationRoutes from './routes/admin/adminMentorApplications';
import instructorCourseRoutes from './routes/instructorCourses';
import instructorMaterialRoutes from './routes/instructor/materials';
import adminCourseModerationRoutes from './routes/admin/adminCourseModeration';
import hrSupportRoutes from './routes/hrSupport';
import adminHRSupportRoutes from './routes/admin/adminHRSupport';
import adminMessagesRoutes from './routes/admin/adminMessages';
import adminChatModerationRoutes from './routes/admin/adminChatModeration';
import siteContentRoutes from './routes/siteContent';
import tutorialRecorderWorkerRoutes from './routes/tutorialRecorderWorker';
import adminCmsRoutes from './routes/admin/adminCms';
import adminSidebarConfigRoutes from './routes/admin/adminSidebarConfig';
import adminMediaUploadRoutes from './routes/admin/adminMediaUploads';
import qrUploadRoutes from './routes/qrUploads';
import qrFileRoutes from './routes/qrFiles';
import qrViewerRoutes from './routes/qrViewer';
import adminQrUploadRoutes from './routes/admin/adminQrUploads';
import adminAiaRoutes from './routes/admin/adminAia';
import studioRoutes from './routes/studio';
import adminStudioRoutes from './routes/admin/adminStudio';
import adminCompaniesRoutes from './routes/admin/adminCompanies';
import adminVerificationsRoutes from './routes/admin/adminVerifications';
import aiRoutes from './routes/ai';
import agentsRoutes from './routes/agents';
import ttsRoutes from './routes/tts';
import liveAvatarRoutes from './routes/liveAvatar';
import aiaTeacherRoutes from './routes/aiaTeacher';
import aiaDemoRoutes from './routes/aiaDemo';
import officeTutorRoutes from './routes/officeTutor';
import aiaPlanRoutes from './routes/aiaPlans';
import { purgeOldChatMessages } from './services/aiaPlan/retention';
import mediaStudioRoutes from './routes/mediaStudio';
import { requireToolVisible } from './middleware/toolVisibility';
import chatApiRoutes from './routes/chatApi';
import adminPromosRoutes from './routes/admin/adminPromos';
import adminProjectsRoutes from './routes/admin/adminProjects';
import projectsRoutes from './routes/projects';
import successStoriesRoutes from './routes/successStories';
import adminSuccessStoriesRoutes from './routes/admin/adminSuccessStories';
import teamRoutes from './routes/team';
import trainersRoutes from './routes/trainers';
import adminTeamRoutes from './routes/admin/adminTeam';
import adminNfcCardRoutes from './routes/admin/adminNfcCards';
import adminOfficeTutorRoutes from './routes/admin/adminOfficeTutor';
import publicNfcCardRoutes from './routes/publicNfcCards';
import studioCasesRoutes from './routes/studioCases';
import adminStudioCasesRoutes from './routes/admin/adminStudioCases';
import adminKnowledgeRoutes from './routes/admin/adminKnowledge';
import adminAiAgentsRoutes from './routes/admin/adminAiAgents';
import freelancerExamRoutes from './routes/freelancerExam';
import skillTestsRoutes from './routes/skillTests';
import invoicesRoutes from './routes/invoices';
import notificationRoutes from './routes/notifications';
import updateEmailRoutes from './routes/updateEmails';
import adminUpdateAnnouncementRoutes from './routes/admin/adminUpdateAnnouncements';
import learningTrialRoutes from './routes/learningTrial';
import skillDiagnosticRoutes from './routes/skillDiagnostic';
import personalCoursesRoutes from './routes/personalCourses';
import englishVoiceRoutes from './routes/englishVoice';
import adminNotificationRoutes from './routes/admin/adminNotifications';
import productRoutes from './routes/products';
import adminProductRoutes from './routes/admin/adminProducts';
import adminProductTemplateRoutes from './routes/admin/adminProductTemplates';
import designRoutes from './routes/designs';
import adminProductAgentRoutes from './routes/admin/adminProductAgent';
import adminBookStudioRoutes from './routes/admin/bookStudio';
import adminProductStudioRoutes from './routes/admin/adminProductStudio';
import adminVideoTutorialsRoutes from './routes/admin/adminVideoTutorials';
import videoTutorialsPublicRoutes from './routes/videoTutorialsPublic';
import adminStudioPipelineRoutes from './routes/admin/adminStudioPipeline';
import etsyOAuthCallbackRoutes from './routes/etsyOAuthCallback';
import studioDownloadRoutes from './routes/studioDownload';
import adminOpportunitiesRoutes from './routes/admin/adminOpportunities';
import adminMarketingRoutes from './routes/admin/adminMarketing';
import adminMarketingPlannerRoutes from './routes/admin/adminMarketingPlanner';
import creatorMarketingRoutes from './routes/creatorMarketing';
import productReviewRoutes from './routes/productReviews';
import adminProductReviewRoutes from './routes/admin/adminProductReviews';
import promoRoutes from './routes/promos';
import giftCardRoutes from './routes/giftCards';
import adminGiftCardRoutes from './routes/admin/adminGiftCards';
import etsyAccessRoutes from './routes/etsyAccess';
import adminEtsyAccessRoutes from './routes/admin/adminEtsyAccess';
import adminAccessPdfRoutes from './routes/admin/adminAccessPdf';
import aiAgentsSuiteRoutes from './routes/aiAgentsSuite';
import englishTutorRoutes from './routes/englishTutor';
import adminEnglishTutorRoutes from './routes/admin/adminEnglishTutor';
import educatorHubRoutes from './routes/educatorHub';
import educatorHubEssayRoutes from './routes/educatorHubEssays';
import educatorHubToolRoutes from './routes/educatorHubTools';
import educatorHubMaterialRoutes from './routes/educatorHubMaterials';
import courseMentorRoutes from './routes/courseMentor';
import courseMentorLearnRoutes from './routes/courseMentorLearn';
import teacherQuizRoutes from './routes/teacherQuiz';
import childrensBookRoutes from './routes/childrensBook';
import childrensBookEditRoutes from './routes/childrensBookEdit';
import coloringPageRoutes from './routes/coloringPages';
import aiCreditsRoutes from './routes/aiCredits';
import cncDxfRoutes from './routes/cncDxf';
import audioStudioRoutes from './routes/audioStudio';
import bookAnimationRoutes from './routes/bookAnimation';
import { resumeBookAnimations } from './services/childrensBook/bookAnimationService';
import examProctoringRoutes from './routes/examProctoring';
import examEvidenceRoutes from './routes/examEvidence';
import proctoredPracticeRoutes from './routes/proctoredPractice';
import { errorHandler } from './middleware/errorHandler';
import { PORT } from './utils/env';
import { autoApproveOverdueGigs } from './services/marketplace/gigApprovalService';
import { cleanupExpiredDeletedAccounts } from './services/account/accountCleanupService';
import { pauseExpiredTrialAgents } from './services/ai/agentBillingService';
import { rolloverActiveBillingPeriods, sweepTrialEndingWarnings, sweepRenewalReminders } from './services/payments/billingService';
import { sweepExpiredTutorSubscriptions } from './services/educator/englishTutorSubscriptionService';
import { sweepMentorPassReminders } from './services/courseMentorAgent/seats/passReminders';
import { cancelAbandonedMentorshipBookings } from './services/learning/mentorAvailabilityService';
import { autoReleaseMentorshipEscrows } from './services/payments/mentorshipEscrowService';
import { autoReleaseHRSupportEscrows } from './services/payments/hrSupportEscrowService';
import { expireOverdueVacancies } from './services/marketplace/listingExpiryService';
import { reconcilePendingPayments } from './services/payments/paymentReconciliationService';
import { resumePendingFinalGenerations, recoverStalledBooks } from './services/childrensBook/bookFinalGenerationService';

// ============================================================
// PROCESS-LEVEL SAFETY NET
//
// express-async-errors (imported first, above) already catches a rejected
// promise thrown INSIDE a route handler and routes it to errorHandler below
// — that's the normal, expected path for an AI call failing mid-request,
// and every AI-calling route in this codebase already wraps its call in a
// try/catch on top of that. This net exists for what neither of those cover:
// a rejection from a fire-and-forget call (a `.then()`/`.catch()` chain
// with a bug, a promise nobody awaited) or a genuinely uncaught exception
// happening outside any request — Node's default behavior for either is to
// crash the entire process, taking down every in-flight request with it.
// Logging and continuing is the right tradeoff for THIS app specifically:
// every route already treats a missing/failed AI response as a clean
// user-facing error rather than assuming success, so a stray rejection
// elsewhere reflects a bug in one feature, not corrupted process-wide state
// that would make continuing to serve other requests unsafe.
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection] Non-fatal — logged and ignored:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException] Non-fatal — logged and ignored:', err);
});

declare global {
  namespace Express {
    interface Request {
      // Raw request body bytes, needed to verify the BOG `Callback-Signature`
      // header (see routes/payments/) — re-serializing req.body with
      // JSON.stringify can reorder/reformat fields and break the signature.
      rawBody?: Buffer;
    }
  }
}

const app = express();
// Azure App Service terminates TLS and proxies every request through its own
// front-end — without this, req.ip resolves to that proxy's address for
// every single client, not the real caller. That silently breaks every
// IP-keyed rate limiter in this app (routes/ai.ts course tutor, chatApi.ts,
// studio.ts) into one shared bucket across all users instead of a per-user
// one, so a handful of concurrent users can exhaust it and start seeing
// legitimate first-time requests rejected. `1` trusts exactly one hop
// (Azure's own front-end), matching the actual deployment topology.
app.set('trust proxy', 1);

// Security audit F8: baseline response headers on every API answer, and no "X-Powered-By: Express" banner.
app.disable('x-powered-by');
app.use(securityHeaders);

// Same FRONTEND_URL fallback pattern as auth.ts/payments.ts/emailService.ts,
// plus ADDITIONAL_CORS_ORIGINS for any other domain that needs to call this
// API from a browser (comma-separated, e.g. a staging preview URL, or a
// `*.vercel.app` wildcard to cover every Vercel preview deployment — each
// one gets its own unique subdomain, so listing them individually doesn't
// scale) — unset by default. Auth is a Bearer token in the Authorization
// header, not a cookie (see Frontend's apiClient.ts), so this doesn't need
// `credentials`.
//
// AUDIT NOTE (fixed): the apex ('https://cdc.org.ge') used to be the only
// hardcoded entry, with FRONTEND_URL (an Azure App Setting) supplying
// whatever else was needed — but FRONTEND_URL was itself set to the bare
// apex, so the list only ever contained 'https://cdc.org.ge' twice. Vercel
// actually serves the site at 'https://www.cdc.org.ge' (the apex 301s to
// it), so a real browser page load's Origin header is the www host — every
// single client-side call from apiClient.ts (register/login/career-quiz
// submit/course fetches/everything) was hitting this origin check, getting
// `callback(new Error('Not allowed by CORS'))`, and surfacing to the
// browser as a bare 500 "Server error" (see middleware/errorHandler.ts —
// only errors with an explicit .status get their real message through).
// Confirmed live in production, 2026-09-07 (curl with
// `-H "Origin: https://www.cdc.org.ge"` reproduced the 500 exactly; the
// docker log's own `[cors] Rejected origin` line named the mismatch). Both
// the apex and www are now always allowed regardless of what FRONTEND_URL
// is set to, so this can't regress on an Azure App Settings drift alone —
// FRONTEND_URL should still be corrected there too (currently
// 'https://cdc.org.ge'), since it's also read elsewhere (auth.ts's email
// links, payments.ts's redirect URLs) where only one canonical host makes
// sense.
// The list itself (plus CNC_DXF_HOSTS for standalone app domains) and the
// origin matcher live in config/corsOrigins.ts.
const allowedOriginPatterns = buildAllowedOriginPatterns();

app.use(
  cors({
    origin: (origin, callback) => {
      // No Origin header at all means this isn't a browser request — a
      // server-to-server call (BOG's webhook, cron, curl) rather than
      // something CORS is meant to gate. Those still go through fine.
      if (!origin || allowedOriginPatterns.some((p) => originMatches(origin, p))) {
        return callback(null, true);
      }
      // Logged (not just silently rejected) — this is invisible from the
      // browser's own error message ("Failed to fetch" gives no hint it was
      // CORS specifically, let alone which origin was rejected), and a
      // rejected-origin wave usually means the frontend is being served from
      // a domain (e.g. a `www.` variant, a new preview URL) that was never
      // added to FRONTEND_URL/ADDITIONAL_CORS_ORIGINS — exactly the kind of
      // config drift that otherwise looks identical to "the API is down"
      // from the outside.
      console.error(`[cors] Rejected origin: ${origin} (allowed: ${allowedOriginPatterns.join(', ')})`);
      Sentry.captureMessage('CORS rejected an origin', {
        level: 'warning',
        tags: { cause: 'cors_origin_rejected' },
        extra: { origin, allowedOriginPatterns },
      });
      // .status set explicitly — errorHandler.ts only passes an error's real
      // .message to the client when .status is present, otherwise it masks
      // it as a generic 500 "Server error". A rejected origin is a genuine
      // 403 (Forbidden), not a server fault, and should read as one instead
      // of looking like an incident to whoever's debugging from the outside.
      const corsError = new Error('Not allowed by CORS') as Error & { status: number };
      corsError.status = 403;
      callback(corsError);
    },
  })
);
// Design documents (editor saves, admin template uploads) can exceed the
// default 100 KB JSON limit — a multi-page planner is a few hundred KB. The
// services cap them at MAX_DESIGN_JSON_BYTES; this parser runs first so the
// global one below skips already-parsed bodies. The CNC studio's drawing board sends its strokes as JSON too.
app.use(['/api/designs', '/api/admin/product-templates', '/api/live-classroom', '/api/cnc-dxf'], express.json({ limit: '2mb' }));
// Personal Mentor: teachers may paste whole transcripts / articles as material.
// The pattern studio posts the admin's edited content (guide, size chart, listing copy) with every preview/build call.
app.use('/api/admin/product-studio', express.json({ limit: '1mb' }));
app.use('/api/course-mentor/courses', express.json({ limit: '3mb' }));
// Code Studio hand-ins: up to 150 KB of code (checked in personalCourseSchemas.ts), which JSON escaping makes larger than the 100 KB default.
// Only this one route: every other personal-course route keeps the 100 KB default.
app.use(/^\/api\/personal-courses\/lessons\/[^/]+\/code-submission\/?$/, express.json({ limit: '600kb' }));
app.use(express.json({ verify: (req, _res, buf) => { (req as express.Request).rawBody = buf; } }));
registerCmo(app);
// Local fallback store (no Bunny). A PDF opens in the browser (a QR made by Photos -> PDF, routes/qrUploads.ts) and is never sniffed as anything else.
app.use('/uploads', express.static(path.join(__dirname, '..', 'public', 'uploads'), {
  setHeaders: (res, filePath) => {
    if (filePath.toLowerCase().endsWith('.pdf')) res.set({ 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff' });
  },
}));

app.use('/api/auth', authRoutes);
app.use('/api/courses', createLearningRatingsRouter('course'));
app.use('/api/live-trainings', createLearningRatingsRouter('live-training'));
app.use('/api/live-trainings', trainingGuideRoutes);
app.use('/api/admin/live-trainings', adminTrainingGuideRoutes);
app.use('/api/iako', iakoRoutes);
app.use('/api/admin/iako', adminIakoRoutes);
app.use('/api/admin/access-grants', adminAccessGrantRoutes);
app.use('/api/admin/tool-access', adminToolAccessRoutes);
app.use('/api/admin/live-trainings', adminLiveTrainingEnrollmentRoutes);
app.use('/api/live-trainings/invites', liveTrainingInviteRoutes);
app.use('/api/admin/trainers', adminTrainerRoutes);
app.use('/api/admin/live-trainings', adminLiveTrainingTrainerRoutes);
app.use('/api/trainer', trainerWorkspaceRoutes);
app.use('/api/digital-tools', digitalToolRoutes);
app.use('/api/tool-access', toolAccessRoutes);
app.use('/api/courses', courseRoutes);
app.use('/api/admin/courses', adminCourseDeletionRouter);
app.use('/api', readinessPassportRoutes);
app.use('/api/live-classroom', express.json({ limit: '4mb' }), liveClassroomRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/admin/qr-uploads', adminQrUploadRoutes);
app.use('/api/qr-uploads', requireToolVisible('qr-generator'), qrUploadRoutes);
// Public short link inside a QR made from an uploaded file (counted, monthly traffic cap). Not tool-gated: printed codes keep working.
app.use('/q', qrFileRoutes);
// Public photo viewer data behind a QR made from photos (Frontend /qr/<id>). Not tool-gated either, for the same reason.
app.use('/api/qr-view', qrViewerRoutes);
app.use('/api/gigs', gigsRoutes);
app.use('/api/vacancies', vacanciesRoutes);
app.use('/api/admin-panel', adminPanelRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/blog', blogRoutes);
app.use('/api/tutorials', tutorialRoutes);
app.use('/api/live-trainings', liveTrainingRoutes);
app.use('/api/career-quiz', careerQuizRoutes);
app.use('/api/admin/live-trainings', adminLiveTrainingRoutes);
app.use('/api/admin/blog', adminBlogRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/direct-offers', directOfferRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/chat-requests', chatRequestRoutes);
app.use('/api/cron', cronRoutes);
app.use('/api/billing', billingRoutes);
// Camera frames kept with a violation. Mounted first so its candidate-token and owner routes never meet the proctoring tool-access gate.
app.use('/api/exam-proctoring/evidence', examEvidenceRoutes);
app.use('/api/exam-proctoring', examProctoringRoutes);
app.use('/api/proctored-practice', requireToolVisible('proctoring'), proctoredPracticeRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/payments/stripe', stripePaymentRoutes);
app.use('/api/forum', forumRoutes);
app.use('/api/admin/forum', adminForumRoutes);
app.use('/api/mentorship', mentorshipRoutes);
app.use('/api/admin/finance', adminFinanceRoutes);
app.use('/api/admin/i18n', adminI18nRoutes);
app.use('/api/admin/system-tools', adminSystemToolsRoutes);
app.use('/api/admin/finance/payouts', adminPayoutsRoutes);
app.use('/api/admin/analytics', adminAnalyticsRoutes);
app.use('/api/track', trackRoutes);
app.use('/api/admin/commissions', adminCommissionsRoutes);
app.use('/api/commissions', commissionsRoutes);
app.use('/api/admin/disputes', adminDisputesRoutes);
app.use('/api/admin/exam-proctoring', adminExamProctoringRoutes);
app.use('/api/admin/mentorship', adminMentorshipRoutes);
app.use('/api/admin/course-agent', adminCourseAgentRoutes);
app.use('/api/admin/ready-courses', adminReadyCoursesRoutes);
app.use('/api/admin/translate-fields', adminTranslateRoutes);
app.use('/api/course-agent', courseAgentRoutes);
// Focus Guard for individual AI-agent courses (browser signals + event log, no AI cost) - see routes/courseProctoring.ts.
app.use('/api/admin/course-proctoring', adminCourseProctoringRoutes);
app.use('/api/course-proctoring', courseProctoringRoutes);
app.use('/api/admin/copilot', adminCopilotRoutes);
app.use('/api/hr-support', hrSupportRoutes);
app.use('/api/admin/hr-support', adminHRSupportRoutes);
app.use('/api/admin/messages', adminMessagesRoutes);
app.use('/api/admin/chat-moderation', adminChatModerationRoutes);
app.use('/api/site-content', siteContentRoutes);
app.use('/api/admin/cms', adminCmsRoutes);
app.use('/api/admin/sidebar-config', adminSidebarConfigRoutes);
app.use('/api/admin/media', adminMediaUploadRoutes);
app.use('/api/admin/aia', adminAiaRoutes);
app.use('/api/studio', studioRoutes);
app.use('/api/admin/studio', adminStudioRoutes);
app.use('/api/admin/companies', adminCompaniesRoutes);
app.use('/api/admin/individual-verifications', adminVerificationsRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/tts', ttsRoutes);
// Simli live video avatar (closed test, admin tier) — see routes/liveAvatar.ts.
app.use('/api/live-avatar', liveAvatarRoutes);
// Aia 4-skill language teacher (same closed-test gate as /api/live-avatar) — see routes/aiaTeacher.ts.
// (/api/language-teacher below is the older public Smart Reader — a different feature.)
app.use('/api/aia-teacher', aiaTeacherRoutes);
// Aia "Lego architect" stage demo (voice orb + live course canvas; same gate, no Simli) — see routes/aiaDemo.ts.
app.use('/api/aia-demo', aiaDemoRoutes);
// CDC Office Tutor browser extension help chat — 503 unless OFFICE_TUTOR_CHAT_ENABLED=true AND the admin switch is on; see routes/officeTutor.ts.
app.use('/api/office-tutor', officeTutorRoutes);
// Saved personal learning plans of that page (progress, pause/resume, conversation) - see routes/aiaPlans.ts.
app.use('/api/aia-plan', aiaPlanRoutes);
app.use('/api/media-studio', requireToolVisible('media-studio'), mediaStudioRoutes);
// CDC Business AI — /api/agents is the authenticated dashboard-facing CRUD
// (config, knowledge base, analytics); /api/v1/chat is the public,
// unauthenticated endpoint the embeddable widget calls directly from
// third-party sites (see routes/chatApi.ts for its own CORS/rate-limit
// posture — deliberately outside the app's normal auth model).
app.use('/api/agents', agentsRoutes);
app.use('/api/v1', chatApiRoutes);
app.use('/api/v1/success-stories', successStoriesRoutes);
app.use('/api/admin/promos', adminPromosRoutes);
app.use('/api/admin/gift-cards', adminGiftCardRoutes);
app.use('/api/admin/etsy-access', adminEtsyAccessRoutes);
app.use('/api/admin/access-pdf', adminAccessPdfRoutes);
app.use('/api/admin/projects', adminProjectsRoutes);
app.use('/api/admin/success-stories', adminSuccessStoriesRoutes);
app.use('/api/team', teamRoutes);
app.use('/api/trainers', trainersRoutes);
app.use('/api/admin/team', adminTeamRoutes);
// Digital NFC business cards: public + unlisted card data / vCard by secret token, and the admin manager - see routes/publicNfcCards.ts.
app.use('/api/public/nfc-cards', publicNfcCardRoutes);
app.use('/api/admin/nfc-cards', adminNfcCardRoutes);
app.use('/api/admin/office-tutor', adminOfficeTutorRoutes);
app.use('/api/studio/cases', studioCasesRoutes);
app.use('/api/admin/studio/cases', adminStudioCasesRoutes);
app.use('/api/admin/knowledge', adminKnowledgeRoutes);
app.use('/api/admin/ai-agents', adminAiAgentsRoutes);
app.use('/api/freelancer-exam', freelancerExamRoutes);
app.use('/api/skill-tests', skillTestsRoutes);
app.use('/api/invoices', invoicesRoutes);
// Update-mail preferences + the public unsubscribe links are mounted FIRST: notificationRoutes below requires a
// login for every path, and a mail client's one-click unsubscribe has none.
app.use('/api/notifications', updateEmailRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/learning-trial', learningTrialRoutes);
app.use('/api/skill-diagnostic', skillDiagnosticRoutes);
// "Lego Aia": the learner's own AI-built courses with a priority (focus / active / backlog) + the in-lesson mentor - see routes/personalCourses.ts.
app.use('/api/personal-courses', personalCoursesRoutes);
// Voice practice (drill + roleplay) with the AI English mentor for English-course lessons; speech stays in the browser.
app.use('/api/english-voice', englishVoiceRoutes);
app.use('/api/admin/notifications', adminNotificationRoutes);
app.use('/api/admin/update-announcements', adminUpdateAnnouncementRoutes);
app.use('/api/products', productRoutes);
app.use('/api/admin/products', adminProductRoutes);
app.use('/api/admin/product-templates', adminProductTemplateRoutes);
app.use('/api/designs', designRoutes);
app.use('/api/admin/product-agent', adminProductAgentRoutes);
app.use('/api/admin/book-studio', adminBookStudioRoutes);
app.use('/api/admin/product-studio', adminProductStudioRoutes);
app.use('/api/public/video-tutorials', videoTutorialsPublicRoutes);
app.use('/api/admin/video-tutorials', adminVideoTutorialsRoutes);
app.use('/api/video-tutorials/recorder', tutorialRecorderWorkerRoutes); // the recorder job's own calls (worker key, no user)
app.use('/api/admin/studio-pipeline', adminStudioPipelineRoutes);
app.use('/api/integrations/etsy', etsyOAuthCallbackRoutes);
app.use('/api/studio-download', studioDownloadRoutes);
app.use('/api/admin/opportunities', adminOpportunitiesRoutes);
app.use('/api/admin/marketing', adminMarketingRoutes);
app.use('/api/admin/marketing-planner', adminMarketingPlannerRoutes);
app.use('/api/product-reviews', productReviewRoutes);
app.use('/api/admin/product-reviews', adminProductReviewRoutes);
// Deliberately last among the /api/admin/* mounts — this is the ONLY
// generically-prefixed one (all its siblings above are specific sub-paths
// like /api/admin/knowledge). Express tries mounted routers in registration
// order and this one's own router.use(authenticate, requireAdminRole(...))
// runs unconditionally for anything starting with /api/admin, so mounting
// it first would intercept every request to the more specific routers
// above — including their public, no-auth-required routes (adminKnowledge's
// GET / and adminAiAgents' GET /homepage-config, both fetched by anonymous
// homepage visitors) — before Express ever got to try them.
app.use('/api/language-teacher', languageTeacherRoutes); // Add this line
app.use('/api/admin', adminRoutes);
app.use('/api/promos', promoRoutes);
app.use('/api/gift-cards', giftCardRoutes);
app.use('/api/etsy-access', etsyAccessRoutes);
app.use('/api/projects', projectsRoutes);
app.use('/api/ai-agents', aiAgentsSuiteRoutes);
app.use('/api/english-tutor', requireToolVisible('english-tutor'), englishTutorRoutes);
app.use('/api/admin/english-tutor', adminEnglishTutorRoutes);
// Mounted before the hub router so /essays/* is not shadowed by it.
app.use('/api/educator-hub/essays', requireToolVisible('educator-hub'), educatorHubEssayRoutes);
app.use('/api/educator-hub/tools', requireToolVisible('educator-hub'), educatorHubToolRoutes);
// Materials stay readable even if the hub is hidden, so nobody loses their work.
app.use('/api/educator-hub/materials', educatorHubMaterialRoutes);
app.use('/api/educator-hub', requireToolVisible('educator-hub'), educatorHubRoutes);
app.use('/api/course-mentor/learn', courseMentorLearnRoutes);
// No requireToolVisible here: the tool is open to every approved teacher (free plan limits in seats/teacherQuota.ts).
app.use('/api/course-mentor', courseMentorRoutes);
app.use('/api/quiz', teacherQuizRoutes);
// requireToolVisible: blocks writes when an admin set the tool to "Admin only" (middleware/toolVisibility.ts).
app.use('/api/childrens-books', requireToolVisible('childrens-book'), bookAnimationRoutes);
app.use('/api/childrens-books', childrensBookRoutes);
app.use('/api/childrens-books', requireToolVisible('childrens-book'), childrensBookEditRoutes);
app.use('/api/coloring-pages', coloringPageRoutes);
app.use('/api/ai-credits', aiCreditsRoutes);
app.use('/api/cnc-dxf', cncDxfRoutes);
app.use('/api/audio-studio', audioStudioRoutes);
app.use('/api/mentor-applications', mentorApplicationRoutes);
app.use('/api/admin/mentor-applications', adminMentorApplicationRoutes);
app.use('/api/instructor/courses/:courseId/materials', instructorMaterialRoutes);
app.use('/api/instructor/courses', instructorCourseRoutes);
app.use('/api/instructor/marketing', creatorMarketingRoutes);
app.use('/api/admin/course-moderation', adminCourseModerationRoutes);

const swaggerDocument = {
  openapi: '3.0.3',
  info: {
    title: 'CDC Platform API',
    version: '1.0.0',
    description: 'Backend API for CDC Platform LMS and B2B order pipeline.',
  },
  servers: [{ url: `http://localhost:${PORT}` }],
  tags: [
    { name: 'Auth', description: 'Authentication endpoints' },
    { name: 'Upload', description: 'File upload endpoints' },
  ],
  paths: {
    '/api/auth/register': { post: { tags: ['Auth'], summary: 'Register a new user', responses: { 200: { description: 'OK' } } } },
    '/api/auth/login': { post: { tags: ['Auth'], summary: 'Log in', responses: { 200: { description: 'OK' } } } },
    '/api/upload/video': {
      post: {
        tags: ['Upload'],
        summary: 'Upload a video file',
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                properties: { video: { type: 'string', format: 'binary', description: 'The video file to upload' } },
                required: ['video'],
              },
            },
          },
        },
        responses: { 200: { description: 'Video uploaded successfully' } },
      },
    },
  },
};

app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// Reports any error that reaches Express's error pipeline with status >= 500
// (Sentry's own default filter — 4xx application errors like a 404 or a
// validation 400 are expected traffic, not incidents) straight to Sentry,
// then calls next(err) so errorHandler below still builds the client
// response exactly as before. A no-op if SENTRY_DSN isn't set (see
// instrument.ts). Most routes in this app catch their own errors and
// respond directly rather than throwing (see routes/payments's BOG
// callback handler for the highest-value example) — those are captured
// explicitly at the catch site instead, since they never reach here.
Sentry.setupExpressErrorHandler(app);

// Global error handler — must be registered LAST, after every route.
app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`CDC Platform backend running on http://localhost:${PORT}`);
  // Paid children's books whose generation never started (PAID) or was cut
  // off by a restart/deploy (FINAL_GENERATING) resume here.
  resumePendingFinalGenerations().catch((err) => console.error('[childrens-book] resume sweep failed:', err));
  // Book animations cut off by a restart resume; a paid FAILED one is retried once.
  resumeBookAnimations().catch((err) => console.error('[book-animation] resume sweep failed:', err));
});

// In-process fallback so 7-day auto-approve works out of the box on a single
// instance without needing external cron infra configured first. In a
// horizontally-scaled deployment this would fire redundantly on every
// instance — harmless here since approveGigWork() is idempotent per gig (a
// second attempt on an already-released escrow transaction just fails and is
// caught), but the real production trigger should be POST /api/cron/auto-approve
// from a single external scheduler, not this timer.
import { scheduleJob } from './utils/scheduler';
import { recoverInterruptedRuns, runDailyBatch } from './services/productAgent';
import { resumePipelineJobs } from './services/studioPipeline';
import { runDailyTrendsIfDue } from './services/trendIntel';
import { runDuePosts, syncMetaScheduled } from './services/social';
import { ffmpegVersion } from './services/productAgent/video/render';
import { runWeeklyAutoPlan } from './services/marketingPlanner';
import { sweepScheduledGiftCards } from './services/payments/giftCardService';
import { purgeOldAnalyticsEvents } from './services/analytics/retention';
import { purgeExpiredEvidence } from './services/examEvidence';
import { checkFreshness } from './services/knowledgeCurator';
import { trashDisallowedHubEntries } from './services/knowledgeBase';

// Gift cards scheduled for a later date (e.g. a birthday) are emailed by
// this sweep; deliverGiftCard's atomic claim makes overlapping runs safe.
scheduleJob('sweepScheduledGiftCards', '*/15 * * * *', async () => {
  try {
    const { deliveredIds } = await sweepScheduledGiftCards();
    if (deliveredIds.length > 0) console.log(`[gift-cards] delivered=${deliveredIds.length}`);
  } catch (err) {
    console.error('[gift-cards] scheduled delivery sweep failed:', err);
  }
});

// Site analytics retention (services/analytics/): raw events older than 180 days are deleted daily.
scheduleJob('purgeAnalyticsEvents', '41 3 * * *', async () => {
  const removed = await purgeOldAnalyticsEvents();
  if (removed > 0) console.log(`[analytics] purged ${removed} old events`);
});

// Exam violation evidence (services/examEvidence/): camera frames past their expiry (taken + EXAM_EVIDENCE_RETENTION_DAYS,
// default 30) are deleted hourly, blobs and rows - hourly so a picture never outlives the promised period by more than an hour.
// POST /api/cron/purge-exam-evidence does the same for an external scheduler.
scheduleJob('purgeExamEvidence', '23 * * * *', async () => {
  const removed = await purgeExpiredEvidence();
  if (removed > 0) console.log(`[exam-evidence] purged ${removed} expired frames`);
});

// Product agent (services/productAgent/): hourly check that tops each
// category up to its daily count from the configured hour on. Does nothing
// while the agent is switched off in /admin/product-agent. Runs left
// half-done by a restart are marked failed first.
// Studio pipeline jobs (services/studioPipeline/) resume after that, from
// their first unfinished item.
recoverInterruptedRuns()
  .catch((err) => console.error('[product-agent] recovery failed:', err))
  .then(() => resumePipelineJobs())
  .catch((err) => console.error('[studio-pipeline] resume failed:', err));
// Product preview videos (productAgent/video/) need ffmpeg: log which one
// this container has, so a missing binary shows up at startup, not on the
// first product.
ffmpegVersion()
  .then((v) => console.log(`[product-video] ${v}`))
  .catch((err) => console.error('[product-video] ffmpeg self-check failed:', err instanceof Error ? err.message : err));

// Social auto-publisher (services/social/): every 5 minutes publishes the
// APPROVED posts whose time has come (FB/IG via Graph). Needs the Meta env;
// otherwise approved posts stay in the manual copy flow.
scheduleJob('socialPublisher', '*/5 * * * *', async () => {
  const r = await runDuePosts();
  if (r.published || r.failed) console.log('[social] publish tick:', r);
  // Facebook posts Meta publishes itself (native schedule): mirror the result.
  const m = await syncMetaScheduled();
  if (m.published || m.missing) console.log('[social] meta sync:', m);
});

// Daily trend & bestseller intelligence (services/trendIntel/): hourly
// check, writes one brief per UTC day from TREND_INTEL_HOUR_UTC (default 4).
scheduleJob('trendIntelDaily', '23 * * * *', async () => {
  const result = await runDailyTrendsIfDue();
  if (result.status !== 'skipped') console.log('[trend-intel] daily run:', result);
});
scheduleJob('productAgentDailyBatch', '7 * * * *', async () => {
  const result = await runDailyBatch();
  if (result.queued > 0 || result.reason === 'monthly budget reached') console.log('[product-agent] batch:', result);
});

// Marketing planner (services/marketingPlanner/): on Fridays plans next
// week's FB/IG drafts when switched on in /admin/marketing-planner. Drafts
// only — nothing is posted to Meta.
scheduleJob('marketingPlannerWeekly', '23 * * * *', async () => {
  await runWeeklyAutoPlan();
});

// AI-led courses: refresh each course's market knowledge when its 7-day
// window is due (draft until an admin publishes, unless autoPublish is on).
// In-process fallback — production should prefer an external scheduler
// hitting POST /api/cron/refresh-course-knowledge. The RUNNING-row lock in
// refreshCourseKnowledge keeps two instances from refreshing the same course.
scheduleJob('courseKnowledgeRefresh', '41 * * * *', async () => {
  await runDueRefreshes();
});

// Knowledge base freshness (services/knowledgeCurator/freshness.ts): once a day the due sources of the 7-day cycle are re-checked -
// a source that is gone (404/410 twice) or a folder's outdated material goes to the trash, a changed llms.txt / .md source gets a
// new PENDING version. External schedulers: POST /api/cron/knowledge-freshness.
// The media rule on Aia's hub entries (CDC's own media only, no third-party video links) once at start: the exact first-party hosts
// come from this instance's environment. Idempotent, so every instance may run it.
trashDisallowedHubEntries()
  .then((trashed) => trashed.length && console.log(`[knowledge] media policy: ${trashed.length} hub entr(ies) moved to the trash`))
  .catch((err) => console.error('[knowledge] media policy sweep failed:', err instanceof Error ? err.message : err));
scheduleJob('knowledgeFreshness', '37 4 * * *', async () => {
  const result = await checkFreshness();
  if (result.checked || result.trashed.length || result.updated.length) console.log('[knowledge-freshness]', { checked: result.checked, broken: result.broken.length, trashed: result.trashed.length, updated: result.updated.length });
});

scheduleJob('autoApproveOverdueGigs', '0 * * * *', async () => {
  try {
    const { processedGigIds, failures } = await autoApproveOverdueGigs();
    if (processedGigIds.length > 0 || failures.length > 0) {
      console.log(`[auto-approve] processed=${processedGigIds.length} failures=${failures.length}`);
    }
  } catch (err) {
    console.error('[auto-approve] run failed:', err);
  }
});

// Aia plan conversations are kept for 12 months at most (privacy policy); deleting by age is idempotent, so a
// redundant run on a second instance is harmless.
scheduleJob('aiaChatRetention', '17 3 * * *', async () => {
  try {
    const removed = await purgeOldChatMessages();
    if (removed > 0) console.log(`[aia-plan] retention removed=${removed}`);
  } catch (err) {
    console.error('[aia-plan] retention run failed:', err);
  }
});

// Same in-process-fallback caveat as above applies here: fine on a single
// instance, would run redundantly per-instance if ever scaled horizontally.
// cleanupExpiredDeletedAccounts() is idempotent (dataPurgedAt / row absence
// both make a user a no-op on the next run), so redundant runs are harmless,
// just wasted work — production should still prefer a single external
// scheduler hitting POST /api/cron/cleanup-deleted-accounts.
const ACCOUNT_CLEANUP_POLL_INTERVAL_MS = 60 * 60 * 1000; // hourly
setInterval(() => {
  cleanupExpiredDeletedAccounts()
    .then(({ hardDeletedUserIds, anonymizedUserIds, failures }) => {
      if (hardDeletedUserIds.length > 0 || anonymizedUserIds.length > 0 || failures.length > 0) {
        console.log(
          `[account-cleanup] hardDeleted=${hardDeletedUserIds.length} anonymized=${anonymizedUserIds.length} failures=${failures.length}`
        );
      }
    })
    .catch((err) => console.error('[account-cleanup] run failed:', err));
}, ACCOUNT_CLEANUP_POLL_INTERVAL_MS);

// Same in-process-fallback caveat as above — production should prefer a
// single external scheduler hitting POST /api/cron/pause-expired-trial-agents.
// pauseExpiredTrialAgents() only ever sets status to PAUSED, never charges
// anything, so a redundant run across instances is harmless.
const AGENT_TRIAL_POLL_INTERVAL_MS = 60 * 60 * 1000; // hourly
setInterval(() => {
  pauseExpiredTrialAgents()
    .then(({ pausedAgentIds }) => {
      if (pausedAgentIds.length > 0) {
        console.log(`[agent-trial-sweep] paused=${pausedAgentIds.length}`);
      }
    })
    .catch((err) => console.error('[agent-trial-sweep] run failed:', err));
}, AGENT_TRIAL_POLL_INTERVAL_MS);

// Same in-process-fallback caveat as above — production should prefer a
// single external scheduler hitting these three POST /api/cron/... routes.
// Hourly is precise enough against a 24h reminder window (REMINDER_WINDOW_MS
// in billingService.ts) — worst case a warning fires up to an hour later
// than the exact 1-day mark, never earlier and never skipped, since each
// sweep's own *SentAt guard makes a redundant run a no-op.
const BILLING_REMINDER_POLL_INTERVAL_MS = 60 * 60 * 1000; // hourly
setInterval(() => {
  rolloverActiveBillingPeriods()
    .then(({ rolledOverIds, pastDueIds }) => {
      if (rolledOverIds.length > 0 || pastDueIds.length > 0) {
        console.log(`[billing-rollover] rolledOver=${rolledOverIds.length} pastDue=${pastDueIds.length}`);
      }
    })
    .catch((err) => console.error('[billing-rollover] run failed:', err));
  sweepTrialEndingWarnings()
    .then(({ notifiedIds }) => {
      if (notifiedIds.length > 0) console.log(`[billing-trial-warning] notified=${notifiedIds.length}`);
    })
    .catch((err) => console.error('[billing-trial-warning] run failed:', err));
  sweepRenewalReminders()
    .then(({ notifiedIds }) => {
      if (notifiedIds.length > 0) console.log(`[billing-renewal-reminder] notified=${notifiedIds.length}`);
    })
    .catch((err) => console.error('[billing-renewal-reminder] run failed:', err));
}, BILLING_REMINDER_POLL_INTERVAL_MS);

// Same in-process-fallback caveat as above — production should prefer a
// single external scheduler hitting POST /api/cron/cancel-abandoned-
// mentorship-bookings. Runs more often than the hourly sweeps above (every
// 15 minutes) since a blocked mentor slot is directly user-facing —
// ABANDONED_CHECKOUT_MS in mentorAvailabilityService.ts is the actual
// 1-hour abandonment threshold this polls against, not this interval.
const ABANDONED_MENTORSHIP_POLL_INTERVAL_MS = 15 * 60 * 1000;
setInterval(() => {
  cancelAbandonedMentorshipBookings()
    .then(({ cancelledIds }) => {
      if (cancelledIds.length > 0) console.log(`[mentorship-abandoned-sweep] cancelled=${cancelledIds.length}`);
    })
    .catch((err) => console.error('[mentorship-abandoned-sweep] run failed:', err));
}, ABANDONED_MENTORSHIP_POLL_INTERVAL_MS);

// Same in-process-fallback caveat as above — production should prefer a
// single external scheduler hitting POST /api/cron/auto-release-
// mentorship-escrow. Hourly is precise enough against a 24h grace window
// (AUTO_RELEASE_GRACE_MS in mentorshipEscrowService.ts) — worst case a
// release fires up to an hour later than the exact mark, never earlier.
const MENTORSHIP_ESCROW_POLL_INTERVAL_MS = 60 * 60 * 1000;
setInterval(() => {
  autoReleaseMentorshipEscrows()
    .then(({ releasedIds }) => {
      if (releasedIds.length > 0) console.log(`[mentorship-escrow-auto-release] released=${releasedIds.length}`);
    })
    .catch((err) => console.error('[mentorship-escrow-auto-release] run failed:', err));
}, MENTORSHIP_ESCROW_POLL_INTERVAL_MS);

// Same in-process-fallback caveat — production should prefer a single
// external scheduler hitting POST /api/cron/auto-release-hr-support-escrow.
// Hourly is precise enough against HR support's 5-day grace window
// (AUTO_RELEASE_GRACE_MS in hrSupportEscrowService.ts).
const HR_SUPPORT_ESCROW_POLL_INTERVAL_MS = 60 * 60 * 1000;
setInterval(() => {
  autoReleaseHRSupportEscrows()
    .then(({ releasedIds }) => {
      if (releasedIds.length > 0) console.log(`[hr-support-escrow-auto-release] released=${releasedIds.length}`);
    })
    .catch((err) => console.error('[hr-support-escrow-auto-release] run failed:', err));
}, HR_SUPPORT_ESCROW_POLL_INTERVAL_MS);

// Same in-process-fallback caveat — production should prefer a single
// external scheduler hitting POST /api/cron/expire-overdue-vacancies.
// A deadline is a whole calendar date, not a precise instant, so an hourly
// check is more than precise enough.
const VACANCY_EXPIRY_POLL_INTERVAL_MS = 60 * 60 * 1000;
setInterval(() => {
  expireOverdueVacancies()
    .then(({ closedIds }) => {
      if (closedIds.length > 0) console.log(`[vacancy-auto-expiry] closed=${closedIds.length}`);
    })
    .catch((err) => console.error('[vacancy-auto-expiry] run failed:', err));
}, VACANCY_EXPIRY_POLL_INTERVAL_MS);

// Same in-process-fallback caveat as above — production should prefer a
// single external scheduler hitting POST /api/cron/reconcile-pending-payments.
// Every 15 minutes (same cadence as the mentorship-abandonment sweep above)
// against a 30-minute staleness threshold (STALE_PENDING_MS in
// paymentReconciliationService.ts) — a stuck payment is directly user-facing
// (a paid buyer stuck without their course/booking/product) so this can't
// wait for an hourly pass the way the escrow/vacancy sweeps above can.
const PAYMENT_RECONCILIATION_POLL_INTERVAL_MS = 15 * 60 * 1000;
setInterval(() => {
  reconcilePendingPayments()
    .then(({ bogCompletedIds, bogFailedIds, stripeCompletedIds, stripeFailedIds, errorIds }) => {
      const total = bogCompletedIds.length + bogFailedIds.length + stripeCompletedIds.length + stripeFailedIds.length;
      if (total > 0 || errorIds.length > 0) {
        console.log(
          `[payment-reconciliation] bogCompleted=${bogCompletedIds.length} bogFailed=${bogFailedIds.length} stripeCompleted=${stripeCompletedIds.length} stripeFailed=${stripeFailedIds.length} errors=${errorIds.length}`
        );
      }
    })
    .catch((err) => console.error('[payment-reconciliation] run failed:', err));
}, PAYMENT_RECONCILIATION_POLL_INTERVAL_MS);

// Same in-process-fallback caveat as above — production should prefer a
// single external scheduler hitting POST /api/cron/sweep-expired-tutor-
// subscriptions. Hourly is precise enough for a 30-day access period —
// see sweepExpiredTutorSubscriptions's own comment.
const TUTOR_SUBSCRIPTION_SWEEP_INTERVAL_MS = 60 * 60 * 1000;
setInterval(() => {
  sweepExpiredTutorSubscriptions()
    .then((count) => {
      if (count > 0) console.log(`[tutor-subscription-sweep] reverted=${count}`);
    })
    .catch((err) => console.error('[tutor-subscription-sweep] run failed:', err));
}, TUTOR_SUBSCRIPTION_SWEEP_INTERVAL_MS);

// AI Course Mentor student passes: renewal reminders (email + notification). Hourly is precise enough for a 3-day / 1-day window;
// each reminder row is claimed before sending, so a redundant run (or a second instance) never repeats one.
const MENTOR_PASS_REMINDER_INTERVAL_MS = 60 * 60 * 1000;
setInterval(() => {
  sweepMentorPassReminders()
    .then(({ sent }) => {
      if (sent > 0) console.log(`[mentor-pass-reminder] sent=${sent}`);
    })
    .catch((err) => console.error('[mentor-pass-reminder] run failed:', err));
}, MENTOR_PASS_REMINDER_INTERVAL_MS);

// Children's books: restart paid books that ended FAILED (within their
// attempt budget) and finish books still missing their PDF or narration,
// so a parent never has to press "retry" for a book they paid for. The
// in-process guards in bookFinalGenerationService keep one run per book.
const BOOK_RECOVERY_INTERVAL_MS = 10 * 60 * 1000;
setInterval(() => {
  recoverStalledBooks().catch((err) => console.error('[childrens-book] recovery sweep failed:', err));
}, BOOK_RECOVERY_INTERVAL_MS);
