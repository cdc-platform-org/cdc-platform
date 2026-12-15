/**
 * Shared state of AI generation in the curriculum editor: the KA/EN language, each lesson's format choice
 * (manual, else matched from the syllabus, see lessonSelection.ts) and the running job's progress. Used by CurriculumEditor,
 * SectionCard and LessonRow; the buttons and menus live in those files.
 */
import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import type { AdminSection } from '../../../types/lms';
import {
  generateCourseVideos,
  generateLessonVideo,
  getGenerationStatus,
  type GenerationStatus,
} from '../../../services/courseService';
import { at } from '../../../i18n/admin';
import { autoSelection, type LessonSelection } from './lessonSelection';

export type GenerationLanguage = 'en' | 'ka';

interface GenerationContextValue {
  language: GenerationLanguage;
  setLanguage: (language: GenerationLanguage) => void;
  overrides: Record<string, LessonSelection>;
  setOverride: (lessonId: string, selection: LessonSelection | null) => void;
  status: GenerationStatus | null;
  busy: boolean;
  generateLesson: (lessonId: string, language: GenerationLanguage, selection: LessonSelection) => Promise<void>;
  /** The whole course, or one section when `section` is given. */
  generateBatch: (section?: AdminSection) => Promise<void>;
}

const GenerationContext = createContext<GenerationContextValue | null>(null);

export function useCourseGeneration(): GenerationContextValue {
  const value = useContext(GenerationContext);
  if (!value) throw new Error('useCourseGeneration needs CourseGenerationProvider');
  return value;
}

export function CourseGenerationProvider({ courseId, sections, onFinished, children }: {
  courseId: string;
  sections: AdminSection[];
  onFinished: () => void;
  children: ReactNode;
}) {
  const [language, setLanguage] = useState<GenerationLanguage>('ka');
  const [overrides, setOverrides] = useState<Record<string, LessonSelection>>({});
  const [status, setStatus] = useState<GenerationStatus | null>(null);
  const [starting, setStarting] = useState(false);

  // A job started earlier (or in another tab) shows up when the editor opens.
  useEffect(() => {
    setStatus(null);
    setOverrides({});
    getGenerationStatus(courseId).then((s) => setStatus(s.running ? s : null)).catch(() => {});
  }, [courseId]);

  useEffect(() => {
    if (!status?.running) return;
    const timer = setTimeout(async () => {
      try {
        const next = await getGenerationStatus(courseId);
        setStatus(next);
        onFinished();
      } catch {
        setStatus({ ...status });
      }
    }, 5000);
    return () => clearTimeout(timer);
  }, [courseId, status, onFinished]);

  const setOverride = useCallback((lessonId: string, selection: LessonSelection | null) => {
    setOverrides((prev) => {
      const { [lessonId]: _dropped, ...rest } = prev;
      return selection ? { ...rest, [lessonId]: selection } : rest;
    });
  }, []);

  const start = async (run: () => Promise<{ message: string; data: { queuedLessons: number } }>) => {
    setStarting(true);
    try {
      const res = await run();
      if (res.data.queuedLessons > 0) setStatus({ running: true, total: res.data.queuedLessons, done: 0, failed: [] });
      else alert(res.message);
    } catch (err: any) {
      alert(err?.response?.data?.message || at('Failed to start AI generation.'));
    } finally {
      setStarting(false);
    }
  };

  const generateLesson: GenerationContextValue['generateLesson'] = (lessonId, lessonLanguage, selection) =>
    start(() => generateLessonVideo(lessonId, lessonLanguage, selection.formats, selection.assignmentTypes));

  const generateBatch: GenerationContextValue['generateBatch'] = (section) => {
    const lessons = (section ? [section] : sections).flatMap((s) => s.lessons);
    const chosen = lessons.map((l) => [l.id, overrides[l.id] ?? autoSelection(l)] as const);
    const lessonFormats = Object.fromEntries(chosen.map(([id, s]) => [id, s.formats]));
    // Only hand-picked types are sent; the server matches the rest and leaves existing assignments alone.
    const lessonAssignmentTypes = Object.fromEntries(
      lessons.flatMap((l) => (overrides[l.id]?.assignmentTypes.length ? [[l.id, overrides[l.id].assignmentTypes]] : []))
    );
    return start(() => generateCourseVideos(courseId, false, language, { sectionId: section?.id, lessonFormats, lessonAssignmentTypes }));
  };

  const busy = starting || Boolean(status?.running);

  return (
    <GenerationContext.Provider value={{ language, setLanguage, overrides, setOverride, status, busy, generateLesson, generateBatch }}>
      {children}
    </GenerationContext.Provider>
  );
}
