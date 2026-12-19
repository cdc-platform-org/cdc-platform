// The public photo page a LEGO QR code opens (pages/qr/[id].tsx): the photos of a photo QR or of Photos -> PDF, in order, as a clean
// vertical stack sized for a phone. No file download, no dialog: plain <img>s (the browser's own pinch-to-zoom works, the bare route's
// viewport does not block it); the first photo loads eagerly with high priority, the rest lazily, and known sizes reserve their space so
// nothing jumps. The PDF (Photos -> PDF only) is a small secondary button. The fixed corner button "make your own QR" links to the LEGO
// QR generator when the server says so (showCdcButton: a free QR, or the owner removed it but no longer pays: Backend qrBranding.ts).
// Texts: public/locales/<lang>/qrViewer.json. Data: services/qrViewerService.ts.
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { Download, Loader2, QrCode, RefreshCw } from 'lucide-react';
import type { QrViewerResult } from '../../services/qrViewerService';

interface Props {
  state: QrViewerResult | null;
  onRetry: () => void;
}

export default function QrPhotoViewer({ state, onRetry }: Props) {
  const { t } = useTranslation('qrViewer');
  const data = state?.status === 'ok' ? state.data : null;
  const total = data?.pages.length ?? 0;

  return (
    <main className={`min-h-screen bg-slate-950 text-slate-100 ${data?.showCdcButton ? 'pb-28' : 'pb-10'}`} data-testid="qr-viewer">
      {!state && (
        <p className="flex min-h-screen items-center justify-center gap-2 text-sm text-slate-400" role="status">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden />{t('loading')}
        </p>
      )}

      {state && state.status !== 'ok' && (
        <div className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 text-center" role="alert" data-testid={`qr-viewer-${state.status}`}>
          <p className="text-base font-bold">{t(state.status === 'missing' ? 'notFound' : state.status === 'limit' ? 'limit' : 'error')}</p>
          {state.status === 'error' && (
            <button type="button" onClick={onRetry} className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-600 px-4 py-2 text-sm font-bold hover:border-cyan-400">
              <RefreshCw className="h-4 w-4" aria-hidden />{t('retry')}
            </button>
          )}
        </div>
      )}

      {data && (
        <>
          <header className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
            <h1 className="min-w-0 truncate text-base font-bold" data-testid="qr-viewer-title">{data.title || t('pageTitle')}</h1>
            {data.pdfUrl && (
              <a href={data.pdfUrl} rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-cyan-400" data-testid="qr-viewer-pdf">
                <Download className="h-3.5 w-3.5" aria-hidden />{t('downloadPdf')}
              </a>
            )}
          </header>
          <ol className="mx-auto flex max-w-3xl flex-col gap-3 px-0 sm:px-4" data-testid="qr-viewer-pages">
            {data.pages.map((page, i) => (
              <li key={page.url} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element -- CDN photos of unknown hosts and sizes; next/image would need each host configured */}
                <img
                  src={page.url}
                  alt={t('pageAlt', { n: i + 1, total })}
                  width={page.width ?? undefined}
                  height={page.height ?? undefined}
                  loading={i < 2 ? 'eager' : 'lazy'}
                  decoding="async"
                  fetchPriority={i === 0 ? 'high' : 'auto'}
                  className="block h-auto w-full bg-slate-900 sm:rounded-lg"
                  data-testid="qr-viewer-page"
                />
                {total > 1 && <span className="absolute left-2 top-2 rounded bg-slate-950/75 px-1.5 py-0.5 text-[11px] font-bold">{i + 1} / {total}</span>}
              </li>
            ))}
          </ol>
          {data.showCdcButton && (
            <Link href="/tools/qr-generator" aria-label={t('ctaAria')} data-testid="qr-viewer-cdc-cta"
              className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-10 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-cyan-500 to-violet-600 px-4 py-2.5 text-sm font-bold text-white no-underline shadow-lg shadow-black/40 hover:from-cyan-400 hover:to-violet-500">
              <QrCode className="h-4 w-4" aria-hidden />{t('cta')}<span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-black tracking-wide">CDC</span>
            </Link>
          )}
        </>
      )}
    </main>
  );
}
