import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import AdminGuard from '../../../src/components/admin/AdminGuard';
import AdminLayout from '../../../src/components/admin/AdminLayout';
import CourseVideoPlayer from '../../../src/components/courses/CourseVideoPlayer';
import VideoEmbed from '../../../src/components/shared/VideoEmbed';
import {
  getModerationCourseDetail,
  approveAndPublishCourse,
  requestCourseRevision,
  rejectCourseSubmission,
} from '../../../src/services/adminCourseModerationService';
import { InstructorCourseDetail, ModerationCourseRow, CourseStatus } from '../../../src/types/instructor';

import { adminLocale, at, atf } from '../../../src/i18n/admin';
import { useCanSeeMoney } from '../../../src/components/admin/useCanSeeMoney';
type Detail = InstructorCourseDetail & { instructor: ModerationCourseRow['instructor'] };

const STATUS_BADGE_CLASS: Record<CourseStatus, string> = {
  DRAFT: 'text-slate-600 bg-slate-100 border-slate-200 dark:text-slate-400 dark:bg-slate-800 dark:border-slate-700',
  PENDING_REVIEW: 'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-400 dark:bg-amber-500/10 dark:border-amber-500/30',
  NEEDS_REVISION: 'text-orange-700 bg-orange-50 border-orange-200 dark:text-orange-400 dark:bg-orange-500/10 dark:border-orange-500/30',
  APPROVED: 'text-cyan-700 bg-cyan-50 border-cyan-200 dark:text-cyan-400 dark:bg-cyan-500/10 dark:border-cyan-500/30',
  PUBLISHED: 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-500/10 dark:border-emerald-500/30',
  REJECTED: 'text-red-700 bg-red-50 border-red-200 dark:text-red-400 dark:bg-red-500/10 dark:border-red-500/30',
  ARCHIVED: 'text-slate-600 bg-slate-100 border-slate-200 dark:text-slate-400 dark:bg-slate-800 dark:border-slate-700',
};

