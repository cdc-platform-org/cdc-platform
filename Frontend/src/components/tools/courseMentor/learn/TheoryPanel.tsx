/**
 * Personal Mentor (student) — the lesson's long-form theory page (800-1200 words: headings, worked examples, common
 * pitfalls). Loaded once per lesson from the server cache; the first student of a language triggers its generation.
 * A failure never blocks the lesson: the chat and tasks stay usable and "try again" reloads it.
 *
 * Layout: the "lesson at a glance" slide (TheorySlide.tsx) first, the full text folded behind one button (it is long and used
 * to push the tasks and the editor far down), then, when the theory has HTML/CSS/JavaScript samples, a practice code editor
 * (CodeWorkspace; the HTML result goes live after the student's first Run, never on page open) that the "Code editor" button
 * in the header jumps to. Every code block of the text can
 * be opened in that editor. Nothing typed there is graded: graded code still goes through the coding tasks (TaskCard.tsx).
 * Markdown rendering: TheoryMarkdown.tsx; normalising and outline: theoryLib.ts.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { BookOpenText, ChevronDown, Code2, Loader2 } from 'lucide-react';
import { fetchLessonTheory, apiErrorMessage } from '../../../../services/courseMentorService';
import TheoryMarkdown from './TheoryMarkdown';
import TheorySlide, { hasSlideContent } from './TheorySlide';
import CodeWorkspace from './CodeWorkspace';
import { TheoryCode, firstPracticeSample, normalizeTheory, practiceCodeOf, theoryOutline } from './theoryLib';

interface Practice { language: 'html' | 'javascript'; starter: string; code: string }

export default function TheoryPanel({ sessionId, lessonTitle }: { sessionId: string; lessonTitle: string }) {
  const { t } = useTranslation('courseMentor');
  const [theory, setTheory] = useState<{ text: string; words: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(true);
  // null = the default: the full text folded when there is a slide to show instead, open when there is not.
  const [full, setFull] = useState<boolean | null>(null);
  const editorRef = useRef<HTMLElement>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await fetchLessonTheory(sessionId);
      setTheory({ text: r.theory, words: r.words });
    } catch (err) {
      setError(apiErrorMessage(err, t('learn.theoryError')));
    }
  }, [sessionId, t]);

  useEffect(() => { setTheory(null); void load(); }, [load]);

  const markdown = useMemo(() => (theory ? normalizeTheory(theory.text) : ''), [theory]);
  const outline = useMemo(() => theoryOutline(markdown), [markdown]);
  const slide = hasSlideContent(outline);
  const showFull = full ?? !slide;

  // The editor opens with the theory's first runnable sample. The student's edits are kept together with the sample they
  // started from, so a new theory (another lesson / language) starts the editor again without a state-syncing effect.
  const firstPractice = useMemo<Practice | null>(() => {
    const sample = firstPracticeSample(outline.codeBlocks);
    return sample ? { language: sample.language, starter: sample.code, code: sample.code } : null;
  }, [outline]);
  const [edited, setEdited] = useState<{ base: Practice | null; value: Practice } | null>(null);
  const practice = edited && edited.base === firstPractice ? edited.value : firstPractice;
  const setPractice = useCallback((value: Practice) => setEdited({ base: firstPractice, value }), [firstPractice]);
  // Read by tryBlock, which stays stable so the rendered theory is not rebuilt on every key typed in the editor.
  const practiceRef = useRef(practice);
  useEffect(() => { practiceRef.current = practice; }, [practice]);

  const jumpToEditor = () => editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // "Try in editor" on a code block: loads it into the editor (asking first if the student changed the current code).
  const tryBlock = useCallback((block: TheoryCode) => {
    const next = practiceCodeOf(block);
    if (!next) return;
    const cur = practiceRef.current;
    if (cur && cur.code !== cur.starter && cur.code !== next.code && !window.confirm(t('learn.theory.replaceConfirm'))) return;
    setPractice({ language: next.language, starter: next.code, code: next.code });
    requestAnimationFrame(() => editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, [setPractice, t]);

  return (
    <>
      <section className="rounded-2xl border border-cdc-border bg-cdc-surface mb-6">
        {/* Wraps on phones: the title keeps at least 14rem, so the editor button drops below it instead of covering it. */}
        <div className="flex flex-wrap items-center gap-2 p-4">
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
            className="flex flex-1 basis-56 min-w-0 items-center gap-2 text-left bg-transparent border-none cursor-pointer p-0">
            <BookOpenText className="w-5 h-5 text-cdc-primary shrink-0" aria-hidden />
            <span className="flex-1 font-extrabold text-cdc-ink">{t('learn.theoryTitle')}</span>
            {theory && <span className="hidden sm:inline text-xs text-cdc-muted">{t('learn.theoryWords', { count: theory.words })}</span>}
            <ChevronDown className={`w-4 h-4 shrink-0 text-cdc-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {practice && (
            <button type="button" onClick={jumpToEditor}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border-none bg-cdc-primary px-3 py-2 text-xs font-bold text-white cursor-pointer">
              <Code2 className="w-4 h-4" aria-hidden />{t('learn.code.tab.editor')}
            </button>
          )}
        </div>
        {open && (
          <div className="px-4 pb-5">
            {!theory && !error && <p className="inline-flex items-center gap-2 text-sm text-cdc-muted"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t('learn.theoryLoading')}</p>}
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}{' '}
                <button type="button" onClick={() => void load()} className="font-bold underline bg-transparent border-none cursor-pointer text-red-600">{t('learn.theoryRetry')}</button>
              </p>
            )}
            {theory && <TheorySlide title={lessonTitle} outline={outline} />}
            {theory && slide && (
              <button type="button" onClick={() => setFull(!showFull)} aria-expanded={showFull}
                className="mt-4 inline-flex items-center gap-2 rounded-xl border border-cdc-border bg-cdc-bg px-4 py-2 text-sm font-bold text-cdc-ink cursor-pointer">
                <BookOpenText className="w-4 h-4 text-cdc-primary" aria-hidden />
                {showFull ? t('learn.theory.hideFull') : t('learn.theory.showFull', { count: theory.words })}
                <ChevronDown className={`w-4 h-4 text-cdc-muted transition-transform ${showFull ? 'rotate-180' : ''}`} aria-hidden />
              </button>
            )}
            {theory && showFull && (
              <div data-theory-full className="mt-4 max-h-[75vh] overflow-y-auto pr-1">
                <TheoryMarkdown markdown={markdown} onTry={practice ? tryBlock : undefined} />
              </div>
            )}
          </div>
        )}
      </section>

      {practice && (
        <section ref={editorRef} aria-label={t('learn.theory.practiceTitle')} className="mb-6 scroll-mt-24">
          <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 className="inline-flex items-center gap-2 text-base font-extrabold text-cdc-ink">
              <Code2 className="w-5 h-5 text-cdc-primary" aria-hidden />{t('learn.theory.practiceTitle')}
            </h3>
            <p className="text-xs text-cdc-muted">{t('learn.theory.practiceHint')}</p>
          </div>
          {/* key: loading another sample resets the editor's own state (open / maximized / last run). */}
          <CodeWorkspace key={practice.starter} code={practice.code} starter={practice.starter} language={practice.language}
            onChange={(code) => setPractice({ ...practice, code })} readOnly={false} live />
        </section>
      )}
    </>
  );
}
