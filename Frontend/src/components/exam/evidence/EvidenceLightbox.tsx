/**
 * Exam violation evidence - full-size view of one picture (modal). Exports: EvidenceLightbox.
 * Asks the server for a FRESH signed link when it opens (the thumbnail's link may be minutes old), shows the violation type,
 * time, severity and confidence next to the picture. Closes with the button, Escape or a click on the backdrop.
 */
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { EvidenceItem, getEvidenceUrl } from '../../../services/examEvidenceService';
import type { ReviewCopy } from './evidenceCopy';

interface Props {
  item: EvidenceItem;
  copy: ReviewCopy;
  locale: string;
  onClose: () => void;
}

const SEVERITY_STYLE: Record<EvidenceItem['severity'], string> = {
  LOW: 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/30',
  MEDIUM: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
  HIGH: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30',
};

export default function EvidenceLightbox({ item, copy, locale, onClose }: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    getEvidenceUrl(item.id)
      .then((link) => !cancelled && setUrl(link.url))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [item.id]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={copy.types[item.type]}
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label={copy.close}
          className="absolute top-2 right-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>
        <div className="pr-10 mb-3">
          <p className="text-sm font-black text-slate-900 dark:text-white">{copy.types[item.type]}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{new Date(item.capturedAt).toLocaleString(locale)}</p>
          <div className="flex flex-wrap items-center gap-2 mt-2">
            <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${SEVERITY_STYLE[item.severity]}`}>{copy.severity[item.severity]}</span>
            {item.confidence !== null && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {copy.confidence}: {Math.round(item.confidence * 100)}%
              </span>
            )}
          </div>
        </div>
        <div className="rounded-lg bg-black flex items-center justify-center min-h-[200px]">
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={copy.types[item.type]} referrerPolicy="no-referrer" className="max-h-[70vh] w-auto max-w-full rounded-lg" onError={() => setFailed(true)} />
          ) : (
            <p className="text-xs text-slate-300 p-6">{failed ? copy.unavailable : copy.loading}</p>
          )}
        </div>
        {failed && url && <p className="text-xs text-rose-500 mt-2">{copy.unavailable}</p>}
      </div>
    </div>
  );
}
