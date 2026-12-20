// Photos -> PDF tab of the QR generator (QrGeneratorView.tsx): pick photos (file picker or drag and drop), see them as numbered pages,
// change the order (drag, or the arrow buttons on touch screens / keyboard), remove pages, give the PDF an optional title, and send
// them. The server builds and stores the PDF with its pages as web images and answers with the photo page link (<site>/qr/<id>), which
// the parent puts into the QR preview: a scan opens the photos at once; the PDF stays a secondary download (its short link).
// Limits come from the parent (billing status): free = 5 photos with an upgrade prompt above that (opens the plan dialog, QrPlanPanel.tsx),
// plan/admin = 30. The server enforces the same (Backend routes/qrUploads.ts). Texts: imagesToPdfCopy.ts. Browser-side checks and
// shrinking: qrPdfImages.ts. API: services/qrUploadService.ts.
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { ChevronLeft, ChevronRight, Download, ExternalLink, FileCheck2, ImagePlus, Loader2, Sparkles, Trash2, X } from 'lucide-react';
import { createQrPdfFromImages, type QrPdfResult } from '../../../services/qrUploadService';
import { IMAGES_TO_PDF_COPY } from './imagesToPdfCopy';
import { PDF_IMAGE_ACCEPT, PDF_PICK_MAX_MB, pdfImageProblem, pdfUploadName, shrinkForPdf, type PdfImageProblem } from './qrPdfImages';

export interface ImagesToPdfLimits { maxImages: number; maxTotalMb: number; maxImageMb: number; planMaxImages: number }

interface Props {
  lang: 'ka' | 'en';
  limits: ImagesToPdfLimits;
  /** Free tier: the counter says "free limit" and going over it offers a plan. */
  isFree: boolean;
  /** False while the account's tier is still loading: photos cannot be added yet, so a plan user is never capped at the free 5. */
  ready: boolean;
  /** The PDF (and photo page) now in the QR preview (null = none). */
  result: QrPdfResult | null;
  onResult: (result: QrPdfResult | null) => void;
  onChoosePlan: () => void;
  /** The server refused the count for the plan: the parent refreshes the billing status. */
  onPlanLimit: () => void;
  /** The server refused the upload itself (a free account after the promo): the parent opens the plan dialog and refreshes the status. */
  onPlanRequired: () => void;
}

interface Item { id: number; file: File; preview: string }
type Phase = 'preparing' | 'uploading' | 'building';
type ApiError = { response?: { status?: number; data?: { code?: string; index?: number; maxMb?: number; maxTotalMb?: number; maxImages?: number } } };

const PAGE_DRAG_TYPE = 'application/x-cdc-pdf-page';
const MB = 1024 * 1024;
let nextItemId = 1;
const iconButton = 'inline-flex h-8 w-8 items-center justify-center rounded-md bg-slate-900/85 text-slate-100 hover:bg-violet-600 disabled:opacity-30 disabled:hover:bg-slate-900/85';
const listNames = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', '));

