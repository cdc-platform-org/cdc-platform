/**
 * Editor for a finished children's book (FINAL_READY / COMPLETED): title, dedication, the short
 * introduction and every page's text, with autosave. Pictures are not touched here; a changed page
 * offers the free picture redraw (the revision form on the book page). Server: PUT /childrens-books/:id/content.
 * Used by pages/dashboard/tools/childrens-book.tsx.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { ArrowLeft, CheckCircle2, Loader2, AlertTriangle, Brush } from 'lucide-react';
import {
  BookProject,
  FinishedBookContentEdit,
  MAX_EDITED_STORY_TEXT_LENGTH,
  updateFinishedBookContent,
} from '../../../services/childrensBookService';
import PageThumbnail from './PageThumbnail';
import { bookFontFamily } from './bookFonts';

const AUTOSAVE_MS = 1500;
const RETRY_MS = 4000;
const TITLE_MAX = 120;
const DEDICATION_MAX = 300;
const BLURB_MAX = 800;

type Draft = { title: string; dedication: string; blurb: string; pages: Record<number, string> };
type SaveState = 'idle' | 'saving' | 'saved' | 'error';

function draftOf(book: BookProject): Draft {
  return {
    title: book.title,
    dedication: book.characterConfig?.dedication ?? '',
    blurb: book.storyPlan?.extras?.blurb ?? '',
    pages: Object.fromEntries((book.pages ?? []).map((p) => [p.pageNumber, p.storyText ?? ''])),
  };
}

// Only what differs from the last saved state, and only values the server
// accepts: an empty title / page is kept locally (shown as an error) but
// never sent, so a half-typed field can't wipe saved text.
function diff(draft: Draft, saved: Draft): FinishedBookContentEdit | null {
  const edit: FinishedBookContentEdit = {};
  if (draft.title.trim() !== saved.title.trim() && draft.title.trim() && draft.title.trim().length <= TITLE_MAX) edit.title = draft.title.trim();
  if (draft.dedication.trim() !== saved.dedication.trim() && draft.dedication.trim().length <= DEDICATION_MAX) edit.dedication = draft.dedication.trim() || null;
  if (draft.blurb.trim() !== saved.blurb.trim() && draft.blurb.trim() && draft.blurb.trim().length <= BLURB_MAX) edit.blurb = draft.blurb.trim();
  const pages = Object.entries(draft.pages)
    .filter(([n, text]) => text.trim() !== (saved.pages[Number(n)] ?? '').trim() && text.trim() && text.trim().length <= MAX_EDITED_STORY_TEXT_LENGTH)
    .map(([n, text]) => ({ pageNumber: Number(n), storyText: text }));
  if (pages.length) edit.pages = pages;
  return Object.keys(edit).length ? edit : null;
}

interface FinishedBookEditorProps {
  book: BookProject;
  // Page to scroll to and focus when the editor opens (pencil on a thumbnail).
  focusPage: number | null;
  onSaved: (book: BookProject) => void;
  onClose: () => void;
  // Opens the free picture redraw for that page; null once it is used.
  onRedraw: ((pageNumber: number) => void) | null;
}

export default function FinishedBookEditor({ book, focusPage, onSaved, onClose, onRedraw }: FinishedBookEditorProps) {
  const { t } = useTranslation('childrensBook');
  const [draft, setDraft] = useState<Draft>(() => draftOf(book));
  const saved = useRef<Draft>(draftOf(book));
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [editedPages, setEditedPages] = useState<Set<number>>(() => new Set(Object.keys(book.storyPlan?.extras?.textEditedAt ?? {}).map(Number)));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  const pageNumbers = useMemo(() => (book.pages ?? []).map((p) => p.pageNumber).sort((a, b) => a - b), [book.pages]);

  async function flush() {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (inFlight.current) { schedule(AUTOSAVE_MS); return; }
    const edit = diff(latestDraft.current, saved.current);
    if (!edit) return;
    inFlight.current = true;
    setSaveState('saving');
    try {
      const updated = await updateFinishedBookContent(book.id, edit);
      // Remember exactly what was sent as saved; typing that happened while
      // the request was in flight stays dirty and is saved next.
      saved.current = {
        title: edit.title ?? saved.current.title,
        dedication: edit.dedication !== undefined ? edit.dedication ?? '' : saved.current.dedication,
        blurb: edit.blurb ?? saved.current.blurb,
        pages: { ...saved.current.pages, ...Object.fromEntries((edit.pages ?? []).map((p) => [p.pageNumber, p.storyText])) },
      };
      setEditedPages(new Set(Object.keys(updated.storyPlan?.extras?.textEditedAt ?? {}).map(Number)));
      setSaveState('saved');
      onSaved(updated);
      if (diff(latestDraft.current, saved.current)) schedule(AUTOSAVE_MS);
    } catch {
      // 409 while the PDF is being written, or a network blip: keep the
      // draft and try again shortly.
      setSaveState('error');
      schedule(RETRY_MS);
    } finally {
      inFlight.current = false;
    }
  }

  function schedule(ms: number) {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush(); }, ms);
  }

  function update(patch: Partial<Draft>) {
    setDraft((d) => ({ ...d, ...patch }));
    setSaveState('idle');
    schedule(AUTOSAVE_MS);
  }

  // Leaving the editor (or the page) saves what is left right away.
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); void flush(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!focusPage) return;
    const field = document.getElementById(`book-edit-page-${focusPage}`) as HTMLTextAreaElement | null;
    field?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    field?.focus({ preventScroll: true });
  }, [focusPage]);

  const inputCls = 'w-full rounded-xl border border-cdc-border bg-cdc-surface px-3.5 py-2.5 text-cdc-ink focus:outline-none focus:ring-2 focus:ring-purple-500/40 focus:border-purple-500';
  const labelCls = 'block text-sm font-semibold text-cdc-ink mb-1.5';
  const fontFamily = bookFontFamily(book.characterConfig?.fontId);

  function fieldError(value: string, max: number, required: boolean) {
    if (required && !value.trim()) return t('edit.empty');
    if (value.trim().length > max) return t('edit.tooLong', { max });
    return null;
  }

  return (
    <section className="mb-6 rounded-xl border border-purple-200 bg-purple-50/40 p-4 sm:p-5" data-testid="finished-book-editor" aria-labelledby="finished-book-editor-title">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="finished-book-editor-title" className="font-semibold text-cdc-ink">{t('edit.editorTitle')}</h3>
          <p className="text-sm text-cdc-muted">{t('edit.editorHint')}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-cdc-muted inline-flex items-center gap-1" aria-live="polite" data-testid="finished-book-save-state">
            {saveState === 'saving' && <><Loader2 className="h-3.5 w-3.5 animate-spin" /> {t('edit.saving')}</>}
            {saveState === 'saved' && <><CheckCircle2 className="h-3.5 w-3.5 text-green-600" /> {t('edit.saved')}</>}
            {saveState === 'error' && <><AlertTriangle className="h-3.5 w-3.5 text-amber-600" /> {t('edit.saveRetrying')}</>}
          </span>
          <button type="button" onClick={() => { void flush(); onClose(); }} className="px-4 py-2 rounded-lg border border-cdc-border bg-cdc-surface text-cdc-ink text-sm font-medium inline-flex items-center gap-1">
            <ArrowLeft className="h-4 w-4" /> {t('edit.backButton')}
          </button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="book-edit-title" className={labelCls}>{t('edit.bookTitleLabel')}</label>
          <input id="book-edit-title" className={inputCls} maxLength={TITLE_MAX} value={draft.title} onChange={(e) => update({ title: e.target.value })} onBlur={() => void flush()} />
          {fieldError(draft.title, TITLE_MAX, true) && <p className="mt-1 text-xs text-red-600">{fieldError(draft.title, TITLE_MAX, true)}</p>}
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="book-edit-dedication" className={labelCls}>{t('edit.dedicationLabel')}</label>
          <input id="book-edit-dedication" className={inputCls} maxLength={DEDICATION_MAX} value={draft.dedication} onChange={(e) => update({ dedication: e.target.value })} onBlur={() => void flush()} />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="book-edit-blurb" className={labelCls}>{t('edit.blurbLabel')}</label>
          <textarea id="book-edit-blurb" rows={3} className={inputCls} maxLength={BLURB_MAX} value={draft.blurb} onChange={(e) => update({ blurb: e.target.value })} onBlur={() => void flush()} />
          <p className="mt-1 text-xs text-cdc-muted">{t('edit.blurbHint')}</p>
        </div>
      </div>

      <ol className="mt-5 space-y-4">
        {pageNumbers.map((n) => {
          const page = book.pages?.find((p) => p.pageNumber === n);
          const text = draft.pages[n] ?? '';
          const error = fieldError(text, MAX_EDITED_STORY_TEXT_LENGTH, true);
          return (
            <li key={n} className="grid gap-3 rounded-xl border border-cdc-border bg-cdc-surface p-3 sm:grid-cols-[96px_1fr]">
              <div className="h-24 w-24 overflow-hidden rounded-lg border border-cdc-border bg-cdc-bg flex items-center justify-center text-xs text-cdc-muted">
                {page?.acceptedEventId
                  ? <PageThumbnail bookId={book.id} pageNumber={n} version={page.acceptedEventId} label={t('pageLabel', { number: n })} alt={t('readerImageAlt', { title: book.title, number: n })} />
                  : t('pageLabel', { number: n })}
              </div>
              <div>
                <label htmlFor={`book-edit-page-${n}`} className={labelCls}>{t('pageLabel', { number: n })}</label>
                <textarea
                  id={`book-edit-page-${n}`}
                  rows={3}
                  className={inputCls}
                  style={{ fontFamily }}
                  value={text}
                  onChange={(e) => update({ pages: { ...draft.pages, [n]: e.target.value } })}
                  onBlur={() => void flush()}
                />
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className={error ? 'text-red-600' : 'text-cdc-muted'}>{error ?? `${text.trim().length}/${MAX_EDITED_STORY_TEXT_LENGTH}`}</span>
                  {editedPages.has(n) && (
                    onRedraw ? (
                      <button type="button" onClick={() => onRedraw(n)} className="inline-flex items-center gap-1 font-medium text-purple-700 hover:underline">
                        <Brush className="h-3.5 w-3.5" /> {t('edit.pictureMayNotMatch')} {t('edit.redrawFree')}
                      </button>
                    ) : (
                      <span className="text-cdc-muted">{t('edit.pictureMayNotMatch')} {t('edit.redrawUsed')}</span>
                    )
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
