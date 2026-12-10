/**
 * Shared state of AI generation in the curriculum editor: the KA/EN language, each lesson's format choice
 * (manual, else matched from the syllabus) and the running job's progress. Used by CurriculumEditor,
 * SectionCard and LessonRow; the buttons and menus live in those files.
 */
import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import type { AdminSection } from '../../../types/lms';
import {
  generateCourseVideos,
  generateLessonVideo,
  getGenerationStatus,
  type GenerationStatus,
  type LessonContentFormat,
} from '../../../services/courseService';
import { at } from '../../../i18n/admin';

export type GenerationLanguage = 'en' | 'ka';

export const FORMAT_OPTIONS: { key: LessonContentFormat; label: string; hint: string }[] = [
  { key: 'video', label: 'Video', hint: 'Slides + narrated video' },
  { key: 'slides', label: 'Slides', hint: 'Slide deck & visual cards' },
  { key: 'audioDrill', label: 'Audio Drill', hint: 'Listening & speaking drill' },
  { key: 'practice', label: 'Practice', hint: 'Practical exercise, scenario & quiz' },
];

const SPEAKING = /\b(pitch|pitching|storytelling|q&a|qa|interview|negotiation|outreach|networking|role-?play|presentation|speaking|pronunciation)\b|ფიჩ|სთორითელინგ|კითხვ|პრეზენტაცი|საუბარ|მოლაპარაკ/i;
const ANALYTICAL = /\b(metrics?|burn rate|runway|unit economics|valuation|models?|frameworks?|analysis|analytics|kpis?|roi|finance)\b|მეტრიკ|ბიუჯეტ|ანალიზ|ფინანს|მოდელ/i;

/** Reads titles and the assignment only: long notes mention "model" or "pitch" almost everywhere. */
export function inferFormats(lesson: { title: string; titleEn?: string | null; assignmentPrompt?: string | null }): LessonContentFormat[] {
  const text = [lesson.title, lesson.titleEn, lesson.assignmentPrompt].filter(Boolean).join(' ');
  if (SPEAKING.test(text)) return ['video', 'audioDrill', 'practice'];
  if (ANALYTICAL.test(text)) return ['slides', 'video', 'practice'];
  return ['video', 'slides', 'practice'];
}

interface GenerationContextValue {
  language: GenerationLanguage;
  setLanguage: (language: GenerationLanguage) => void;
  overrides: Record<string, LessonContentFormat[]>;
  setOverride: (lessonId: string, formats: LessonContentFormat[] | null) => void;
  status: GenerationStatus | null;
  busy: boolean;
  generateLesson: (lessonId: string, language: GenerationLanguage, formats: LessonContentFormat[]) => Promise<void>;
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
  const [overrides, setOverrides] = useState<Record<string, LessonContentFormat[]>>({});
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

  const setOverride = useCallback((lessonId: string, formats: LessonContentFormat[] | null) => {
    setOverrides((prev) => {
      const { [lessonId]: _dropped, ...rest } = prev;
      return formats ? { ...rest, [lessonId]: formats } : rest;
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

  const generateLesson: GenerationContextValue['generateLesson'] = (lessonId, lessonLanguage, formats) =>
    start(() => generateLessonVideo(lessonId, lessonLanguage, formats));

  const generateBatch: GenerationContextValue['generateBatch'] = (section) => {
    const lessons = (section ? [section] : sections).flatMap((s) => s.lessons);
    const lessonFormats = Object.fromEntries(lessons.map((l) => [l.id, overrides[l.id] ?? inferFormats(l)]));
    return start(() => generateCourseVideos(courseId, false, language, { sectionId: section?.id, lessonFormats }));
  };

  const busy = starting || Boolean(status?.running);

  return (
    <GenerationContext.Provider value={{ language, setLanguage, overrides, setOverride, status, busy, generateLesson, generateBatch }}>
      {children}
    </GenerationContext.Provider>
  );
}
