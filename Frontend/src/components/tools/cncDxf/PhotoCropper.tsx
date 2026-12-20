// Crop & rotate dialog of Photo to CNC DXF (opened by CncDxfStudio right after a photo is chosen and by the
// "Crop / straighten" button). The user cuts away the table, laptop or wall before the contours are traced:
// aspect 1:1, 3:4 portrait or free, plus 90° turns. Pure canvas + pointer events (mouse and touch), no library;
// the result is a JPEG File at the picture's own resolution (already <= 2048 px, utils/downscaleImage.ts).
// Copy: public/locales/<lang>/cncDxf.json (crop*).
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'next-i18next';
import { Check, Crop, RotateCw, X } from 'lucide-react';

export type CropAspect = 'free' | '1:1' | '3:4';
/** Crop rectangle as fractions (0..1) of the rotated picture. */
export interface CropRect { x: number; y: number; w: number; h: number }
export interface CropState { rotation: number; aspect: CropAspect; rect: CropRect }

const RATIO: Record<Exclude<CropAspect, 'free'>, number> = { '1:1': 1, '3:4': 3 / 4 };
const MIN_SIDE = 0.08;
const FULL: CropRect = { x: 0, y: 0, w: 1, h: 1 };

/** Decodes a picture file (also used by the stencil touch-up, StencilEditor.tsx). */
export function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode failed')); };
    img.src = url;
  });
}

function rotated(img: HTMLImageElement, rotation: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const quarter = rotation % 180 !== 0;
  c.width = quarter ? img.naturalHeight : img.naturalWidth;
  c.height = quarter ? img.naturalWidth : img.naturalHeight;
  const ctx = c.getContext('2d')!;
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  return c;
}

