// "Your files" dialog on the store product page: shown when a purchased product
// has more than one downloadable file (Backend's products.ts GET /:id/download
// `files`). Each file is a real <a> the buyer clicks themselves — opening
// several tabs programmatically after an await would be popup-blocked for all
// but the first. The links are short-lived, so this list is only kept while
// open, never cached. A portal on <body> so the sticky header and the mobile
// bars can't sit on top of it. Fetching the links lives in pages/store/[id].tsx.
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Download, ShieldAlert, X } from 'lucide-react';
import { ProductFile, ProductLicenseType, LICENSE_LABELS } from '../../services/productService';

interface ProductDownloadListProps {
  files: ProductFile[];
  licenseType: ProductLicenseType | null;
  lang: 'ka' | 'en';
  onClose: () => void;
}

const LABELS = {
  ka: { title: 'ჩამოსატვირთი ფაილები', download: 'ჩამოტვირთვა', close: 'დახურვა', file: 'ფაილი' },
  en: { title: 'Your files', download: 'Download', close: 'Close', file: 'File' },
};

export default function ProductDownloadList({ files, licenseType, lang, onClose }: ProductDownloadListProps) {
  const l = LABELS[lang];
  const license = licenseType ? LICENSE_LABELS[licenseType] : null;
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // The page passes a new onClose on every render; keeping it in a ref lets the
  // effect below run once, so focus and scroll lock aren't reset mid-use.
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const root = document.documentElement;
    const scrollbar = window.innerWidth - root.clientWidth;
    const previous = { root: root.style.overflow, body: document.body.style.overflow, pad: document.body.style.paddingRight };
    // Both elements: globals.css sets overflow-x on <html>, so locking only
    // <body> would not stop the page behind from scrolling.
    root.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onCloseRef.current(); return; }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      // Keep Tab inside the dialog.
      const items = dialogRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])');
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const inside = dialogRef.current.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (!inside || document.activeElement === last)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      root.style.overflow = previous.root;
      document.body.style.overflow = previous.body;
      document.body.style.paddingRight = previous.pad;
      opener?.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center overscroll-contain bg-black/50 p-4" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={l.title}
        // dvh where supported: on phones 85vh ignores the browser's address bar.
        className="flex max-h-[85vh] supports-[height:100dvh]:max-h-[85dvh] w-full max-w-md flex-col rounded-2xl bg-white dark:bg-slate-900 p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex shrink-0 items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">{l.title}</h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label={l.close} className="rounded-lg p-2 -m-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>
        {license && licenseType === 'PERSONAL_USE' && (
          <div data-testid="license-notice" className="mb-3 flex shrink-0 gap-2 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-500/10 dark:border-amber-500/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{lang === 'ka' ? license.descriptionKa : license.descriptionEn}</span>
          </div>
        )}
        {/* The only part that scrolls; min-h-0 lets a flex child shrink below its content. */}
        <ul className="-mr-2 min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-2">
          {files.map((f, i) => (
            <li key={`${i}-${f.url}`} className="flex items-center gap-3 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2">
              <span title={f.name || undefined} className="min-w-0 flex-1 truncate text-sm text-slate-700 dark:text-slate-200">{f.name || `${l.file} ${i + 1}`}</span>
              <a
                href={f.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white no-underline hover:bg-emerald-700"
              >
                <Download className="w-3.5 h-3.5" /> {l.download}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
