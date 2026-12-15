// "Video guide" dialog of Photo to CNC DXF (header button in DxfAppShell): the admin's tutorial video
// (useToolTutorialVideo) and a short 4-step written guide, so the steps are there even while the video loads.
// Copy: public/locales/<lang>/cncDxfApp.json (tutorial*).
import { useEffect } from 'react';
import { useTranslation } from 'next-i18next';
import { PlayCircle, X } from 'lucide-react';
import VideoEmbed from '../shared/VideoEmbed';

const STEPS = ['tutorialStep1', 'tutorialStep2', 'tutorialStep3', 'tutorialStep4'] as const;

export default function DxfTutorialModal({ url, onClose }: { url: string; onClose: () => void }) {
  const { t } = useTranslation('cncDxfApp');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 p-3" role="dialog" aria-modal="true" aria-labelledby="dxf-tutorial-title" onClick={onClose} data-testid="dxf-tutorial-modal">
      <div className="max-h-full w-full max-w-3xl overflow-auto rounded-3xl bg-cdc-surface p-4 shadow-2xl sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id="dxf-tutorial-title" className="dxf-heading flex items-center gap-2 text-lg font-black"><PlayCircle className="h-5 w-5 text-cyan-600" aria-hidden />{t('tutorialTitle')}</h2>
          <button type="button" onClick={onClose} className="rounded-full p-2 text-cdc-muted hover:bg-cdc-bg" aria-label={t('tutorialClose')}><X className="h-5 w-5" aria-hidden /></button>
        </div>
        <VideoEmbed url={url} title={t('tutorialTitle')} />
        <ol className="mt-5 grid gap-3 sm:grid-cols-2">
          {STEPS.map((key, i) => (
            <li key={key} className="flex gap-3 rounded-2xl border border-cdc-border p-3 text-sm">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-cyan-600 text-xs font-black text-white">{i + 1}</span>
              <span className="leading-relaxed">{t(key)}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
