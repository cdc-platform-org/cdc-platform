/**
 * Personal Mentor (student) — the lesson's long-form theory page (800-1200 words: headings, worked examples, common
 * pitfalls). Loaded once per lesson from the server cache; the first student of a language triggers its generation.
 * A failure never blocks the lesson: the chat and tasks stay usable and "try again" reloads it.
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';
import ReactMarkdown from 'react-markdown';
import { BookOpenText, ChevronDown, Loader2 } from 'lucide-react';
import { fetchLessonTheory, apiErrorMessage } from '../../../../services/courseMentorService';

export default function TheoryPanel({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation('courseMentor');
  const [theory, setTheory] = useState<{ text: string; words: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(true);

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

  return (
    <section className="rounded-2xl border border-cdc-border bg-cdc-surface mb-6">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="w-full flex items-center gap-2 p-4 text-left bg-transparent border-none cursor-pointer">
        <BookOpenText className="w-5 h-5 text-cdc-primary shrink-0" aria-hidden />
        <span className="flex-1 font-extrabold text-cdc-ink">{t('learn.theoryTitle')}</span>
        {theory && <span className="text-xs text-cdc-muted">{t('learn.theoryWords', { count: theory.words })}</span>}
        <ChevronDown className={`w-4 h-4 text-cdc-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div className="px-4 pb-5 max-h-[70vh] overflow-y-auto">
          {!theory && !error && <p className="inline-flex items-center gap-2 text-sm text-cdc-muted"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t('learn.theoryLoading')}</p>}
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}{' '}
              <button type="button" onClick={() => void load()} className="font-bold underline bg-transparent border-none cursor-pointer text-red-600">{t('learn.theoryRetry')}</button>
            </p>
          )}
          {theory && <div className="prose prose-sm max-w-none text-cdc-ink dark:prose-invert"><ReactMarkdown>{theory.text}</ReactMarkdown></div>}
        </div>
      )}
    </section>
  );
}
