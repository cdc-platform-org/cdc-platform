/**
 * State of the curriculum editor's "Knowledge / RAG sources" panel: the picked folders, documents and glossary sets, the
 * no-AI coverage check (debounced, keywords only on the server), auto-match, and the 2-step flow
 * "Generate Syllabus (Preview)" (generationMode syllabus_only) -> "Build Full Course" (full_course from THAT preview).
 * A preview is tied to the selection and options it was made from: change them and Build waits for a new preview,
 * so what gets built is always what the admin looked at. API: services/courseRagService.ts.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { at, atf } from '../../../../i18n/admin';
import {
  autoMatchRagSources, checkRagSelection, generateCourseFromKnowledge, listRagSources,
  type RagLanguage, type RagSelectionCheck, type RagSourceList, type RagSyllabus,
} from '../../../../services/courseRagService';
import { ragErrorText } from './ragCopy';

export const RAG_LESSONS = { min: 3, max: 30, default: 10 } as const;
const CHECK_DEBOUNCE_MS = 500;

export type RagMessage = { tone: 'info' | 'error' | 'success'; text: string };

const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

export function useRagCourseGeneration(courseId: string, language: RagLanguage, onBuilt: () => void) {
  const [sources, setSources] = useState<RagSourceList | null>(null);
  const [loading, setLoading] = useState(false);
  const [folderIds, setFolderIds] = useState<string[]>([]);
  const [docKeys, setDocKeys] = useState<string[]>([]);
  const [lessonCount, setLessonCount] = useState<number>(RAG_LESSONS.default);
  const [focus, setFocus] = useState('');
  const [check, setCheck] = useState<RagSelectionCheck | null>(null);
  const [preview, setPreview] = useState<{ syllabus: RagSyllabus; signature: string } | null>(null);
  const [busy, setBusy] = useState<null | 'auto' | 'preview' | 'build'>(null);
  const [message, setMessage] = useState<RagMessage | null>(null);

  // A new course in the editor starts from an empty selection.
  useEffect(() => {
    setSources(null);
    setFolderIds([]);
    setDocKeys([]);
    setPreview(null);
    setCheck(null);
    setMessage(null);
  }, [courseId]);

  // The course whose picker was requested: one request per course, and a late answer for a previous course is dropped.
  const requestedFor = useRef<string | null>(null);

  /** Loads the picker the first time the panel opens (no request for admins who never open it); after a failure it may be retried. */
  const ensureLoaded = useCallback(async () => {
    if (requestedFor.current === courseId) return;
    requestedFor.current = courseId;
    setLoading(true);
    try {
      const list = await listRagSources(courseId);
      if (requestedFor.current === courseId) setSources(list);
    } catch (err) {
      if (requestedFor.current === courseId) requestedFor.current = null;
      setMessage({ tone: 'error', text: ragErrorText(err) });
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  const selection = useMemo(() => ({ folderIds, knowledgeSourceIds: docKeys }), [folderIds, docKeys]);
  const selectedCount = folderIds.length + docKeys.length;
  const signature = JSON.stringify([folderIds.slice().sort(), docKeys.slice().sort(), language, lessonCount, focus.trim()]);

  useEffect(() => {
    if (selectedCount === 0) {
      setCheck(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      checkRagSelection(courseId, selection, language)
        .then((result) => { if (!cancelled) setCheck(result); })
        .catch(() => { if (!cancelled) setCheck(null); });
    }, CHECK_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [courseId, selection, language, selectedCount]);

  const autoMatch = async () => {
    setBusy('auto');
    setMessage(null);
    try {
      const found = await autoMatchRagSources(courseId);
      if (found.knowledgeSourceIds.length === 0) {
        setMessage({ tone: 'info', text: at('No verified source matches this course title and description. Pick sources by hand or add sections manually.') });
      } else {
        setDocKeys((prev) => Array.from(new Set([...prev, ...found.knowledgeSourceIds])));
        setMessage({ tone: 'info', text: atf('Auto-match added {0} matching source(s). Review them before generating.', found.knowledgeSourceIds.length) });
      }
    } catch (err) {
      setMessage({ tone: 'error', text: ragErrorText(err) });
    } finally {
      setBusy(null);
    }
  };

  const generatePreview = async () => {
    setBusy('preview');
    setMessage(null);
    try {
      const result = await generateCourseFromKnowledge(courseId, {
        generationMode: 'syllabus_only', ...selection, language, lessonCount, ...(focus.trim() ? { focus: focus.trim() } : {}),
      });
      setPreview({ syllabus: result.syllabus, signature });
    } catch (err) {
      setPreview(null);
      setMessage({ tone: 'error', text: ragErrorText(err) });
    } finally {
      setBusy(null);
    }
  };

  const previewStale = Boolean(preview && preview.signature !== signature);

  const buildCourse = async () => {
    if (!preview || previewStale) return;
    setBusy('build');
    setMessage(null);
    try {
      const result = await generateCourseFromKnowledge(courseId, {
        generationMode: 'full_course', previewId: preview.syllabus.previewId, ...selection, language,
      });
      const built = result.build ?? { sectionsCreated: 0, lessonsCreated: 0 };
      setPreview(null);
      setMessage({ tone: 'success', text: atf('Added {0} section(s) and {1} lesson(s) from the knowledge sources. Use "Generate whole course" for slides, video and quizzes.', built.sectionsCreated, built.lessonsCreated) });
      onBuilt();
    } catch (err) {
      setMessage({ tone: 'error', text: ragErrorText(err) });
    } finally {
      setBusy(null);
    }
  };

  return {
    sources, loading, ensureLoaded,
    folderIds, docKeys, selectedCount,
    toggleFolder: (id: string) => setFolderIds((prev) => toggle(prev, id)),
    toggleDoc: (key: string) => setDocKeys((prev) => toggle(prev, key)),
    clearSelection: () => { setFolderIds([]); setDocKeys([]); },
    lessonCount, setLessonCount, focus, setFocus,
    check, preview: preview?.syllabus ?? null, previewStale,
    busy, message, autoMatch, generatePreview, buildCourse,
  };
}

export type RagCourseGeneration = ReturnType<typeof useRagCourseGeneration>;