function AdminCourseReviewDashboard({ courseId }: { courseId: string }) {
  const canSeeMoney = useCanSeeMoney();
  const router = useRouter();
  const [course, setCourse] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [revisionFeedback, setRevisionFeedback] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setCourse(await getModerationCourseDetail(courseId));
    setLoading(false);
  }, [courseId]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading || !course) {
    return <div className="p-6 text-sm text-gray-500 dark:text-slate-400">{at("Loading…")}</div>;
  }

  const canModerate = course.status === 'PENDING_REVIEW';

  const handleApprove = async () => {
    if (!window.confirm(atf("Publish \"{0}\"? It becomes purchasable immediately.", course.title))) return;
    setActing(true);
    try {
      await approveAndPublishCourse(course.id);
      router.push('/admin/course-moderation');
    } finally {
      setActing(false);
    }
  };

  const handleRequestRevision = async () => {
    if (revisionFeedback.trim().length < 10) return;
    setActing(true);
    try {
      await requestCourseRevision(course.id, revisionFeedback.trim());
      router.push('/admin/course-moderation');
    } finally {
      setActing(false);
    }
  };

  const handleReject = async () => {
    if (rejectReason.trim().length < 10) return;
    if (!window.confirm(at("Reject this submission? The mentor cannot resubmit this same course afterward."))) return;
    setActing(true);
    try {
      await rejectCourseSubmission(course.id, rejectReason.trim());
      router.push('/admin/course-moderation');
    } finally {
      setActing(false);
    }
  };

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <Link href="/admin/course-moderation" className="text-xs text-gray-500 dark:text-slate-400 no-underline hover:underline">
        {at("← Back to queue")}
      </Link>

      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="blog-heading-safe text-xl font-bold text-gray-900 dark:text-white">{course.title}</h1>
          <p className="text-sm text-gray-500 dark:text-slate-400">
            {at("by")} {course.instructor.name} ({course.instructor.email}) · {course.category}{canSeeMoney && course.originalPrice != null ? <> · {course.originalPrice / 100} {at("GEL")}</> : null}
          </p>
        </div>
        <span className={`text-[11px] font-bold uppercase tracking-wide px-2.5 py-1 rounded-full border ${STATUS_BADGE_CLASS[course.status]}`}>
          {course.status.replace('_', ' ')}
        </span>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        {course.coverImageUrl && (
          <div>
            <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wide mb-2">{at("Cover Image")}</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={course.coverImageUrl} alt={at("Course cover")} className="rounded-xl border border-gray-200 dark:border-slate-800 w-full object-cover max-h-56" />
          </div>
        )}
        {course.introVideoUrl && (
          <div>
            <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wide mb-2">{at("Promo / Intro Video")}</p>
            <VideoEmbed url={course.introVideoUrl} title={at("Intro video")} />
          </div>
        )}
      </div>

      <div>
        <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wide mb-2">{at("Description")}</p>
        <p className="text-sm text-gray-700 dark:text-slate-300 whitespace-pre-wrap">{course.description}</p>
      </div>

      <div>
        <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wide mb-2">
          {at("Curriculum (")}{course.sections.length} {at("section")}{course.sections.length === 1 ? '' : 's'})
        </p>
        <div className="space-y-3">
          {course.sections.map((section) => (
            <div key={section.id} className="rounded-xl border border-gray-200 dark:border-slate-800 p-4">
              <p className="text-sm font-semibold text-gray-900 dark:text-white mb-2">{section.title}</p>
              <ul className="space-y-1.5">
                {section.lessons.map((lesson) => (
                  <li key={lesson.id}>
                    <button
                      type="button"
                      onClick={() => setActiveLessonId(lesson.id === activeLessonId ? null : lesson.id)}
                      className="text-xs text-left w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-800 border-none bg-transparent cursor-pointer"
                    >
                      <span className="flex items-center gap-2 text-gray-700 dark:text-slate-300">
                        <span className={`w-1.5 h-1.5 rounded-full ${lesson.bunnyVideoId ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-slate-600'}`} />
                        {lesson.title}
                      </span>
                      {lesson.bunnyVideoId && <span className="text-indigo-600 dark:text-indigo-400">{at("▶ watch")}</span>}
                    </button>
                    {activeLessonId === lesson.id && lesson.embedUrl && (
                      <div className="mt-2 mb-3">
                        <CourseVideoPlayer embedUrl={lesson.embedUrl} videos={lesson.videos} title={lesson.title} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>

      {course.reviewHistory.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wide mb-2">{at("Review History")}</p>
          <div className="space-y-2">
            {course.reviewHistory.map((entry) => (
              <div key={entry.id} className="text-xs rounded-lg border border-gray-200 dark:border-slate-800 p-3">
                <p className="text-gray-500 dark:text-slate-400">
                  {entry.action.replace('_', ' ')} {at("by")} {entry.actedBy.name} · {new Date(entry.createdAt).toLocaleString(adminLocale())}
                </p>
                {entry.feedback && <p className="text-gray-700 dark:text-slate-300 mt-1">{entry.feedback}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {canModerate && (
        <div className="border-t border-gray-200 dark:border-slate-800 pt-5 space-y-4">
          <button
            type="button"
            disabled={acting}
            onClick={handleApprove}
            className="w-full text-sm font-semibold px-4 py-2.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {at("Approve & Publish")}
          </button>

          <div className="space-y-2">
            <textarea
              value={revisionFeedback}
              onChange={(e) => setRevisionFeedback(e.target.value)}
              rows={2}
              placeholder={at("Structural/audio/video notes for the mentor (sent back with the course)")}
              className="w-full rounded-lg border border-gray-300 dark:border-slate-700 dark:bg-slate-800/60 dark:text-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
            <button
              type="button"
              disabled={acting || revisionFeedback.trim().length < 10}
              onClick={handleRequestRevision}
              className="w-full text-sm font-semibold px-4 py-2.5 rounded-lg bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-60"
            >
              {at("Request Revision")}
            </button>
          </div>

          <div className="space-y-2">
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={2}
              placeholder={at("Administrative rejection reason (terminal — the mentor cannot resubmit this course)")}
              className="w-full rounded-lg border border-gray-300 dark:border-slate-700 dark:bg-slate-800/60 dark:text-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
            />
            <button
              type="button"
              disabled={acting || rejectReason.trim().length < 10}
              onClick={handleReject}
              className="w-full text-sm font-semibold px-4 py-2.5 rounded-lg border border-red-200 dark:border-red-500/20 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 disabled:opacity-60"
            >
              {at("Reject")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminCourseReviewPage() {
  const router = useRouter();
  const id = typeof router.query.id === 'string' ? router.query.id : null;
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout>{id && <AdminCourseReviewDashboard courseId={id} />}</AdminLayout>
    </AdminGuard>
  );
}