export default function ImagesToPdfPanel({ lang, limits, isFree, ready, result, onResult, onChoosePlan, onPlanLimit, onPlanRequired }: Props) {
  const t = IMAGES_TO_PDF_COPY[lang];
  const { maxImages, maxTotalMb, maxImageMb, planMaxImages } = limits;
  const [items, setItems] = useState<Item[]>([]);
  const [title, setTitle] = useState('');
  const [skipped, setSkipped] = useState<Record<PdfImageProblem, string[]>>({ type: [], size: [], empty: [] });
  // The photo count that was hit (by picking too many, or the server refusing the count) and how many photos did not fit. Kept with the
  // limit it belongs to: when the tier changes (the status arrives, a plan is bought) the old message no longer applies and disappears.
  const [limitHitFor, setLimitHitFor] = useState<number | null>(null);
  const [notAdded, setNotAdded] = useState(0);
  const [phase, setPhase] = useState<Phase | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [badIndex, setBadIndex] = useState<number | null>(null);
  const [stale, setStale] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  // Frees the photo previews when the panel goes away (the list itself frees them on remove).
  const itemsRef = useRef(items);
  useEffect(() => { itemsRef.current = items; }, [items]);
  useEffect(() => () => itemsRef.current.forEach((i) => URL.revokeObjectURL(i.preview)), []);

  const busy = phase !== null;
  const overLimit = items.length > maxImages;
  const limitHit = limitHitFor === maxImages || overLimit;
  const notAddedNow = limitHitFor === maxImages ? notAdded : 0;

  // Any change to the pages or the title makes the PDF in the preview out of date: the QR is taken away until the PDF is made again.
  const touched = () => {
    setError(null);
    setBadIndex(null);
    if (result) { onResult(null); setStale(true); }
  };

  const addFiles = (files: FileList | File[] | null) => {
    if (!files || busy || !ready) return;
    const nextSkipped: Record<PdfImageProblem, string[]> = { type: [], size: [], empty: [] };
    const accepted: File[] = [];
    for (const file of Array.from(files)) {
      // Up to PDF_PICK_MAX_MB is taken: a big photo is shrunk before upload; create() checks the result against maxImageMb.
      const problem = pdfImageProblem(file, PDF_PICK_MAX_MB);
      if (problem) nextSkipped[problem].push(file.name); else accepted.push(file);
    }
    const room = Math.max(0, maxImages - items.length);
    const taken = accepted.slice(0, room);
    setSkipped(nextSkipped);
    setNotAdded(accepted.length - taken.length);
    setLimitHitFor(accepted.length > taken.length ? maxImages : null);
    if (taken.length) {
      touched();
      setItems((prev) => [...prev, ...taken.map((file) => ({ id: nextItemId++, file, preview: URL.createObjectURL(file) }))]);
    }
  };

  const move = (from: number, to: number) => {
    // `from` may come from a drag out of another tab of this tool: only a page of this list can move.
    if (busy || !Number.isInteger(from) || from < 0 || from >= items.length || from === to || to < 0 || to >= items.length) return;
    touched();
    setItems((prev) => { const next = [...prev]; const [it] = next.splice(from, 1); next.splice(to, 0, it); return next; });
  };

  const removeAt = (index: number) => {
    if (busy) return;
    touched();
    setLimitHitFor(null);
    setItems((prev) => { URL.revokeObjectURL(prev[index].preview); return prev.filter((_, i) => i !== index); });
  };

  const removeAll = () => {
    if (busy) return;
    touched();
    items.forEach((i) => URL.revokeObjectURL(i.preview));
    setItems([]);
    setLimitHitFor(null);
    setSkipped({ type: [], size: [], empty: [] });
  };

  const showError = (e: unknown) => {
    const response = (e as ApiError)?.response;
    const data = response?.data ?? {};
    if (data.code === 'PLAN_LIMIT_IMAGES') { setNotAdded(0); setLimitHitFor(maxImages); onPlanLimit(); return; }
    // A free account after the promo (the page was opened before the cutoff, or the status could not be read): the plan dialog opens at
    // once, and the refreshed status then locks this tab with a plan prompt.
    if (data.code === 'PLAN_REQUIRED') { onPlanRequired(); return; }
    if (data.code === 'INVALID_IMAGE' && typeof data.index === 'number') { setBadIndex(data.index); setError(t.invalidImage(data.index + 1)); return; }
    const messages: Record<string, string> = {
      TOO_MANY_IMAGES: t.planMaxReached(data.maxImages ?? maxImages),
      IMAGE_TOO_LARGE: t.imageTooLarge(data.maxMb ?? maxImageMb),
      PDF_UPLOAD_TOO_LARGE: t.totalTooLarge(data.maxTotalMb ?? maxTotalMb),
      PDF_TOO_LARGE: t.pdfTooLarge(data.maxMb ?? maxTotalMb),
      STORAGE_LIMIT: t.storageFull,
      PDF_IN_PROGRESS: t.inProgress,
    };
    setError((data.code && messages[data.code]) || (response?.status === 429 ? t.rateLimited : t.failed));
  };

  const create = async () => {
    if (!items.length || busy || overLimit) return;
    setError(null);
    setBadIndex(null);
    setPhase('preparing');
    try {
      const images: { blob: Blob; name: string }[] = [];
      for (let i = 0; i < items.length; i++) {
        const blob = await shrinkForPdf(items[i].file);
        if (blob.size > maxImageMb * MB) { setBadIndex(i); setError(t.photoTooLarge(i + 1, maxImageMb)); return; }
        images.push({ blob, name: pdfUploadName(i, blob) });
      }
      if (images.reduce((sum, img) => sum + img.blob.size, 0) > maxTotalMb * MB) { setError(t.totalTooLarge(maxTotalMb)); return; }
      setPhase('uploading');
      setProgress(0);
      const made = await createQrPdfFromImages(images, title, (percent) => { setProgress(percent); if (percent >= 100) setPhase('building'); });
      setStale(false);
      onResult(made);
    } catch (e) {
      showError(e);
    } finally {
      setPhase(null);
    }
  };

  const onZoneDragOver = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    setDropActive(true);
  };
  const onZoneDrop = (e: DragEvent) => {
    setDropActive(false);
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    addFiles(e.dataTransfer.files);
  };

  const counter = isFree ? t.counterFree(items.length, maxImages) : t.counterPlan(items.length, maxImages);
  const full = items.length >= maxImages;

  return (
    <div className="mt-4 space-y-4" data-testid="qr-pdf-panel">
      <input ref={fileRef} type="file" id="qr-pdf-files" multiple accept={PDF_IMAGE_ACCEPT} className="sr-only" disabled={busy || !ready}
        onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} data-testid="qr-pdf-input" />
      <label htmlFor="qr-pdf-files" onDragOver={onZoneDragOver} onDragLeave={() => setDropActive(false)} onDrop={onZoneDrop} data-testid="qr-pdf-dropzone"
        className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-7 text-center text-sm text-slate-300 ${dropActive ? 'border-cyan-400 bg-cyan-500/10' : 'border-slate-600 bg-slate-950 hover:border-cyan-400'} ${busy || !ready ? 'pointer-events-none opacity-60' : ''}`}>
        {ready ? <ImagePlus className="h-6 w-6 text-cyan-300" aria-hidden /> : <Loader2 className="h-6 w-6 animate-spin text-cyan-300" aria-hidden />}
        <span className="font-bold">{t.choose}</span>
        <span className="text-xs text-slate-500">{t.formats}</span>
      </label>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`rounded-md px-2.5 py-1 text-xs font-bold ${full ? 'bg-amber-500/15 text-amber-200' : 'bg-slate-800 text-slate-200'}`} aria-live="polite" data-testid="qr-pdf-counter">{counter}</p>
        {items.length > 0 && (
          <button type="button" onClick={removeAll} disabled={busy} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-red-300 disabled:opacity-40">
            <Trash2 className="h-3.5 w-3.5" aria-hidden />{t.removeAll}
          </button>
        )}
      </div>

      {limitHit && isFree && (
        <div className="rounded-xl border border-cyan-500/50 bg-cyan-500/10 p-4 text-sm text-slate-100" role="alert" data-testid="qr-pdf-upgrade">
          <p className="flex gap-2 font-bold"><Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" aria-hidden />{t.upgradeTitle(maxImages)}</p>
          <p className="mt-1 text-slate-300">{notAddedNow > 0 && `${t.notAdded(notAddedNow)} `}{overLimit && `${t.removeExtra(items.length - maxImages)} `}{t.upgradeBody(planMaxImages)}</p>
          <button type="button" onClick={onChoosePlan} className="mt-3 rounded-lg bg-cyan-500 px-3 py-2 text-sm font-bold text-slate-950 hover:bg-cyan-400" data-testid="qr-pdf-choose-plan">{t.choosePlan}</button>
        </div>
      )}
      {limitHit && !isFree && <p role="alert" className="text-sm text-amber-200" data-testid="qr-pdf-max">{t.planMaxReached(maxImages)}{notAddedNow > 0 && ` ${t.notAdded(notAddedNow)}`}{overLimit && ` ${t.removeExtra(items.length - maxImages)}`}</p>}
      {(['type', 'size', 'empty'] as const).map((kind) => skipped[kind].length > 0 && (
        <p key={kind} role="alert" className="text-xs text-amber-200">
          {kind === 'type' ? t.skippedType(listNames(skipped.type)) : kind === 'size' ? t.skippedSize(listNames(skipped.size), PDF_PICK_MAX_MB) : t.skippedEmpty(listNames(skipped.empty))}
        </p>
      ))}

      {items.length > 0 && (
        <>
          <ol className="grid grid-cols-3 gap-2 sm:grid-cols-4" aria-label={t.pages} data-testid="qr-pdf-pages">
            {items.map((item, i) => (
              <li key={item.id} draggable={!busy} data-testid="qr-pdf-page"
                onDragStart={(e) => { e.dataTransfer.setData(PAGE_DRAG_TYPE, String(i)); e.dataTransfer.effectAllowed = 'move'; }}
                onDragOver={(e) => { if (e.dataTransfer.types.includes(PAGE_DRAG_TYPE)) e.preventDefault(); }}
                onDrop={(e) => { const from = e.dataTransfer.getData(PAGE_DRAG_TYPE); if (from !== '') { e.preventDefault(); e.stopPropagation(); move(Number(from), i); } }}
                className={`relative aspect-[3/4] overflow-hidden rounded-lg border bg-slate-950 ${badIndex === i ? 'border-red-400 ring-2 ring-red-400' : 'border-slate-700'} ${busy ? '' : 'cursor-grab active:cursor-grabbing'}`}>
                <img src={item.preview} alt={t.page(i + 1)} className="h-full w-full object-cover" draggable={false} decoding="async" loading="lazy" />
                <span className="absolute left-1.5 top-1.5 rounded bg-slate-900/85 px-1.5 py-0.5 text-[11px] font-bold text-white" data-testid="qr-pdf-page-number">{i + 1}</span>
                <button type="button" onClick={() => removeAt(i)} disabled={busy} aria-label={t.remove(i + 1)} className={`absolute right-1 top-1 ${iconButton}`}><X className="h-4 w-4" aria-hidden /></button>
                <div className="absolute inset-x-1 bottom-1 flex justify-between">
                  <button type="button" onClick={() => move(i, i - 1)} disabled={busy || i === 0} aria-label={t.moveEarlier(i + 1)} className={iconButton} data-testid="qr-pdf-earlier"><ChevronLeft className="h-4 w-4" aria-hidden /></button>
                  <button type="button" onClick={() => move(i, i + 1)} disabled={busy || i === items.length - 1} aria-label={t.moveLater(i + 1)} className={iconButton} data-testid="qr-pdf-later"><ChevronRight className="h-4 w-4" aria-hidden /></button>
                </div>
              </li>
            ))}
          </ol>
          {items.length > 1 && <p className="text-xs text-slate-500">{t.orderHint}</p>}
        </>
      )}

      <div>
        <label htmlFor="qr-pdf-title" className="mb-1 block text-xs font-semibold text-slate-300">{t.titleLabel}</label>
        <input id="qr-pdf-title" value={title} maxLength={120} disabled={busy} placeholder={t.titlePlaceholder} autoComplete="off" data-testid="qr-pdf-title"
          onChange={(e) => { touched(); setTitle(e.target.value); }}
          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400" />
      </div>

      <button type="button" onClick={create} disabled={!items.length || busy || overLimit} data-testid="qr-pdf-create"
        className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-cyan-500 to-violet-600 px-4 py-2.5 text-sm font-bold text-white hover:from-cyan-400 hover:to-violet-500 disabled:cursor-not-allowed disabled:opacity-40">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <FileCheck2 className="h-4 w-4" aria-hidden />}
        {phase === 'preparing' ? t.preparing : phase === 'uploading' ? t.uploading(progress) : phase === 'building' ? t.building : t.create}
      </button>
      {phase === 'uploading' && (
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-800" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-fuchsia-500 transition-all" style={{ width: `${progress}%` }} />
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-300" data-testid="qr-pdf-error">{error}</p>}
      {stale && !result && !busy && <p className="text-xs text-amber-200">{t.stale}</p>}
      {result && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-100" data-testid="qr-pdf-done">
          <p>{t.done(result.pages)}</p>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {result.viewerUrl && (
              <a href={result.viewerUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-bold text-cyan-200 underline-offset-2 hover:underline" data-testid="qr-pdf-viewer">
                <ExternalLink className="h-4 w-4" aria-hidden />{t.viewPhotos}
              </a>
            )}
            <a href={result.url} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1.5 underline-offset-2 hover:underline ${result.viewerUrl ? 'text-xs text-emerald-200/90' : 'font-bold text-cyan-200'}`} data-testid="qr-pdf-view">
              <Download className="h-4 w-4" aria-hidden />{t.viewPdf}
            </a>
          </div>
          <p className="mt-2 text-xs text-emerald-200/80">{result.viewerUrl ? t.viewerNote : t.linkNote}</p>
        </div>
      )}
    </div>
  );
}
