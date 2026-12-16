import { CourseLanguage, SubtitlesStatus } from './lms';

// Whether `price` is charged once per durationMonths (a monthly rate) or as
// a single flat total for the whole program — mirrors Backend's
// LiveTrainingPriceType enum exactly.
export type LiveTrainingPriceType = 'MONTHLY' | 'TOTAL';

export interface LiveTraining {
  id: string;
  // Trainer-proposed trainings (Backend routes/trainerLiveTrainings.ts);
  // reviewStatus null = admin-authored, no review.
  format?: 'TRAINING' | 'WORKSHOP';
  createdByUserId?: string | null;
  reviewStatus?: 'PENDING_REVIEW' | 'NEEDS_REVISION' | 'APPROVED' | 'REJECTED' | null;
  reviewNote?: string | null;
  averageRating?: number | null;
  reviewCount?: number;
  title: string;
  titleEn: string | null;
  description: string;
  descriptionEn: string | null;
  category: string;
  scheduledAt: string;
  price: number | null;
  // Discount trio mirroring Course.discountPercent/discountEndDate/isOnSale
  // — `price` above plays the role of Course.originalPrice (the base
  // price); currentPrice/saleActive/discountedPrice are computed
  // server-side (Backend's services/liveTrainingPricing.ts). Always use
  // currentPrice for anything charge-related, price only for the
  // strikethrough display.
  discountPercent: number | null;
  discountEndDate: string | null;
  isOnSale: boolean;
  discountBadgeText: string | null;
  currentPrice: number | null;
  saleActive: boolean;
  discountedPrice: number | null;
  thumbnailUrl: string | null;
  thumbnailUrlEn?: string | null;
  videoUrl: string | null;
  minCapacity: number;
  maxCapacity: number;
  published: boolean;
  // Same enum/meaning as Course.language — see src/utils/courseLanguage.ts's
  // courseLanguageBadge(), shared by both types.
  language: CourseLanguage;
  meetingUrl: string | null;
  classroomUrl: string | null;
  recordingUrl: string | null;
  // The actual confirmed session window — separate from scheduledAt, which
  // stays the originally-advertised public marketing date. Null until an
  // admin sets it once a cohort is confirmed. See Backend's LiveTraining
  // model comment.
  startDate: string | null;
  endDate: string | null;
  priceType: LiveTrainingPriceType;
  // Program length in months (e.g. 2) — paired with priceType/price to
  // render a label like "350 ₾ / თვეში (ხანგრძლივობა: 2 თვე, ჯამში 700 ₾)".
  durationMonths: number | null;
  // Free-text schedule description (e.g. "ორშ - ოთხ | 19:00") — deliberately
  // a plain string, not a structured days/time model: this only ever
  // renders as a single badge, and every training's cadence is worded
  // differently enough (some list days, some list a weekly count) that a
  // fixed schema would just force admins to fight the input.
  scheduleDays: string | null;
  trainerVideoUrl: string | null;
  // Training-level (not per-day) Google Form link for photo/video consent —
  // completed once for the whole cohort. See TrainingDay's own
  // attendanceFormUrl/feedbackFormUrl for the per-day equivalents.
  mediaConsentFormUrl: string | null;
  // AI-generated "conspectus" (study notes/synopsis) extracted from
  // recordingUrl's audio — see Backend's liveTrainingSynopsisService.ts.
  // Same status/error/per-language shape as AdminLesson's own conspectus
  // fields (courses.tsx already has this exact editor pattern).
  synopsisStatus: SubtitlesStatus | null;
  synopsisError: string | null;
  synopsisKa: string | null;
  synopsisEn: string | null;
  synopsisRu: string | null;
  convertedToCourseId: string | null;
  createdAt: string;
  updatedAt: string;
  // Derived server-side from the live lead count — see Backend's
  // withCapacity() in routes/liveTrainings.ts / adminLiveTrainings.ts.
  registeredCount: number;
  seatsRemaining: number;
  isFull: boolean;
  minThresholdMet: boolean;
  // Server-verified against the caller's own LiveTrainingEnrollment row
  // (ACTIVE status) — see Backend's GET /live-trainings/:id. False for an
  // anonymous visitor, never inferred client-side.
  isEnrolled: boolean;
  // Server-computed (Backend services/learning/liveTrainingSchedule.ts):
  // the backend also rejects register/enroll/checkout once this is true.
  isEnded?: boolean;
}

// One row per active enrollment, as returned by GET /live-trainings/mine —
// meetingUrl is already visibility-gated server-side (see
// isMeetingLinkVisible in Backend's routes/liveTrainings.ts), so the
// frontend never needs to re-derive the time window itself.
export type LiveTrainingEnrollmentStatus = 'ACTIVE' | 'CANCELLED' | 'COMPLETED';

export interface MyLiveTrainingEnrollment {
  enrollmentId: string;
  status: LiveTrainingEnrollmentStatus;
  enrolledAt: string;
  completedAt: string | null;
  liveTrainingId: string;
  title: string;
  titleEn: string | null;
  scheduledAt: string;
  startDate: string | null;
  endDate: string | null;
  meetingUrl: string | null;
  classroomUrl: string | null;
  recordingUrl: string | null;
  // Issued when the trainer/admin marks the enrollment completed.
  certificateCode?: string | null;
  // The open final exam (link /exam/:token), only while the seat is ACTIVE.
  finalExam?: { title: string; token: string; durationMinutes: number } | null;
}

export interface LiveTrainingEnrollment {
  id: string;
  userId: string;
  liveTrainingId: string;
  status: LiveTrainingEnrollmentStatus;
  enrolledAt: string;
  completedAt: string | null;
  user: { id: string; name: string; email: string };
}

// A LiveTraining/cohort's final exam — see Backend's ExamSession.liveTrainingId.
// Same shape as examProctoringService's ExamSessionSummary/Detail (this
// reuses that exact backend model+generator, just created from the admin
// Live Training panel instead of a Client business account).
export type ExamSessionStatus = 'ACTIVE' | 'CLOSED';

export interface LiveTrainingExamSession {
  id: string;
  title: string;
  description: string | null;
  topic: string;
  mcqCount: number;
  durationMinutes: number;
  status: ExamSessionStatus;
  candidateToken: string;
  createdAt: string;
  updatedAt: string;
  _count: { submissions: number };
}

export type LiveTrainingLeadStatus = 'NOT_CONTACTED' | 'CONTACTED' | 'SCHEDULED' | 'DECLINED';

export interface LiveTrainingLead {
  id: string;
  liveTrainingId: string;
  name: string;
  email: string | null;
  phone: string;
  status: LiveTrainingLeadStatus;
  adminNote: string | null;
  createdAt: string;
  updatedAt: string;
}
