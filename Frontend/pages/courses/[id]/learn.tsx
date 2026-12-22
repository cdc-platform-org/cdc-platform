import { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { GetServerSideProps } from 'next';
import { useTranslation } from 'next-i18next';
import TrialBanner from '../../../src/components/learning/TrialBanner';
import LearningPassOffer from '../../../src/components/learning/LearningPassOffer';
import LessonProgressHeader from '../../../src/components/courses/lessonFlow/LessonProgressHeader';
import LessonNextStep from '../../../src/components/courses/lessonFlow/LessonNextStep';
import { computeLessonFlow } from '../../../src/components/courses/lessonFlow/lessonFlowMath';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { ShieldAlert, Loader2 } from 'lucide-react';
import type { TFunction } from 'next-i18next';
import { isCodeLesson } from '../../../src/components/courses/codeStudio/codeLesson';
import ProtectedRoute from '../../../src/components/auth/ProtectedRoute';
import ToolErrorBoundary from '../../../src/components/common/ToolErrorBoundary';
import SiteHeader from '../../../src/components/layout/SiteHeader';
import BackButton from '../../../src/components/common/BackButton';
import CourseVideoPlayer from '../../../src/components/courses/CourseVideoPlayer';
import InteractiveVideoPlayer from '../../../src/components/videoTutorials/InteractiveVideoPlayer';
import { useLessonVoice } from '../../../src/components/videoTutorials/useLessonVoice';
import { useVideoOverlays } from '../../../src/components/videoTutorials/useVideoOverlays';
import CourseDiscussionPanel from '../../../src/components/shared/CourseDiscussionPanel';
import MarkdownContent from '../../../src/components/shared/MarkdownContent';
import VIPAudioNarrator from '../../../src/components/ui/VIPAudioNarrator';
import { useAuth } from '../../../src/context/AuthContext';
import { useAgentStatus } from '../../../src/components/courseAgent/AgentStatusBanner';
import AgentLauncher from '../../../src/components/courseAgent/AgentLauncher';
import FreeLessonGate from '../../../src/components/courses/FreeLessonGate';
import LessonSelfCheck from '../../../src/components/courses/LessonSelfCheck';
import VoicePracticeButton from '../../../src/components/englishVoice/VoicePracticeButton';
import { resolveLearnTools } from '../../../src/utils/courseLearnTools';
import { useEscapeToClose } from '../../../src/hooks/useEscapeToClose';
import { LmsSection, LmsLesson, CourseProgressSummary, Course, ExamStatus, AssignmentSubmission } from '../../../src/types/lms';
import api from '../../../src/services/apiClient';
import { evaluateWorkWithAi } from '../../../src/services/readinessPassportService';
import {
  getCourse,
  getCurriculumAccess,
  getProgressSummary,
  setLessonProgress,
  downloadCertificate,
  getExamStatus,
  getMySubmission,
  submitAssignment,
  uploadSubmissionFile,
} from '../../../src/services/courseService';
import { resolveLocale } from '@/src/utils/locale';
import { useLearnLanguage } from '../../../src/components/courses/LearnLanguagePicker';
import CertificateLanguagePicker, { useCertificateNameEn, type CertificateLang } from '../../../src/components/certificates/CertificateLanguagePicker';

// Loaded client-side only. CourseTutorPanel pulls in react-syntax-highlighter
// (for code blocks in the AI tutor's markdown replies), whose refractor
// dependency ships ESM-only — requiring it during Vercel's server-side
// render throws ERR_REQUIRE_ESM and 500s this entire page. A static import
// bundles the module into the SSR chunk regardless of when the component
// actually renders; `next/dynamic` with `ssr: false` keeps it out of the
// server bundle entirely; the panel itself is UI (a chat drawer) with
// nothing that needs to exist in the server-rendered HTML anyway.
const CourseTutorPanel = dynamic(() => import('../../../src/components/courses/CourseTutorPanel'), { ssr: false });
const DesignStudio2in1 = dynamic(() => import('../../../src/components/courses/DesignStudio2in1'), { ssr: false });
const CodeSqlStudio = dynamic(() => import('../../../src/components/courses/CodeSqlStudio'), { ssr: false });
const CodeWorkspaceDock = dynamic(() => import('../../../src/components/courses/codeStudio/CodeWorkspaceDock'), { ssr: false });

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

const STATUS_BADGE: Record<string, string> = {
  PENDING: 'text-amber-400',
  APPROVED: 'text-emerald-400',
  NEEDS_REVISION: 'text-red-400',
};

// Self-contained: fetches/manages its own submission for the active lesson
// so switching lessons doesn't leak stale state between them.
function AssignmentPanel({ lessonId, t, onSubmitted }: { lessonId: string; t: TFunction; onSubmitted: () => void; }) {
  const [submission, setSubmission] = useState<AssignmentSubmission | null | undefined>(undefined);
  const [linkUrl, setLinkUrl] = useState('');
  const [comment, setComment] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadedFileUrl, setUploadedFileUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSubmission(undefined);
    setLinkUrl('');
    setComment('');
    setUploadedFileUrl(null);
    setError(null);
    getMySubmission(lessonId)
      .then(setSubmission)
      .catch(() => setSubmission(null));
  }, [lessonId]);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      setUploadedFileUrl(await uploadSubmissionFile(lessonId, file));
    } catch (err: any) {
      setError(err?.response?.data?.message ?? 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const updated = await submitAssignment(lessonId, {
        fileUrl: uploadedFileUrl || undefined,
        linkUrl: linkUrl.trim() || undefined,
        comment: comment.trim() || undefined,
      });
      setSubmission(updated);
      onSubmitted();
      setLinkUrl('');
      setComment('');
      setUploadedFileUrl(null);
    } catch (err: any) {
      setError(err?.response?.data?.message ?? 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submission === undefined) return null;

  if (submission && submission.status !== 'NEEDS_REVISION') {
  
  return (
      <div className="space-y-2">
        <p className={submission.status === 'APPROVED' ? 'text-emerald-400 font-bold' : 'text-slate-300'}>
          {submission.status === 'APPROVED' ? t('assignmentApproved') : t('assignmentSubmitted')}
        </p>
        {submission.feedback && (
          <p className="text-xs text-slate-400">
            {t('assignmentFeedback')}: {submission.feedback}
          </p>
        )}
      </div>
    );
  }


  return (
    <div className="space-y-3">
      {submission?.status === 'NEEDS_REVISION' && (
        <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-3">
          <p className={`text-xs font-bold ${STATUS_BADGE.NEEDS_REVISION}`}>{t('assignmentNeedsRevision')}</p>
          {submission.feedback && <p className="text-xs text-slate-400 mt-1">{submission.feedback}</p>}
        </div>
      )}
      {error && <p className="text-xs text-red-400">{error}</p>}
      <form onSubmit={handleSubmit} className="space-y-2">
        <input
          type="url"
          value={linkUrl}
          onChange={(e) => setLinkUrl(e.target.value)}
          placeholder={t('assignmentLinkPlaceholder')}
          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200"
        />
        <textarea
          rows={2}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder={t('assignmentCommentPlaceholder')}
          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200"
        />
        <label className="inline-block text-xs font-bold text-cyan-400 hover:text-cyan-300 cursor-pointer">
          {uploading ? '…' : uploadedFileUrl ? '✓ ' + t('assignmentUpload') : t('assignmentUpload')}
          <input type="file" onChange={handleFile} disabled={uploading} className="hidden" />
        </label>
        <button
          type="submit"
          disabled={submitting || uploading || (!linkUrl.trim() && !uploadedFileUrl)}
          className="block rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50"
        >
          {submitting ? t('assignmentSubmitting') : submission ? t('assignmentResubmit') : t('assignmentSubmit')}
        </button>
      </form>
    </div>
  );
}

function LearnContent() {
  const router = useRouter();
  const lang = resolveLocale(router.locale);
  const { t } = useTranslation('courses');
  const courseId = typeof router.query.id === 'string' ? router.query.id : null;
  const { user } = useAuth();
  const agentStatus = useAgentStatus(courseId);

  const [course, setCourse] = useState<Course | null>(null);
  const [sections, setSections] = useState<LmsSection[]>([]);
  const [progress, setProgress] = useState<CourseProgressSummary | null>(null);
  const [examStatus, setExamStatus] = useState<ExamStatus | null>(null);
  // false = the learner sees the free lessons only (no enrollment / pass / trial): locked lessons, no AI helpers.
  const [fullAccess, setFullAccess] = useState(true);
  const [submittedLessonIds, setSubmittedLessonIds] = useState<Set<string>>(new Set());
  const missingAssignmentLessons = sections.flatMap((s) => s.lessons ?? []).filter((l) => !!l.assignmentPrompt && !submittedLessonIds.has(l.id));
  const allAssignmentsDone = missingAssignmentLessons.length === 0;
  const [readinessData, setReadinessData] = useState<any>(null);
  const [aiCritiqueBanner, setAiCritiqueBanner] = useState<string | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const [cameraVerified, setCameraVerified] = useState(false);
  const [checkpointAnswered, setCheckpointAnswered] = useState(false);
  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [expandedSectionIds, setExpandedSectionIds] = useState<Set<string>>(new Set());
  const [activeTab, setActiveTab] = useState<'overview' | 'studio' | 'code' | 'conspectus' | 'resources' | 'assignment' | 'discussion'>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadingCert, setDownloadingCert] = useState(false);
  const [showDownloadConfirm, setShowDownloadConfirm] = useState(false);
  const [certLang, setCertLang] = useState<CertificateLang>('ka');
  const [certLimitReached, setCertLimitReached] = useState(false);

  useEscapeToClose(showDownloadConfirm, () => setShowDownloadConfirm(false));
  useEscapeToClose(certLimitReached, () => setCertLimitReached(false));

  const allLessons = useMemo(() => sections.flatMap((s) => s.lessons), [sections]);
  const activeLesson: LmsLesson | undefined = allLessons.find((l) => l.id === activeLessonId);
  // Counts up when the lesson video ends: the Code Workspace dock then asks the learner to start practising (CodeWorkspaceDock.tsx).
  const [practiceNudge, setPracticeNudge] = useState({ lessonId: '', n: 0 });
  const lessonFlow = useMemo(() => computeLessonFlow(allLessons, activeLessonId), [allLessons, activeLessonId]);
  const [completing, setCompleting] = useState(false);
  // The lesson language the learner picked (language bar or the player's own pills). It stays for the following lessons;
  // until then lesson content follows the site language, so /en/... shows English titles, video, quiz and notes.
  const [pickedLang, setPickedLang] = useLearnLanguage();
  const contentLang = pickedLang ?? router.locale ?? lang;
  const contentIsKa = contentLang === 'ka';
  // Title/prompt in the lesson language; a lesson or section with no English text keeps its Georgian one.
  const pick = (ka: string, en?: string | null) => (contentIsKa ? ka : en?.trim() || ka);

  // Conspectus is only ever generated in ka/en/ru (see subtitleService.ts —
  // matches the video's own caption languages, not the site's 6-locale
  // system). Same ka/en 2-way collapse as every other ka/en-only field in
  // this codebase (skills, marketplace categories, etc.) — de/es/fr/uk
  // visitors get the English conspectus, same as they already get English
  // course descriptions.
  const wantedNotes = activeLesson ? (contentIsKa ? activeLesson.conspectusKa : activeLesson.conspectusEn) : null;
  const conspectusText = wantedNotes || (activeLesson ? activeLesson.conspectusEn || activeLesson.conspectusKa : null);
  // A text lesson opens on its notes: there is no video to watch first.
  // An AI video lesson (slides + voice + AIA quiz checkpoints) wins over the plain video: the site language first, then any other.
  const interactiveLangs = Object.keys(activeLesson?.interactiveVideos ?? {});
  const interactiveLang = [pickedLang, router.locale, 'en', 'ka'].find((l): l is string => !!l && interactiveLangs.includes(l)) ?? interactiveLangs[0] ?? null;
  // Say so when the chosen language has no video / notes for this lesson, instead of silently playing another one.
  const langName = contentIsKa ? 'ქართული' : 'English';
  const wantedCode = contentIsKa ? 'ka' : 'en';
  // The plain (Bunny) videos by language sit beside the AI video lessons. A lesson with an AI video in one language and a plain video
  // in the learner's language (e.g. Georgian AI lesson + English Bunny video) must play the learner's language, not the AI one.
  const plainLangs = Object.keys(activeLesson?.videos ?? {});
  const plainInWanted = plainLangs.includes(wantedCode);
  const interactiveIsLearnersLang = !!interactiveLang && [pickedLang, router.locale, wantedCode].includes(interactiveLang);
  const interactive = interactiveLang && (interactiveIsLearnersLang || !plainInWanted) ? activeLesson?.interactiveVideos?.[interactiveLang] ?? null : null;
  const lessonVoice = useLessonVoice(activeLesson?.id ?? '', interactiveLang, interactive);
  const overlays = useVideoOverlays(activeLesson?.id ?? '', lessonVoice.active?.mp4Url ?? null, !!lessonVoice.active?.hasCaptions);
  const hasVideo = !!(activeLesson?.embedUrl || interactiveLangs.length);
  const videoInWanted = interactiveLangs.includes(wantedCode) || plainInWanted || (!interactiveLangs.length && plainLangs.length === 0);
  const missingNote = !activeLesson || activeLesson.locked ? null
    : hasVideo && !videoInWanted ? t('lessonLang.missingVideo', { language: langName })
    : !hasVideo && conspectusText && !wantedNotes ? t('lessonLang.missingNotes', { language: langName }) : null;
  const textLesson = !!activeLesson && !activeLesson.embedUrl && !interactive && !!conspectusText;
  const textLessonId = textLesson ? activeLesson.id : null;
  useEffect(() => {
    if (textLessonId) setActiveTab('conspectus');
  }, [textLessonId]);

  const load = useCallback(async () => {
    if (!courseId) return;
    setLoading(true);
    setError(null);
    try {
      const [courseData, curriculumAccess, progressData, examStatusData] = await Promise.all([
        getCourse(courseId, true),
        getCurriculumAccess(courseId),
        // Without full access the summary is refused (403): the free lessons must still open.
        getProgressSummary(courseId).catch(() => null),
        // The exam belongs to a purchase or the monthly pass: for the free trial / the 7-day pass the server answers 403 here, which must not block the lessons.
        getExamStatus(courseId).catch(() => null),
      ]);
      const curriculumData = curriculumAccess.sections;
      setFullAccess(curriculumAccess.fullAccess);
      setCourse(courseData);
      setSections(curriculumData);
      setProgress(progressData);
      setExamStatus(examStatusData);
      try { const rRes = await api.get(`/readiness/${courseId}`); setReadinessData(rRes.data); } catch {}
      const assignmentLessons = curriculumData.flatMap((s) => s.lessons ?? []).filter((l) => !!l.assignmentPrompt);
      if (assignmentLessons.length > 0) {
        const checks = await Promise.all(
          assignmentLessons.map(async (l) => {
            try {
              const sub = await getMySubmission(l.id);
              return sub && sub.status !== 'NEEDS_REVISION' ? l.id : null;
            } catch {
              return null;
            }
          })
        );
        setSubmittedLessonIds(new Set(checks.filter((id): id is string => Boolean(id))));
      } else {
        setSubmittedLessonIds(new Set());
      }
      setExpandedSectionIds(new Set(curriculumData.map((s) => s.id)));
      // Every lesson's own array is guaranteed present by the curriculum
      // endpoint (an empty array, never missing) — `?.[0]` still guards the
      // section itself being absent (a course with zero sections yet).
      const firstIncomplete = curriculumData.flatMap((s) => s.lessons ?? []).find((l) => !l.completed);
      const first = curriculumData[0]?.lessons?.[0];
      setActiveLessonId((firstIncomplete ?? first)?.id ?? null);
    } catch {
      setError(t('notEnrolled'));
    } finally {
      setLoading(false);
    }
  }, [courseId, t]);

  useEffect(() => {
    load();
  }, [load]);

  // router.query.id is genuinely absent for a tick during the very first
  // client hydration of a hard page load — load() above already
  // self-corrects once it populates (a fresh `courseId` reruns the effect).
  // This only fires for the case that never resolves on its own: a
  // malformed route (empty/invalid id segment) where `courseId` stays null
  // even after the router has fully hydrated — without this, that case left
  // the page spinning on the loading state forever instead of going
  // anywhere.
  useEffect(() => {
    if (router.isReady && !courseId) {
      router.replace('/courses');
    }
  }, [router, courseId]);

  const toggleSection = (sectionId: string) => {
    setExpandedSectionIds((prev) => {
      const next = new Set(prev);
      if (next.has(sectionId)) next.delete(sectionId);
      else next.add(sectionId);
      return next;
    });
  };

  const toggleLessonComplete = async (lesson: LmsLesson, e?: React.MouseEvent): Promise<boolean> => {
    e?.stopPropagation();
    const nextCompleted = !lesson.completed;
    setSections((prev) =>
      prev.map((s) => ({ ...s, lessons: s.lessons.map((l) => (l.id === lesson.id ? { ...l, completed: nextCompleted } : l)) }))
    );
    try {
      await setLessonProgress(lesson.id, nextCompleted);
      if (courseId) {
        try {
          setProgress(await getProgressSummary(courseId));
          setReadinessData((await api.get(`/readiness/${courseId}`)).data);
        } catch {
          /* a free lesson: the progress summary and readiness need full access; the tick itself is saved */
        }
      }
      return true;
    } catch {
      setSections((prev) =>
        prev.map((s) => ({ ...s, lessons: s.lessons.map((l) => (l.id === lesson.id ? { ...l, completed: !nextCompleted } : l)) }))
      );
      return false;
    }
  };

  // Lesson flow: finish the lesson (saved on the server first), then move on - the learner never has to hunt for the next item in the sidebar.
  const goToNextLesson = () => {
    if (!lessonFlow.next) return;
    setActiveLessonId(lessonFlow.next.id);
    setActiveTab('overview');
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const completeAndContinue = async () => {
    if (!activeLesson || completing) return;
    setCompleting(true);
    try {
      const saved = activeLesson.completed || (await toggleLessonComplete(activeLesson));
      if (saved) goToNextLesson();
    } finally {
      setCompleting(false);
    }
  };

  // Same precedence as the backend's certificate generator — legal name if
  // both parts are set, else the display name. Shown in the pre-download
  // confirmation modal so the student can catch a wrong/misspelled name
  // before it ends up permanently printed on their certificate.
  const certificateNameKa =
    user?.legalFirstNameKa && user?.legalLastNameKa ? `${user.legalFirstNameKa} ${user.legalLastNameKa}` : user?.name ?? '';
  const certificateNameEn =
    user?.legalFirstNameEn && user?.legalLastNameEn ? `${user.legalFirstNameEn} ${user.legalLastNameEn}` : null;
  const englishName = useCertificateNameEn(certificateNameKa, certificateNameEn);

  const handleDownloadCertificate = async () => {
    if (!courseId) return;
    setDownloadingCert(true);
    try {
      const blob = await downloadCertificate(courseId, certLang, englishName.nameEn);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `certificate-${course?.title ?? courseId}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      // downloadCertificate() requests responseType: 'blob' so a successful
      // PDF streams straight through — but that also means an error JSON
      // body (e.g. { error: 'DOWNLOAD_LIMIT_REACHED' }) arrives as a Blob
      // too, not a parsed object; axios doesn't re-parse it for us. Read it
      // back out as text before we can tell which error this actually is.
      const status = (err as { response?: { status?: number; data?: unknown } })?.response?.status;
      const data = (err as { response?: { data?: unknown } })?.response?.data;
      let code: string | undefined;
      if (data instanceof Blob) {
        try {
          code = JSON.parse(await data.text())?.error;
        } catch {
          code = undefined;
        }
      } else if (data && typeof data === 'object') {
        code = (data as { error?: string }).error;
      }

      if (status === 403 && code === 'DOWNLOAD_LIMIT_REACHED') {
        setCertLimitReached(true);
      } else {
        setError('Unable to generate certificate.');
      }
    } finally {
      setDownloadingCert(false);
    }
  };

  if (loading) {
    return <div className="-mx-4 sm:-mx-6 px-4 sm:px-6 min-h-screen flex items-center justify-center bg-slate-950 text-slate-400 text-sm">{t('loading')}</div>;
  }

  if (error || !course) {
  
  return (
      <div className="-mx-4 sm:-mx-6 px-4 sm:px-6 min-h-screen flex flex-col items-center justify-center gap-4 bg-slate-950 text-slate-300 text-sm">
        <SiteHeader />
        <div className="w-full max-w-xl px-4">
          <TrialBanner courseId={courseId} withOffer={false} />
        </div>
        <p>{error ?? t('notEnrolled')}</p>
        <div className="w-full max-w-xl px-4 text-left text-cdc-ink">
          <LearningPassOffer courseId={courseId} stacked />
        </div>
        <BackButton fallbackHref="/courses" className="text-slate-400 hover:text-slate-100" />
      </div>
    );
  }

  // Only the studios that fit this course (see utils/courseLearnTools.ts).
  const learnTools = resolveLearnTools(course);

  return (
    <div className="learning-surface -mx-4 sm:-mx-6 px-4 sm:px-6 min-h-screen bg-cdc-bg text-cdc-ink">
      <Head>
        <title>{`${course.title} | CDC Learn`}</title>
      </Head>
      <SiteHeader />

      <div className="flex flex-col lg:flex-row">
        {/* MAIN CONTENT — ~70% */}
        <div className="flex-1 lg:w-[65%] p-4 md:p-8">
          <div className="mb-4">
            <BackButton fallbackHref={`/courses/${courseId}`} className="text-cdc-muted hover:text-cdc-ink" />
          </div>
          <TrialBanner courseId={courseId} />
          {!fullAccess && <p role="status" className="mb-3 rounded-xl bg-cdc-primary-soft p-3 text-sm font-semibold text-cdc-primary-ink">{t('freeLessons.banner')}</p>}
          <LessonProgressHeader flow={lessonFlow} />
          {/* A text lesson (notes, no video) shows no empty player. */}
          {activeLesson?.locked ? <FreeLessonGate courseId={courseId} /> : interactive && activeLesson ? (
            // Finishing the watch-through (every question answered right) marks the lesson complete, once.
            // One player per lesson: a language or voice switch swaps the file inside it, at the same second.
            <InteractiveVideoPlayer key={activeLesson.id} captions={overlays?.captions} callouts={overlays?.callouts} src={lessonVoice.active?.mp4Url ?? interactive.mp4Url} title={pick(activeLesson.title, activeLesson.titleEn)} checkpoints={lessonVoice.active?.checkpoints ?? interactive.checkpoints} voice={lessonVoice.offered ? { current: lessonVoice.voice, preparing: lessonVoice.preparing, failed: lessonVoice.failed, onChange: lessonVoice.choose } : undefined} languages={interactiveLangs} language={interactiveLang ?? undefined} onLanguageChange={(code) => setPickedLang(code)} onComplete={() => { setPracticeNudge((p) => ({ lessonId: activeLesson.id, n: p.lessonId === activeLesson.id ? p.n + 1 : 1 })); if (!activeLesson.completed) void toggleLessonComplete(activeLesson); }} />
          ) : !activeLesson?.embedUrl && conspectusText ? null : <CourseVideoPlayer key={activeLesson?.id} embedUrl={activeLesson?.embedUrl ?? null} videos={activeLesson?.videos} language={contentIsKa ? 'ka' : 'en'} onLanguageChange={setPickedLang} title={activeLesson ? pick(activeLesson.title, activeLesson.titleEn) : pick(course.title, course.titleEn)} />}
          {activeLesson && !activeLesson.locked && (
            <div role="group" aria-label={t('lessonLang.label')} className="mt-3 flex flex-wrap items-center gap-2 text-xs" data-testid="lesson-language-bar">
              <span className="font-semibold text-cdc-muted">{t('lessonLang.label')}:</span>
              {(['ka', 'en'] as const).map((code) => (
                <button key={code} type="button" aria-pressed={(code === 'ka') === contentIsKa} onClick={() => setPickedLang(code)}
                  className={`rounded-full border px-3 py-1 font-bold uppercase cursor-pointer ${(code === 'ka') === contentIsKa ? 'border-cdc-primary bg-cdc-primary-soft text-cdc-primary-ink' : 'border-cdc-border bg-transparent text-cdc-muted hover:text-cdc-ink'}`}>{code}</button>
              ))}
              {missingNote && <p role="status" className="basis-full rounded-lg bg-amber-50 px-3 py-2 text-amber-900">{missingNote}</p>}
            </div>
          )}

          <h1 className="blog-heading-safe text-xl font-bold mt-6">{activeLesson ? pick(activeLesson.title, activeLesson.titleEn) : pick(course.title, course.titleEn)}</h1>
          {activeLesson && fullAccess && !activeLesson.locked && (
            <div className="mt-3">
              <VoicePracticeButton source={{ kind: 'COURSE', lessonId: activeLesson.id }} texts={[pick(course.title, course.titleEn), course.category, pick(activeLesson.title, activeLesson.titleEn)]} />
            </div>
          )}
          {activeLesson && !activeLesson.locked && (
            <LessonNextStep
              flow={lessonFlow}
              lessonTitle={pick(activeLesson.title, activeLesson.titleEn)}
              lessonCompleted={activeLesson.completed}
              busy={completing}
              onCompleteAndContinue={completeAndContinue}
              onNext={goToNextLesson}
            />
          )}

          {activeLesson && !activeLesson.locked && fullAccess && (learnTools.includes('code') || isCodeLesson([course.title, course.category, activeLesson.title])) && (
            <CodeWorkspaceDock lang={lang} lessonKey={activeLesson.id} defaultOpen={isCodeLesson([course.title, course.category, activeLesson.title])}
              taskText={activeLesson.assignmentPrompt} nudge={practiceNudge.lessonId === activeLesson.id ? practiceNudge.n : 0}
              onSubmitWork={async (file: File) => { const fileUrl = await uploadSubmissionFile(activeLesson.id, file); await submitAssignment(activeLesson.id, { fileUrl }); setSubmittedLessonIds((prev) => new Set(prev).add(activeLesson.id)); }} />
          )}

          {!activeLesson?.locked && (<>
          <div className="flex gap-2 overflow-x-auto mt-6 border-b border-cdc-border">
            {(['overview', 'studio', 'code', 'conspectus', 'resources', 'assignment', 'discussion'] as const).filter((tab) => tab === 'studio' ? fullAccess && learnTools.includes('design') : tab === 'code' ? false : // the workspace dock above replaces the old code tab
           fullAccess || (tab !== 'assignment' && tab !== 'discussion')).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors bg-transparent cursor-pointer ${
                  activeTab === tab ? 'border-cdc-primary text-cdc-primary-ink' : 'border-transparent text-cdc-muted hover:text-cdc-ink'
                }`}
              >
                {tab === 'studio' ? (lang === 'ka' ? 'დიზაინის სტუდია (Ps / Ai)' : 'Design Studio (Ps / Ai)') : tab === 'code' ? (lang === 'ka' ? 'კოდის / SQL სტუდია' : 'Code / SQL Studio') : t(tab)}
              </button>
            ))}
          </div>

          <div className="py-6 text-sm leading-relaxed text-cdc-muted">
            {activeTab === 'overview' && <p>{course.description}</p>}
            {activeTab === 'code' && <div className="mt-6"><CodeSqlStudio /></div>}
          {activeTab === 'studio' && (
              <div className="space-y-3">
                {activeLesson?.assignmentPrompt && (
                  <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-3.5 text-xs text-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-cyan-300 uppercase tracking-wider mr-2">{lang === 'ka' ? 'პრაქტიკული დავალება:' : 'Studio Task:'}</span>
                      <span>{pick(activeLesson.assignmentPrompt, activeLesson.assignmentPromptEn)}</span>
                    </div>
                    {submittedLessonIds.has(activeLesson.id) && (
                      <span className="rounded-full bg-emerald-500/20 border border-emerald-500/40 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                        {lang === 'ka' ? '✓ ჩაბარებულია' : '✓ Submitted'}
                      </span>
                    )}
                  </div>
                )}
                <DesignStudio2in1 lang={lang} onSubmitWork={activeLesson ? async (file: File) => { if (!courseId) return; const fileUrl = await uploadSubmissionFile(activeLesson.id, file); await submitAssignment(activeLesson.id, { fileUrl }); setSubmittedLessonIds((prev) => new Set(prev).add(activeLesson.id)); setReadinessData((await api.get(`/readiness/${courseId}`)).data); } : undefined} />
              </div>
            )}
            {activeTab === 'conspectus' &&
              (conspectusText ? (
                <>
                  <div className="mb-4">
                    <VIPAudioNarrator
                      text={conspectusText}
                      speechLang={(conspectusText === activeLesson?.conspectusKa && contentIsKa) || (!activeLesson?.conspectusEn && !!conspectusText) ? 'ka-GE' : 'en-US'}
                      lang={lang}
                      stripMarkdown
                    />
                  </div>
                  <MarkdownContent content={conspectusText} className="!text-cdc-muted" />
                </>
              ) : activeLesson?.conspectusStatus === 'PENDING' || activeLesson?.conspectusStatus === 'PROCESSING' ? (
                <p className="flex items-center gap-2 text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {t('conspectusGenerating')}
                </p>
              ) : activeLesson?.conspectusStatus === 'FAILED' ? (
                <p className="text-slate-500">{t('conspectusFailed')}</p>
              ) : (
                <p className="text-slate-500">{t('conspectusEmpty')}</p>
              ))}
            {activeTab === 'conspectus' && activeLesson && !activeLesson.locked && conspectusText && <LessonSelfCheck lessonId={activeLesson.id} lang={lang} />}
            {activeTab === 'resources' &&
              (activeLesson?.resources.length ? (
                <ul className="space-y-2">
                  {activeLesson.resources.map((url, i) => (
                    <li key={i}>
                      <a href={url} target="_blank" rel="noopener noreferrer" className="text-cyan-400 hover:underline break-all">
                        {url}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-slate-500">{t('noResources')}</p>
              ))}
            {activeTab === 'assignment' &&
              (activeLesson?.assignmentPrompt ? (
                <div className="space-y-4">
                  <p className="text-cdc-ink">{activeLesson.assignmentPrompt}</p>
                  <AssignmentPanel onSubmitted={() => { void load(); }} lessonId={activeLesson.id} t={t} />
                </div>
              ) : (
                <p className="text-slate-500">{t('noAssignment')}</p>
              ))}
            {activeTab === 'discussion' && courseId && <CourseDiscussionPanel courseId={courseId} lang={lang} />}
          </div>
          </>)}
        </div>

        {/* SIDEBAR — ~30% */}
        <aside className="lg:w-[35%] shrink-0 border-t lg:border-t-0 lg:border-l border-cdc-border bg-cdc-surface p-4 md:p-6">
          <div className="mb-5">
            <div className="flex items-center justify-between text-xs font-semibold text-cdc-muted mb-2">
              <span>{t('curriculum')}</span>
              <span>{progress?.percent ?? 0}% {t('completed')}</span>
            </div>
            <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-blue-500 transition-all duration-500"
                style={{ width: `${progress?.percent ?? 0}%` }}
              />
            </div>
          </div>

          {progress && progress.percent === 100 && !allAssignmentsDone && (
            <div className="mb-5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs space-y-2">
              <p className="font-bold text-amber-300">
                {lang === 'ka' ? 'გამოცდაზე გასასვლელად დაასრულე ყველა პრაქტიკული დავალება:' : 'Complete all required assignments to unlock the exam:'}
              </p>
              <ul className="space-y-1 text-slate-300">
                {missingAssignmentLessons.map((ml) => (
                  <li key={ml.id}>
                    <button type="button" onClick={() => { setActiveLessonId(ml.id); setActiveTab(learnTools.includes('design') ? 'studio' : 'overview'); }} className="text-left text-cyan-300 hover:underline bg-transparent border-none cursor-pointer p-0">
                      → {ml.title}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

                    {progress && progress.percent === 100 && readinessData?.record && (
            <div className="mb-5 rounded-2xl border border-cyan-500/35 bg-slate-900/90 p-5 text-xs space-y-3 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-widest text-cyan-400">
                    {lang === 'ka' ? 'ოფიციალური წინასაგამოცდო შეფასების დოკუმენტი' : 'Official Pre-Exam Readiness Dossier'}
                  </p>
                  <p className="text-slate-400 mt-0.5">
                    {lang === 'ka' ? 'გამოცდაზე დაშვების მინიმალური ზღვარი: 90%' : 'Minimum required score to unlock exam: 90%'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`rounded-full px-3 py-1 text-sm font-black ${readinessData.record.totalScore >= 90 ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"}`}>

                    {lang === 'ka' ? 'ჯამი:' : 'Total:'} {readinessData.record.totalScore}%
                  </span>
                  <Link href="/dashboard/passport" className="rounded-lg bg-cyan-600/20 border border-cyan-500/40 px-2.5 py-1 font-bold text-cyan-300 hover:bg-cyan-600/30">
                    {lang === 'ka' ? 'ციფრული პასპორტი' : 'Digital Passport'}
                  </Link>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-3">
                  <p className="text-slate-400">1. AI მენტორი (25%)</p>
                  <p className="text-base font-black text-cyan-300 mt-0.5">{readinessData.record.aiMentorScore}%</p>
                </div>
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-3">
                  <p className="text-slate-400">2. დასწრება (25%)</p>
                  <p className="text-base font-black text-sky-300 mt-0.5">{readinessData.record.attendanceScore}%</p>
                </div>
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-3">
                  <p className="text-slate-400">3. დავალებები (25%)</p>
                  <p className="text-base font-black text-purple-300 mt-0.5">{readinessData.record.assignmentsScore}%</p>
                </div>
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-3">
                  <p className="text-slate-400">4. ლექტორი (25%)</p>
                  <p className="text-base font-black text-amber-300 mt-0.5">{readinessData.record.lecturerScore}%</p>
                </div>
              </div>

              <button type="button" disabled={evaluating} className="rounded-lg bg-cyan-600 px-3 py-2 text-white disabled:opacity-50" onClick={async () => {
                if (!courseId) return;
                setEvaluating(true);
                setAiCritiqueBanner(null);
                try {
                  const result = await evaluateWorkWithAi(courseId, {});
                  setReadinessData(result);
                  setAiCritiqueBanner(result.record.aiCritique ?? null);
                } catch {
                  setAiCritiqueBanner(lang === 'ka' ? 'AI შეფასება დროებით მიუწვდომელია.' : 'AI evaluation is temporarily unavailable. Please try again.');
                } finally { setEvaluating(false); }
              }}>{evaluating ? '...' : lang === 'ka' ? 'AI მენტორის შეფასება' : 'Request AI mentor evaluation'}</button>
              {aiCritiqueBanner && <p role="status">{aiCritiqueBanner}</p>}
              {!readinessData.eligibleForExam && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-rose-200 font-semibold">
                  {lang === 'ka'
                    ? 'ჯამური ქულა 90%-ზე ნაკლებია. გამოცდაზე გასასვლელად თავიდან უნდა გაიაროთ კურსი და სრულყოფილად შეასრულოთ დავალებები.'
                    : 'Reach 90% across lesson completion, approved assignments, AI mentor evaluation, and faculty grading to unlock the exam.'}
                </div>
              )}
            </div>
          )}

          {progress && progress.percent === 100 && allAssignmentsDone && (readinessData?.eligibleForExam ?? false) && examStatus?.configured && !examStatus.passed && (
            <Link
              href={`/courses/${courseId}/exam`}
              className="w-full mb-5 block text-center rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 text-white font-bold text-sm py-3 shadow-lg hover:shadow-xl transition-all"
            >
              {t('takeExam')}
            </Link>
          )}

          {progress && progress.percent === 100 && examStatus?.configured && examStatus.passed && (
            <button
              type="button"
              onClick={() => setShowDownloadConfirm(true)}
              disabled={downloadingCert}
              className="w-full mb-5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-white font-bold text-sm py-3 shadow-lg hover:shadow-xl transition-all disabled:opacity-60"
            >
              {downloadingCert ? t('generating') : t('examPassed')}
            </button>
          )}

          {progress && progress.percent === 100 && allAssignmentsDone && examStatus && !examStatus.configured && (
            <button
              type="button"
              onClick={() => setShowDownloadConfirm(true)}
              disabled={downloadingCert}
              className="w-full mb-5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-white font-bold text-sm py-3 shadow-lg hover:shadow-xl transition-all disabled:opacity-60"
            >
              {downloadingCert ? t('generating') : t('certificate')}
            </button>
          )}

          <div className="space-y-3">
            {sections.map((section) => {
              const expanded = expandedSectionIds.has(section.id);
            
  return (
                <div key={section.id} className="rounded-xl border border-cdc-border overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSection(section.id)}
                    className="w-full flex items-center justify-between px-4 py-3 bg-cdc-bg text-left text-sm font-semibold cursor-pointer border-none text-cdc-ink"
                  >
                    <span>{pick(section.title, section.titleEn)}</span>
                    <span className={`transition-transform ${expanded ? 'rotate-180' : ''}`}>▾</span>
                  </button>
                  {expanded && (
                    <div className="divide-y divide-slate-800/80">
                      {section.lessons.map((lesson) => (
                        <button
                          key={lesson.id}
                          type="button"
                          onClick={() => setActiveLessonId(lesson.id)}
                          aria-current={lesson.id === activeLessonId ? 'true' : undefined}
                          className={`w-full flex items-center gap-3 px-4 py-3 text-left text-xs cursor-pointer border-y-0 border-r-0 border-l-4 transition-colors ${
                            lesson.id === activeLessonId ? 'border-cdc-primary bg-cdc-primary-soft font-bold text-cdc-primary-ink' : 'border-transparent bg-transparent text-cdc-muted hover:bg-cdc-bg'
                          }`}
                        >
                          <span
                            role="checkbox"
                            aria-checked={lesson.completed}
                            onClick={(e) => (lesson.locked ? e.stopPropagation() : toggleLessonComplete(lesson, e))}
                            className={`shrink-0 w-4 h-4 rounded border flex items-center justify-center text-[10px] ${
                              lesson.completed ? 'bg-cyan-500 border-cyan-500 text-white' : 'border-slate-600 text-transparent'
                            }`}
                          >
                            ✓
                          </span>
                          <span className="flex-1 truncate">{pick(lesson.title, lesson.titleEn)}</span>
                          {lesson.id === activeLessonId && <span className="shrink-0 rounded-full bg-cdc-primary px-2 py-0.5 text-[10px] font-bold text-white">{t('currentLesson')}</span>}
                          {lesson.locked ? <span aria-label={t('freeLessons.locked')} title={t('freeLessons.locked')}>🔒</span> : !fullAccess && <span className="shrink-0 rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-bold text-green-800">{t('freeLessons.free')}</span>}
                          <span className="shrink-0 text-slate-500">{formatDuration(lesson.durationSeconds)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>
      </div>

      {showDownloadConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4" onClick={() => setShowDownloadConfirm(false)}>
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-black mb-3">{t('confirmTitle')}</h2>
            <p className="text-sm text-slate-300 mb-2">{t('confirmBody')}</p>
            <p className="text-lg font-bold text-cyan-300 mb-1">{certificateNameKa}</p>
            {certificateNameEn && <p className="text-sm text-slate-400 mb-3">{certificateNameEn}</p>}
            <p className="text-xs text-slate-500 mb-4">{t('confirmChangeHint')}</p>
            <CertificateLanguagePicker value={certLang} onChange={setCertLang} nameEn={englishName.nameEn} onNameEnChange={englishName.setNameEn} />
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowDownloadConfirm(false);
                  handleDownloadCertificate();
                }}
                disabled={downloadingCert || (certLang !== 'ka' && !englishName.valid)}
                className="w-full rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-white font-bold text-sm py-3 shadow-lg hover:shadow-xl transition-all disabled:opacity-60"
              >
                {downloadingCert ? t('generating') : t('confirmDownload')}
              </button>
              <Link
                href="/dashboard/settings"
                className="w-full text-center rounded-xl border border-slate-700 text-slate-300 font-bold text-sm py-3 no-underline hover:bg-slate-800 transition-colors"
              >
                {t('confirmChangeName')}
              </Link>
              <button
                type="button"
                onClick={() => setShowDownloadConfirm(false)}
                className="w-full text-center text-xs text-slate-500 hover:text-slate-300 bg-transparent border-none cursor-pointer py-1"
              >
                {t('confirmCancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {certLimitReached && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 backdrop-blur-sm px-4"
          onClick={() => setCertLimitReached(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-white/10 bg-slate-900/90 backdrop-blur-md p-8 shadow-2xl text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/10 border border-amber-500/30">
              <ShieldAlert className="h-7 w-7 text-amber-400" />
            </div>
            <h2 className="text-lg font-black text-white mb-3">{t('certLimitTitle')}</h2>
            <p className="text-sm text-slate-300 leading-relaxed mb-8">{t('certLimitSubtitle')}</p>
            <div className="flex flex-col gap-2.5">
              <Link
                href="/contact"
                className="w-full rounded-xl bg-gradient-to-r from-cyan-500 to-purple-600 text-white font-black text-sm py-3 no-underline shadow-lg hover:shadow-xl hover:shadow-cyan-500/30 transition-all"
              >
                {t('certLimitContactSupport')}
              </Link>
              <button
                type="button"
                onClick={() => setCertLimitReached(false)}
                className="w-full text-center rounded-xl border border-white/10 text-slate-300 font-bold text-sm py-3 bg-transparent cursor-pointer hover:bg-white/5 hover:border-cyan-400/50 transition-all"
              >
                {t('back')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AI-led courses show the AI teacher launcher at all times; the generic lesson tutor serves other courses. */}
      {courseId && fullAccess && agentStatus && <AgentLauncher courseId={courseId} />}
      {courseId && fullAccess && !agentStatus && (activeLesson ?? allLessons[0]) && (
        <CourseTutorPanel
          courseId={courseId}
          lessonId={(activeLesson ?? allLessons[0]).id}
          courseTitle={course.title}
          lessonTitle={pick((activeLesson ?? allLessons[0]).title, (activeLesson ?? allLessons[0]).titleEn)}
          lang={lang}
        />
      )}
    </div>
  );
}

export default function LearnPage() {

  return (
    <ProtectedRoute>
      <ToolErrorBoundary>
        <LearnContent />
      </ToolErrorBoundary>
    </ProtectedRoute>
  );
}

export const getServerSideProps: GetServerSideProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['courses', 'courseAgent', 'learningPass', 'englishVoice', 'videoTutorial', 'courseMentor'])) },
});
