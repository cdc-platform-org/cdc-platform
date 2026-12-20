// "Your files are ready" box of Photo to CNC DXF (CncDxfStudio): one .zip (DXF R2000 + DXF R12 + SVG + JPG + README)
// as the main download, the files one by one below it (the JPG is rendered by the server, Backend cncDxf/jpgWriter.ts). The studio also starts the .zip by itself right after a
// generate (zipReadme() builds the README in the user's language). Copy: public/locales/<lang>/cncDxf.json.
// After a clean-up in the Pre-Flight editor the portrait tab passes `resolve` (services/cncEditedFiles.ts): every button
// then downloads the edited set, `files` only gives the size shown here.
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Download, FileArchive, Loader2 } from 'lucide-react';
import { toolSecondaryButton } from '../ToolShell';
import { downloadCncZip, downloadJpg, downloadText, jpgFilename, type CncFiles } from '../../../services/cncDxfService';

type TFunction = ReturnType<typeof useTranslation>['t'];

export function zipReadme(t: TFunction, files: CncFiles): string {
  return t('zipReadme', {
    w: files.widthMm.toFixed(1),
    h: files.heightMm.toFixed(1),
    r2000: files.filenames.dxf,
    r12: files.filenames.dxfR12,
    svg: files.filenames.svg,
    jpg: jpgFilename(files),
    interpolation: { escapeValue: false },
  });
}

export function downloadZip(t: TFunction, files: CncFiles): void {
  downloadCncZip(files, zipReadme(t, files));
}

interface Props {
  files: CncFiles;
  /** The set to download, when it differs from `files` (contours deleted in the Pre-Flight editor). */
  resolve?: () => Promise<CncFiles>;
  /** How many contours the user deleted (0 = the server's files as they came). */
  editedCount?: number;
  /** Every contour deleted: nothing to download until some are restored. */
  blocked?: boolean;
}

export default function CncReadyFiles({ files, resolve, editedCount = 0, blocked = false }: Props) {
  const { t } = useTranslation('cncDxf');
  const [busy, setBusy] = useState(false);
  const run = (action: (f: CncFiles) => void) => async () => {
    if (!resolve) { action(files); return; }
    setBusy(true);
    // A failed rebuild is reported by the caller (resolve shows the error line); the button just becomes usable again.
    try { action(await resolve()); } catch { /* reported by resolve */ } finally { setBusy(false); }
  };
  const off = busy || blocked;
  return (
    <div className="rounded-3xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 p-5" data-testid="cnc-ready">
      <h2 className="text-base font-black text-emerald-900 dark:text-emerald-200">{t('readyTitle')}</h2>
      <p className="mt-1 text-sm text-emerald-800 dark:text-emerald-300">{t('readyHint', { w: files.widthMm.toFixed(1), h: files.heightMm.toFixed(1) })}</p>
      {editedCount > 0 && <p className="mt-1 text-sm font-semibold text-emerald-900 dark:text-emerald-200" data-testid="cnc-ready-edited">{t('readyEdited', { count: editedCount })}</p>}
      <button type="button" disabled={off} className="mt-3 inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-600 to-emerald-600 px-6 py-3.5 text-base font-black text-white shadow-lg shadow-cyan-600/25 transition hover:brightness-110 focus:outline-none focus-visible:ring-4 focus-visible:ring-cyan-300 disabled:opacity-50" onClick={run((f) => downloadZip(t, f))} data-testid="cnc-download-zip">
        {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <FileArchive className="h-5 w-5" aria-hidden />}{t('downloadZip')}
      </button>
      <p className="mt-2 text-xs text-emerald-800/80 dark:text-emerald-300/80">{t('zipContents')}</p>
      <p className="mt-4 text-xs font-bold uppercase tracking-wider text-emerald-900/70 dark:text-emerald-200/70">{t('separateFiles')}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" disabled={off} className={toolSecondaryButton} onClick={run((f) => downloadText(f.dxf, f.filenames.dxf, 'application/dxf'))} data-testid="cnc-download-r2000"><Download className="w-4 h-4" aria-hidden />{t('downloadDxf2000')}</button>
        <button type="button" disabled={off} className={toolSecondaryButton} onClick={run((f) => downloadText(f.dxfR12, f.filenames.dxfR12, 'application/dxf'))} data-testid="cnc-download-r12"><Download className="w-4 h-4" aria-hidden />{t('downloadDxf12')}</button>
        <button type="button" disabled={off} className={toolSecondaryButton} onClick={run((f) => downloadText(f.svg, f.filenames.svg, 'image/svg+xml'))}><Download className="w-4 h-4" aria-hidden />{t('downloadSvg')}</button>
        {files.jpg && <button type="button" disabled={off} className={toolSecondaryButton} onClick={run((f) => downloadJpg(f))} data-testid="cnc-download-jpg"><Download className="w-4 h-4" aria-hidden />{t('downloadJpg')}</button>}
      </div>
      <p className="mt-3 text-xs text-emerald-800/80 dark:text-emerald-300/80">{t('formatsHint')}</p>
    </div>
  );
}
