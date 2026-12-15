/**
 * Exam violation evidence - the "violation pictures" block on one attempt's report card (exam owner / admin view).
 * Exports: default EvidenceGallery.
 * Collapsed until opened. Opening loads the list (metadata only); each thumbnail asks for its own short-lived signed link when it
 * scrolls into view, so a long list costs nothing until it is looked at. A click opens the full-size modal (EvidenceLightbox).
 * Deleting removes every picture of the attempt on the server; the violation counts stay.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Loader2, Trash2 } from 'lucide-react';
import { EvidenceItem, deleteSubmissionEvidence, getEvidenceUrl, listSubmissionEvidence } from '../../../services/examEvidenceService';
import type { SupportedLocale } from '../../../utils/locale';
import { reviewCopy } from './evidenceCopy';
import EvidenceLightbox from './EvidenceLightbox';

const DOT: Record<EvidenceItem['severity'], string> = { LOW: 'bg-slate-400', MEDIUM: 'bg-amber-500', HIGH: 'bg-rose-500' };

function Thumb({ item, label, unavailable, onOpen }: { item: EvidenceItem; label: string; unavailable: string; onOpen: () => void }) {
  const holder = useRef<HTMLButtonElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const node = holder.current;
    if (!node) return;
    let cancelled = false;
    const load = () =>
      getEvidenceUrl(item.id)
        .then((link) => !cancelled && setUrl(link.url))
        .catch(() => !cancelled && setFailed(true));
    if (typeof IntersectionObserver === 'undefined') {
      load();
      return () => {
        cancelled = true;
      };
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        observer.disconnect();
        load();
      }
    });
    observer.observe(node);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [item.id]);

  return (
    <button
      ref={holder}
      type="button"
      onClick={onOpen}
      aria-label={label}
      className="relative block w-full aspect-video rounded-lg overflow-hidden bg-slate-200 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:ring-2 hover:ring-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500"
    >
      {url && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={label} loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-cover" onError={() => setFailed(true)} />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center px-2 text-center text-[10px] text-slate-500">{failed ? unavailable : <Loader2 className="w-4 h-4 animate-spin" />}</span>
      )}
      <span className={`absolute top-1.5 left-1.5 w-2.5 h-2.5 rounded-full ring-2 ring-white/80 ${DOT[item.severity]}`} />
    </button>
  );
}

interface Props {
  submissionId: string;
  /** Pictures stored for this attempt, from the session detail; nothing is shown when it is 0 or unknown. */
  count: number | undefined;
  lang: SupportedLocale;
  /** Retention period for the hint text (the server's setting); falls back to 30. */
  retentionDays?: number;
}

export default function EvidenceGallery({ submissionId, count, lang, retentionDays = 30 }: Props) {
  const copy = reviewCopy[lang] ?? reviewCopy.en;
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<EvidenceItem[] | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [active, setActive] = useState<EvidenceItem | null>(null);
  const [removed, setRemoved] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const locale = lang === 'ka' ? 'ka-GE' : lang;

  const load = useCallback(async () => {
    setState('loading');
    try {
      setItems(await listSubmissionEvidence(submissionId));
      setState('idle');
    } catch {
      setState('error');
    }
  }, [submissionId]);

  // The list is fetched the first time the block is opened (an event handler, not an effect).
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && items === null && state !== 'loading') load();
  };

  const closeLightbox = useCallback(() => setActive(null), []);

  if (!count || count < 1) return null;

  const handleDelete = async () => {
    if (!window.confirm(copy.deleteConfirm)) return;
    setDeleting(true);
    try {
      await deleteSubmissionEvidence(submissionId);
      setItems([]);
      setRemoved(true);
    } catch {
      setState('error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 p-3 mb-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-black uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
          <Camera className="w-3.5 h-3.5" /> {copy.title}
        </p>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className="min-h-[44px] sm:min-h-0 text-xs font-bold text-cyan-700 dark:text-cyan-400 hover:underline"
        >
          {open ? copy.hide : copy.show(removed ? 0 : count)}
        </button>
      </div>

      {open && (
        <div className="mt-2">
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2">{copy.hint(retentionDays)}</p>
          {state === 'loading' && <p className="text-xs text-slate-400">{copy.loading}</p>}
          {state === 'error' && (
            <p className="text-xs text-rose-500">
              {copy.loadFailed}{' '}
              <button type="button" onClick={load} className="font-bold underline">
                {copy.retry}
              </button>
            </p>
          )}
          {items && items.length === 0 && <p className="text-xs text-slate-400">{removed ? copy.deleted : copy.empty}</p>}
          {items && items.length > 0 && (
            <>
              <ul className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {items.map((item) => (
                  <li key={item.id}>
                    <Thumb item={item} label={copy.types[item.type]} unavailable={copy.unavailable} onOpen={() => setActive(item)} />
                    <p className="mt-1 text-[10px] font-bold text-slate-600 dark:text-slate-300 leading-tight">{copy.types[item.type]}</p>
                    <p className="text-[10px] text-slate-400">{new Date(item.capturedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</p>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                className="mt-3 min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 text-xs font-bold text-rose-600 dark:text-rose-400 hover:underline disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" /> {copy.deleteAll}
              </button>
            </>
          )}
        </div>
      )}

      {active && <EvidenceLightbox item={active} copy={copy} locale={locale} onClose={closeLightbox} />}
    </div>
  );
}