/** Largest centred rectangle with this pixel aspect inside a W x H picture, at 92% so the handles stay reachable. */
function fitAspect(aspect: CropAspect, W: number, H: number): CropRect {
  if (aspect === 'free') return { x: 0.04, y: 0.04, w: 0.92, h: 0.92 };
  const r = RATIO[aspect];
  let w = 0.92;
  let h = (w * W) / (H * r);
  if (h > 0.92) { h = 0.92; w = (h * H * r) / W; }
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Drag = { mode: 'move' | 'nw' | 'ne' | 'sw' | 'se'; startX: number; startY: number; rect: CropRect };

interface Props {
  file: File;
  initial?: CropState | null;
  onCancel: () => void;
  onApply: (file: File, state: CropState) => void;
}

export default function PhotoCropper({ file, initial, onCancel, onApply }: Props) {
  const { t } = useTranslation('cncDxf');
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [rotation, setRotation] = useState(initial?.rotation ?? 0);
  const [aspect, setAspect] = useState<CropAspect>(initial?.aspect ?? 'free');
  const [rect, setRect] = useState<CropRect>(initial?.rect ?? FULL);
  const [source, setSource] = useState<HTMLCanvasElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);

  useEffect(() => { let on = true; void loadImage(file).then((i) => { if (on) setImg(i); }); return () => { on = false; }; }, [file]);
  useEffect(() => {
    if (!img) return;
    const c = rotated(img, rotation);
    setSource(c);
    setPreviewUrl(c.toDataURL('image/jpeg', 0.85));
  }, [img, rotation]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const chooseAspect = (next: CropAspect) => { setAspect(next); if (source) setRect(fitAspect(next, source.width, source.height)); };
  const rotate = () => {
    const next = (rotation + 90) % 360;
    setRotation(next);
    // The picture's sides swap: start again from a fresh frame of the chosen shape.
    if (img) setRect(fitAspect(aspect, next % 180 ? img.naturalHeight : img.naturalWidth, next % 180 ? img.naturalWidth : img.naturalHeight));
  };

  const onPointerDown = (mode: Drag['mode']) => (e: ReactPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drag.current = { mode, startX: e.clientX, startY: e.clientY, rect };
  };

  const onPointerMove = useCallback((e: ReactPointerEvent) => {
    const d = drag.current;
    const box = boxRef.current?.getBoundingClientRect();
    if (!d || !box || !source) return;
    const dx = (e.clientX - d.startX) / box.width;
    const dy = (e.clientY - d.startY) / box.height;
    const r = d.rect;
    if (d.mode === 'move') {
      setRect({ ...r, x: clamp(r.x + dx, 0, 1 - r.w), y: clamp(r.y + dy, 0, 1 - r.h) });
      return;
    }
    // Resize from a corner; the opposite corner stays put.
    const left = d.mode === 'nw' || d.mode === 'sw';
    const top = d.mode === 'nw' || d.mode === 'ne';
    const ax = left ? r.x + r.w : r.x;
    const ay = top ? r.y + r.h : r.y;
    let w = clamp(left ? r.w - dx : r.w + dx, MIN_SIDE, left ? ax : 1 - ax);
    let h = clamp(top ? r.h - dy : r.h + dy, MIN_SIDE, top ? ay : 1 - ay);
    if (aspect !== 'free') {
      const ratio = RATIO[aspect];
      // Follow the wider of the two moves, then shrink both if the frame would leave the picture.
      const hFromW = (w * source.width) / (source.height * ratio);
      if (hFromW <= (top ? ay : 1 - ay)) h = hFromW; else w = (h * source.height * ratio) / source.width;
      h = (w * source.width) / (source.height * ratio);
    }
    setRect({ x: left ? ax - w : ax, y: top ? ay - h : ay, w, h });
  }, [aspect, source]);

  const onPointerUp = () => { drag.current = null; };

  const apply = async () => {
    if (!source) return;
    const sx = Math.round(rect.x * source.width);
    const sy = Math.round(rect.y * source.height);
    const sw = Math.max(1, Math.round(rect.w * source.width));
    const sh = Math.max(1, Math.round(rect.h * source.height));
    const out = document.createElement('canvas');
    out.width = sw;
    out.height = sh;
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sw, sh);
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
    const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) return;
    const name = file.name.replace(/\.[^.]+$/, '') || 'photo';
    onApply(new File([blob], `${name}-crop.jpg`, { type: 'image/jpeg', lastModified: Date.now() }), { rotation, aspect, rect });
  };

  const handle = 'absolute h-5 w-5 rounded-full border-2 border-white bg-cyan-500 shadow touch-none';
  const pct = (v: number) => `${v * 100}%`;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 p-3" role="dialog" aria-modal="true" aria-labelledby="cnc-crop-title" data-testid="cnc-cropper">
      <div className="flex max-h-full w-full max-w-3xl flex-col gap-4 overflow-auto rounded-3xl bg-white p-4 shadow-2xl dark:bg-slate-900 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 id="cnc-crop-title" className="flex items-center gap-2 text-base font-black text-slate-900 dark:text-white"><Crop className="h-5 w-5 text-cyan-600" aria-hidden />{t('cropTitle')}</h2>
          <button type="button" onClick={onCancel} className="rounded-full p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={t('cropCancel')}><X className="h-5 w-5" aria-hidden /></button>
        </div>
        <p className="text-xs text-slate-500">{t('cropHint')}</p>

        <div className="flex justify-center rounded-2xl bg-slate-100 p-2 dark:bg-slate-950">
          {previewUrl ? (
            <div ref={boxRef} className="relative inline-block select-none" onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL being cropped, not a page image */}
              <img src={previewUrl} alt="" draggable={false} className="block max-h-[55vh] w-auto max-w-full" />
              <div className="pointer-events-none absolute inset-0 bg-slate-950/55" style={{ clipPath: `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${pct(rect.x)} ${pct(rect.y)}, ${pct(rect.x)} ${pct(rect.y + rect.h)}, ${pct(rect.x + rect.w)} ${pct(rect.y + rect.h)}, ${pct(rect.x + rect.w)} ${pct(rect.y)}, ${pct(rect.x)} ${pct(rect.y)})`, clipRule: 'evenodd' }} />
              <div className="absolute cursor-move touch-none border-2 border-white shadow-[0_0_0_1px_rgba(8,145,178,0.9)]" style={{ left: pct(rect.x), top: pct(rect.y), width: pct(rect.w), height: pct(rect.h) }} onPointerDown={onPointerDown('move')} data-testid="cnc-crop-frame">
                <span className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                  {Array.from({ length: 9 }, (_, i) => <span key={i} className="border border-white/25" />)}
                </span>
                <span className={`${handle} -left-2.5 -top-2.5 cursor-nwse-resize`} onPointerDown={onPointerDown('nw')} />
                <span className={`${handle} -right-2.5 -top-2.5 cursor-nesw-resize`} onPointerDown={onPointerDown('ne')} />
                <span className={`${handle} -bottom-2.5 -left-2.5 cursor-nesw-resize`} onPointerDown={onPointerDown('sw')} />
                <span className={`${handle} -bottom-2.5 -right-2.5 cursor-nwse-resize`} onPointerDown={onPointerDown('se')} data-testid="cnc-crop-handle-se" />
              </div>
            </div>
          ) : <p className="py-16 text-sm text-slate-500">{t('preparingPhoto')}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(['1:1', '3:4', 'free'] as CropAspect[]).map((a) => (
            <button key={a} type="button" onClick={() => chooseAspect(a)} aria-pressed={aspect === a}
              className={`rounded-full border px-3 py-1.5 text-xs font-bold ${aspect === a ? 'border-cyan-500 bg-cyan-50 text-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-200' : 'border-slate-300 text-slate-700 hover:border-cyan-400 dark:border-slate-700 dark:text-slate-200'}`}>
              {a === '1:1' ? t('cropSquare') : a === '3:4' ? t('cropPortrait') : t('cropFree')}
            </button>
          ))}
          <button type="button" onClick={rotate} className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-cyan-400 dark:border-slate-700 dark:text-slate-200" data-testid="cnc-crop-rotate">
            <RotateCw className="h-3.5 w-3.5" aria-hidden />{t('cropRotate')}
          </button>
          <button type="button" onClick={() => setRect(FULL)} className="text-xs font-semibold text-slate-500 underline-offset-2 hover:underline">{t('cropReset')}</button>
        </div>

        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={onCancel} className="rounded-2xl border border-slate-300 px-5 py-2.5 text-sm font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200">{t('cropCancel')}</button>
          <button type="button" onClick={() => void apply()} disabled={!source} className="inline-flex items-center gap-2 rounded-2xl bg-cyan-600 px-5 py-2.5 text-sm font-black text-white shadow-lg shadow-cyan-600/25 hover:bg-cyan-500 disabled:opacity-50" data-testid="cnc-crop-apply">
            <Check className="h-4 w-4" aria-hidden />{t('cropApply')}
          </button>
        </div>
      </div>
    </div>
  );
}
