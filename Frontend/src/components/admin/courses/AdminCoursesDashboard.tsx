/**
 * Admin course list: create/edit/publish/delete courses, open the
 * curriculum editor and the marketing Launch Kit.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import Head from 'next/head';
import { Sparkles } from 'lucide-react';
import LaunchKitDrawer from '../LaunchKitDrawer';
import { Course, CourseDeliveryMode } from '../../../types/lms';
import { getCourses, updateCourse } from '../../../services/courseService';
import { CourseForm } from './CourseForm';
import { DeleteCourseDialog } from './DeleteCourseDialog';
import { ExamSettingsPanel } from './ExamSettingsPanel';
import { CurriculumEditor } from './CurriculumEditor';
import { CourseProctoringPanel } from './CourseProctoringPanel';
import { isPublishedCourse } from '../../../utils/courseCatalog';
import { useAuth } from '../../../context/AuthContext';

import { at } from '../../../i18n/admin';
export function AdminCoursesDashboard() {
  const { user } = useAuth();
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [managingCourse, setManagingCourse] = useState<Course | null>(null);
  const [togglingPublishId, setTogglingPublishId] = useState<string | null>(null);
  const [launchKitCourse, setLaunchKitCourse] = useState<Course | null>(null);
  // Tells the two formats apart in the list: all / live workshops / individual AI-agent courses.
  const [formatFilter, setFormatFilter] = useState<'ALL' | CourseDeliveryMode>('ALL');
  const [deletingCourse, setDeletingCourse] = useState<Course | null>(null);
  const formCardRef = useRef<HTMLDivElement>(null);
  const visibleCourses = courses.filter((c) => formatFilter === 'ALL' || (c.deliveryMode ?? 'LIVE_WORKSHOP') === formatFilter);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setCourses(await getCourses(true));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaved = (course: Course) => {
    setCourses((prev) => {
      const exists = prev.some((c) => c.id === course.id);
      return exists ? prev.map((c) => (c.id === course.id ? course : c)) : [course, ...prev];
    });
    setEditingCourse(null);
    if (!managingCourse) setManagingCourse(course);
  };

  // Only the picture fields change, so the open form (and its unsaved edits) stays as it is.
  const handleImagesChanged = ({ id, thumbnailUrl, coverImageUrl, mentorAvatarUrl }: Course) => {
    setCourses((prev) => prev.map((c) => (c.id === id ? { ...c, thumbnailUrl, coverImageUrl, mentorAvatarUrl } : c)));
  };

  const handleDeleted = (id: string) => {
    setCourses((prev) => prev.filter((c) => c.id !== id));
    if (managingCourse?.id === id) setManagingCourse(null);
    if (editingCourse?.id === id) setEditingCourse(null);
    setDeletingCourse(null);
  };

  const handleEdit = (course: Course) => {
    setEditingCourse(course);
    formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleTogglePublish = async (course: Course) => {
    setTogglingPublishId(course.id);
    try {
      const updated = await updateCourse(course.id, { status: isPublishedCourse(course) ? 'DRAFT' : 'PUBLISHED' });
      setCourses((prev) => prev.map((c) => (c.id === course.id ? updated : c)));
      if (editingCourse?.id === course.id) setEditingCourse(updated);
    } catch {
      alert(at("Unable to change publish status. Please try again."));
    } finally {
      setTogglingPublishId(null);
    }
  };

  return (
    <>
      <Head>
        <title>{at("Courses | Admin")}</title>
      </Head>
      <div className="max-w-5xl">
        <div className="mb-8">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">{at("Course Management")}</h1>
          <p className="text-sm text-gray-500 mt-1">{at("Create courses, then manage their sections, lessons, and lesson videos.")}</p>
        </div>

        <div ref={formCardRef} className="bg-white/95 backdrop-blur-md rounded-2xl border border-gray-200/80 shadow-md shadow-slate-200/40 transition-all duration-300 hover:border-cyan-400/50 hover:shadow-lg hover:shadow-cyan-500/10 p-6 md:p-8 mb-10">
          <h2 className="text-base font-semibold text-gray-900 mb-6">{editingCourse ? at("Edit Course") : at("New Course")}</h2>
          <CourseForm key={editingCourse?.id ?? 'new'} editingCourse={editingCourse} onSaved={handleSaved} onImagesChanged={handleImagesChanged} onCancel={() => setEditingCourse(null)} />
          {managingCourse && <CurriculumEditor course={managingCourse} />}
          {managingCourse && <ExamSettingsPanel course={managingCourse} />}
          {managingCourse?.deliveryMode === 'AI_AGENT_COURSE' && <CourseProctoringPanel course={managingCourse} />}
        </div>

        <div>
          <h2 className="text-base font-semibold text-gray-900 mb-4">{at("Courses (")}{visibleCourses.length})</h2>
          <div role="tablist" aria-label={at("Course format")} className="flex flex-wrap gap-2 mb-4">
            {([['ALL', at("All")], ['LIVE_WORKSHOP', at("Live training / workshop")], ['AI_AGENT_COURSE', at("Individual AI-agent course")]] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={formatFilter === key}
                onClick={() => setFormatFilter(key)}
                className={`text-xs font-medium px-3 py-1.5 rounded-full border ${formatFilter === key ? 'border-indigo-500 bg-indigo-50 text-indigo-800' : 'border-gray-300 text-gray-600 hover:border-indigo-300'}`}
              >
                {label}
              </button>
            ))}
          </div>
          {loading ? (
            <p className="text-sm text-gray-400">{at("Loading…")}</p>
          ) : (
            <div className="space-y-3">
              {visibleCourses.map((course) => (
                <div key={course.id} className="bg-white/90 dark:bg-slate-900/70 backdrop-blur-sm border border-gray-200 dark:border-slate-800 rounded-xl p-4 flex items-center gap-4 transition-colors">
                  {(course.thumbnailUrl || course.coverImageUrl) && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={course.thumbnailUrl || course.coverImageUrl || ''} alt="" className="hidden sm:block aspect-video w-24 shrink-0 rounded-md object-cover" />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded">
                        {course.category}
                      </span>
                      <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${course.deliveryMode === 'AI_AGENT_COURSE' ? 'text-violet-700 bg-violet-50' : 'text-slate-600 bg-slate-100'}`}>
                        {course.deliveryMode === 'AI_AGENT_COURSE' ? at("AI-agent course") : at("Live workshop")}
                      </span>
                      {!isPublishedCourse(course) && (
                        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600 bg-amber-50 px-2 py-0.5 rounded">{at("Draft")}</span>
                      )}
                    </div>
                    <h3 className="font-semibold text-sm text-gray-900 dark:text-white truncate mt-1">{course.title}</h3>
                    {course.mentorName && <p className="text-xs text-gray-500">{course.mentorName} · {course.mentorTitle}</p>}
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setManagingCourse(course)}
                      className="text-xs font-medium text-emerald-600 hover:text-emerald-800 px-3 py-1.5 rounded-lg hover:bg-emerald-50"
                    >
                      {at("Curriculum")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setLaunchKitCourse(course)}
                      className="flex items-center gap-1 text-xs font-medium text-white bg-gradient-to-r from-cyan-500 to-purple-600 px-3 py-1.5 rounded-lg hover:opacity-90"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> {at("Launch Kit")}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTogglePublish(course)}
                      disabled={togglingPublishId === course.id}
                      className={`text-xs font-medium px-3 py-1.5 rounded-lg disabled:opacity-60 ${
                        isPublishedCourse(course)
                          ? 'text-amber-600 hover:text-amber-800 hover:bg-amber-50'
                          : 'text-emerald-600 hover:text-emerald-800 hover:bg-emerald-50'
                      }`}
                    >
                      {togglingPublishId === course.id ? '…' : isPublishedCourse(course) ? at("Unpublish") : at("Publish")}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEdit(course)}
                      className="text-xs font-medium text-indigo-600 hover:text-indigo-800 px-3 py-1.5 rounded-lg hover:bg-indigo-50"
                    >
                      {at("Edit")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingCourse(course)}
                      className="text-xs font-medium text-red-500 hover:text-red-700 px-3 py-1.5 rounded-lg hover:bg-red-50"
                    >
                      {at("Delete")}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {deletingCourse && (
        <DeleteCourseDialog
          course={deletingCourse}
          isSuperAdmin={user?.adminRole === 'SUPER_ADMIN'}
          onClose={() => setDeletingCourse(null)}
          onDeleted={handleDeleted}
        />
      )}
      {launchKitCourse && (
        <LaunchKitDrawer target={{ courseId: launchKitCourse.id }} title={launchKitCourse.title} onClose={() => setLaunchKitCourse(null)} />
      )}
    </>
  );
}
