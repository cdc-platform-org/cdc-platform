export type CourseLanguage = 'GEORGIAN' | 'ENGLISH' | 'BOTH';

// How a course is delivered (Backend Course.deliveryMode): the original cohort/seat-based live workshop,
// or an individual, self-paced course taught by the AI teacher with unlimited seats.
export type CourseDeliveryMode = 'LIVE_WORKSHOP' | 'AI_AGENT_COURSE';

export interface CourseLeaderboardEntry {
  rank: number;
  name: string;
  avatarUrl: string | null;
  completedLessons: number;
  completionPercent: number;
  xp: number;
}

export interface CourseLeaderboard {
  enrolledCount: number;
  totalLessons: number;
  topStudents: CourseLeaderboardEntry[];
}

export interface CourseDiscussionAuthor {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface CourseDiscussionPost {
  id: string;
  courseId: string;
  authorId: string;
  author: CourseDiscussionAuthor;
  parentId: string | null;
  content: string;
  createdAt: string;
  // Only populated on top-level posts (parentId === null) — the backend
  // only fetches one level of replies, so a reply object never has its own
  // nested replies array.
  replies?: CourseDiscussionPost[];
}

export interface Course {
  id: string;
  averageRating?: number | null;
  reviewCount?: number;
  title: string;
  // Optional English translation — when set, printed as "title / titleEn" on
  // the certificate PDF's auto-scaling title block. Never auto-translated.
  titleEn: string | null;
  description: string;
  // Optional English translation of `description` — same never-auto-
  // translated posture as titleEn. The course detail page shows this when
  // the site language is EN, falling back to `description` when unset.
  descriptionEn: string | null;
  category: string;
  language: CourseLanguage;
  // Every language the course is taught in (site locale codes); empty/missing = derive from `language`.
  teachingLanguages?: string[];
  // Player studio tabs: ["auto"] (default, inferred), or explicit "design" / "code" list (empty = none).
  learnTools?: string[];
  // originalPrice is the sticker price; currentPrice/saleActive are computed
  // server-side (see Backend's services/coursePricing.ts) — always use
  // currentPrice for anything charge-related, originalPrice only for the
  // strikethrough display.
  originalPrice: number;
  discountPercent: number | null;
  discountEndDate: string | null;
  isOnSale: boolean;
  // Optional override shown on the sale badge instead of the computed
  // "-{discountPercent}%" text — null falls back to the plain percent label.
  discountBadgeText: string | null;
  currentPrice: number;
  saleActive: boolean;
  published: boolean;
  // Newer API responses send `status` instead of `published` — use
  // utils/courseCatalog.ts isPublishedCourse() rather than either field.
  status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED' | string | null;
  mentorName: string | null;
  mentorTitle: string | null;
  thumbnailUrl: string | null;
  coverImageUrl: string | null;
  // English twins, shown on every non-Georgian site language (see utils/courseImages.ts).
  thumbnailUrlEn?: string | null;
  coverImageUrlEn?: string | null;
  // Promo/trailer clip (YouTube/Vimeo/direct file link) rendered via
  // VideoEmbed.tsx on the course detail page — see Backend's schema
  // comment on Course.introVideoUrl.
  introVideoUrl: string | null;
  mentorAvatarUrl: string | null;
  // Mentor CV link + Markdown experience summary (see utils/courseMentorCv.ts). Absent on an API that predates them.
  mentorCvUrl?: string | null;
  mentorExperience?: string | null;
  mentorExperienceEn?: string | null;
  // Freelancer skills this course teaches (see
  // src/data/freelancerSkills.ts) — auto-verifies each on a student's
  // profile once they earn this course's certificate, no AI test needed.
  skillsTaught: string[];
  // AI tools included free for enrolled, unfinished students (Course.aiToolKeys).
  aiToolKeys?: string[];
  // Null = unlimited seats. enrolledCount/seatsRemaining/isFull are computed
  // server-side (Backend's routes/courses/ withCapacityInfo) from a live
  // CourseEnrollment count, never stored — always present on the API
  // response regardless of whether maxCapacity is set (isFull is simply
  // false and seatsRemaining null when it isn't).
  maxCapacity: number | null;
  enrolledCount: number;
  seatsRemaining: number | null;
  isFull: boolean;
  // Absent on responses from an API that predates the field = a live workshop.
  deliveryMode?: CourseDeliveryMode;
  /** Catalog list only: lessons a signed-in learner can open without paying (ready-made AI courses). */
  freeLessons?: number;
  // Focus Guard (anti-cheat) for an AI_AGENT_COURSE; ignored for a live workshop.
  proctoringEnabled?: boolean;
  proctoringMaxWarnings?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CoursePayload {
  title: string;
  titleEn?: string;
  description: string;
  descriptionEn?: string;
  category: string;
  // Legacy flat lessons blob — kept required by the backend's create schema,
  // but the LMS player reads the relational sections/lessons below instead.
  lessons: { title: string; content: string; durationMinutes: number; resources?: string[] }[];
  originalPrice: number;
  isOnSale?: boolean;
  discountPercent?: number | null;
  // ISO datetime string, or null to clear — see Backend's toPrismaDiscountEndDate().
  discountEndDate?: string | null;
  // '' clears it (see Backend's toPrismaDiscountBadgeText()).
  discountBadgeText?: string | null;
  published?: boolean;
  status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  mentorName?: string;
  mentorTitle?: string;
  thumbnailUrl?: string;
  coverImageUrl?: string;
  thumbnailUrlEn?: string;
  coverImageUrlEn?: string;
  introVideoUrl?: string;
  mentorAvatarUrl?: string;
  // '' clears the stored value.
  mentorCvUrl?: string;
  mentorExperience?: string;
  mentorExperienceEn?: string;
  language?: CourseLanguage;
  teachingLanguages?: string[];
  learnTools?: string[];
  skillsTaught?: string[];
  aiToolKeys?: string[];
  // Omit/null = unlimited seats.
  maxCapacity?: number | null;
  // Live workshop (default) vs individual AI-agent course, and its Focus Guard setting.
  deliveryMode?: CourseDeliveryMode;
  proctoringEnabled?: boolean;
  proctoringMaxWarnings?: number;
}

// --- Student-facing curriculum (learn page) ---

export interface InteractiveLessonVideo {
  mp4Url: string;
  coverUrl?: string;
  seconds: number;
  checkpoints: InteractiveCheckpoint[];
  /** Captions and callout cards can be loaded (components/videoTutorials/useVideoOverlays.ts); absent: captions are part of the picture. */
  hasCaptions?: boolean;
  /** Gemini TTS voice id of this video (absent: an older video in the Azure voice). */
  voice?: string;
  /** The same lesson in other voices, each with its own timing (and so its own checkpoint times). */
  voices?: Partial<Record<string, { mp4Url: string; coverUrl?: string; seconds: number; checkpoints: InteractiveCheckpoint[]; hasCaptions?: boolean }>>;
  /** True when another voice can be made for this video. */
  canRevoice?: boolean;
}
export type InteractiveCheckpoint = { timestampSec: number; question: string; options: string[]; correctIndex: number; praiseText: string; explanationText: string };

export interface LmsLesson {
  /** true = a lesson after the free ones for a learner without access: the server sent only its title and length. */
  locked?: boolean;
  id: string;
  title: string;
  /** English title; null/absent = no translation (the Georgian title is shown). */
  titleEn?: string | null;
  durationSeconds: number;
  order: number;
  resources: string[];
  assignmentPrompt: string | null;
  assignmentPromptEn?: string | null;
  completed: boolean;
  embedUrl: string | null;
  thumbnailUrl: string | null;
  // Embed URL per video language; two entries = the player offers KA | EN.
  videos?: Partial<Record<'ka' | 'en', string>>;
  // AI video lessons with AIA quiz checkpoints, by site language (Backend services/videoTutorials/lessonInteractive.ts).
  interactiveVideos?: Partial<Record<string, InteractiveLessonVideo>>;
  // AI-generated conspectus (services/subtitleService.ts on the Backend) —
  // null until generated, or if that language's translation pass failed
  // (see conspectusStatus/conspectusError, partial success is possible).
  conspectusStatus: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | null;
  conspectusKa: string | null;
  conspectusEn: string | null;
  conspectusRu: string | null;
}

export interface LmsSection {
  id: string;
  title: string;
  titleEn?: string | null;
  order: number;
  lessons: LmsLesson[];
}

// Public curriculum outline for the course details page — no auth/enrollment
// required, no video embed URLs (see courseService.getSyllabus()).
export interface SyllabusLesson {
  id: string;
  title: string;
  durationSeconds: number;
  isFreePreview: boolean;
  // Only populated (non-null) when isFreePreview is true — see Backend's
  // GET /:id/syllabus.
  embedUrl: string | null;
  videos?: Partial<Record<'ka' | 'en', string>>;
}

export interface SyllabusSection {
  id: string;
  title: string;
  lessons: SyllabusLesson[];
}

export interface CourseProgressSummary {
  totalLessons: number;
  completedLessons: number;
  percent: number;
}

// Student dashboard: enrolled courses with per-course progress + certificate
// availability (see Backend's GET /courses/mine).
export interface MyCourseWithProgress {
  course: Course;
  progress: CourseProgressSummary;
  hasCertificate: boolean;
  grantedAt: string;
  verificationCode: string | null;
  certificateIssuedAt: string | null;
  certificateDownloadCount: number;
}

export interface CertificateVerification {
  verificationCode: string;
  studentName: string;
  // English variants — null when no translation exists (e.g. a course with
  // no titleEn set, or a student with no legal English name on file). The
  // verification card falls back to the Georgian value whenever these are
  // null, regardless of the selected display language.
  studentNameEn: string | null;
  courseTitle: string;
  courseTitleEn: string | null;
  instructorName: string | null;
  instructorTitle: string | null;
  issuedAt: string;
  // Digital skill passport part (modules, included tools, verified skills, assessment). Absent on older answers and on
  // live-training / manual certificates.
  passport?: CertificatePassport | null;
}

export interface CertificatePassport {
  modules: Array<{ title: string; titleEn: string | null }>;
  tools: Array<{ key: string; label: string }>;
  skills: string[];
  // VERIFIED_RECORD: the holder has a verified-skill record for each; COURSE_PROGRAM: only the course's own list.
  skillsBasis: 'VERIFIED_RECORD' | 'COURSE_PROGRAM';
  assessment: { kind: 'EXAM'; passingScore: number | null; date: string | null } | { kind: 'COURSE_COMPLETION' } | null;
  lessonCount: number | null;
  totalSeconds: number | null;
}

// --- Admin-facing curriculum (course editor) ---

export interface AdminLesson {
  id: string;
  sectionId: string;
  title: string;
  titleEn: string | null;
  durationSeconds: number;
  order: number;
  resources: string[];
  bunnyVideoId: string | null;
  embedUrl: string | null;
  thumbnailUrl: string | null;
  videos?: Partial<Record<'ka' | 'en', string>>;
  // AI video lessons with AIA quiz checkpoints, by site language (Backend services/videoTutorials/lessonInteractive.ts).
  interactiveVideos?: Partial<Record<string, InteractiveLessonVideo>>;
  isFreePreview: boolean;
  assignmentPrompt: string | null;
  assignmentPromptEn: string | null;
  subtitlesStatus: SubtitlesStatus | null;
  subtitlesError: string | null;
  conspectusStatus: SubtitlesStatus | null;
  conspectusError: string | null;
  conspectusKa: string | null;
  conspectusEn: string | null;
  conspectusRu: string | null;
  generatedContent?: GeneratedLessonContent | null;
  createdAt: string;
  updatedAt: string;
}

export interface GeneratedLessonMaterial {
  slides?: { title: string; bullets: string[]; speakerNote: string }[];
  audioDrill?: { intro: string; phrases: { say: string; note: string }[] };
  // Lessons generated before typed assignments existed.
  practice?: { task: string; steps: string[]; quiz: { question: string; options: string[]; answerIndex: number }[] };
  quiz?: (
    | { kind: 'choice'; question: string; options: string[]; answerIndex: number; explanation: string }
    | { kind: 'short'; question: string; answer: string; explanation: string }
  )[];
  assignments?: {
    type: 'roleplay' | 'writing' | 'caseStudy' | 'audioTask';
    title: string;
    instructions: string;
    items: string[];
    successCriteria: string[];
    sampleAnswer: string;
  }[];
}

// A lesson built from knowledge sources: outline, key terms, quick checks and their citations
// (Backend services/courseRagGeneration/build.ts, RagLessonDraft). Admin-only, never an answer key.
export interface LessonRagDraftContent {
  version: 1;
  previewId: string;
  generatedAt: string;
  language: 'ka' | 'en';
  mode: 'ai' | 'extractive';
  outline: string[];
  objectives: string[];
  keyTerms: { term: string; definition: string; sources: string[] }[];
  quickChecks: { question: string; sources: string[] }[];
  sources: { id: string; sourceKey: string; title: string; documentId: string; chunkId: string | null; kind: 'document' | 'glossary' }[];
  // Which documents each generated format cites, per language (absent until the lesson's material is generated).
  grounded?: Partial<Record<'ka' | 'en', Partial<Record<'slides' | 'audioDrill' | 'quiz' | 'practice', { sourceKey: string; title: string }[]>>>>;
}

// AI material per language, shown in full to admins only (Backend services/learning/lessonContentGenerator.ts),
// plus the knowledge-source draft of a lesson built from the knowledge library.
export type GeneratedLessonContent = Partial<Record<'ka' | 'en', GeneratedLessonMaterial>> & { ragDraft?: LessonRagDraftContent };

export type SubtitlesStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export type AssignmentStatus = 'PENDING' | 'APPROVED' | 'NEEDS_REVISION';

export interface AssignmentSubmission {
  id: string;
  lessonId: string;
  userId: string;
  fileUrl: string | null;
  linkUrl: string | null;
  comment: string | null;
  status: AssignmentStatus;
  feedback: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAssignmentSubmission extends AssignmentSubmission {
  user: { id: string; name: string; email: string };
  lesson: { id: string; title: string; section: { title: string; course: { id: string; title: string } } };
}

export interface AdminSection {
  id: string;
  courseId: string;
  title: string;
  titleEn: string | null;
  order: number;
  lessons: AdminLesson[];
  createdAt: string;
  updatedAt: string;
}

export interface SectionPayload {
  title: string;
  titleEn?: string | null;
  order: number;
}

export interface LessonPayload {
  title: string;
  titleEn?: string | null;
  durationSeconds?: number;
  resources?: string[];
  order: number;
  // Manual fallback for when direct upload-to-Bunny fails — a raw Bunny
  // Stream video GUID or a full embed URL (parsed server-side).
  bunnyVideoId?: string | null;
  isFreePreview?: boolean;
  assignmentPrompt?: string | null;
  assignmentPromptEn?: string | null;
  conspectusKa?: string | null;
  conspectusEn?: string | null;
  conspectusRu?: string | null;
}

// --- AI Exam & Certification Gate ---

export interface Exam {
  id: string;
  courseId: string;
  passingScore: number;
  cooldownHours: number;
  questionCount: number;
  aiPromptContext: string | null;
}

export interface ExamSettingsPayload {
  passingScore?: number;
  cooldownHours?: number;
  questionCount?: number;
  aiPromptContext?: string | null;
}

export interface ExamStatus {
  configured: boolean;
  passingScore?: number;
  cooldownHours?: number;
  questionCount?: number;
  courseComplete?: boolean;
  passed?: boolean;
  bestScore?: number | null;
  lastAttemptAt?: string | null;
  weakTopics?: string[];
  inCooldown?: boolean;
  cooldownEndsAt?: string | null;
  canStart?: boolean;
}

// Student-facing question — no correct answer, that's kept server-side in
// the encrypted session token until /exam/submit scores it.
export interface ExamQuestion {
  id: string;
  topic: string;
  question: string;
  options: { A: string; B: string; C: string; D: string };
}

export interface ExamStartResult {
  sessionToken: string;
  durationMinutes: number;
  passingScore: number;
  questions: ExamQuestion[];
}

export type ExamAnswerLetter = 'A' | 'B' | 'C' | 'D';

export interface ExamReviewQuestion extends ExamQuestion {
  correctAnswer: ExamAnswerLetter;
  selected: ExamAnswerLetter | null;
  correct: boolean;
  explanation: string;
}

export interface ExamSubmitResult {
  score: number;
  passed: boolean;
  correctCount: number;
  total: number;
  passingScore: number;
  weakTopics: string[];
  cooldownEndsAt: string | null;
  review: ExamReviewQuestion[];
  // Set when passed: true — the CDC Alumni grant + certificate record are
  // created instantly server-side, see Backend's POST /:id/exam/submit.
  certificateIssued: boolean;
  verificationCode: string | null;
}
