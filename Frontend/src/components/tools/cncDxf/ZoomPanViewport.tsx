// Zoom / pan frame for the Photo to CNC DXF previews (the plain preview image and the Pre-Flight material view):
// mouse wheel or the +/- buttons zoom (1x-8x), dragging pans, double-click or the reset button fits again.
// Pointer events, so touch drag works too. Purely visual: it never changes the geometry or the files.
// `overlay` floats over the top-left corner without zooming (the clean-up toolbar, ContourEditor.tsx); a child that
// stops pointerdown propagation (ContourEditLayer in Select mode) keeps its drag from panning.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'next-i18next';
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';

const MIN = 1;
const MAX = 8;
const clamp = (v: number) => Math.min(MAX, Math.max(MIN, v));

export default function ZoomPanViewport({ children, className = '', overlay }: { children: ReactNode; className?: string; overlay?: ReactNode }) {
  const { t } = useTranslation('cncDxf');
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  const zoom = useCallback((factor: number) => {
    setScale((s) => {
      const next = clamp(s * factor);
      if (next === 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  }, []);
  const reset = () => { setScale(1); setOffset({ x: 0, y: 0 }); };
  // React's onWheel is passive (preventDefault is ignored), so the wheel is bound natively: zooming must not scroll the page.
  const surface = useRef<HTMLDivElement>(null);
  const scaleRef = useRef(1);
  scaleRef.current = scale;
  useEffect(() => {
    const el = surface.current;
    if (!el) return undefined;
    // At 1x, scrolling down is left to the page, so the preview never traps the scroll.
    const onWheel = (e: WheelEvent) => { if (e.deltaY > 0 && scaleRef.current <= MIN) return; e.preventDefault(); zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2); };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoom]);

  const btn = 'inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/90 text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-white dark:bg-slate-900/90 dark:text-slate-200 dark:ring-slate-700';

  return (
    <div className={`relative overflow-hidden ${className}`} data-testid="cnc-zoom-viewport">
      <div
        ref={surface}
        className={`flex h-full w-full select-none items-center justify-center ${scale > 1 ? 'touch-none cursor-grab active:cursor-grabbing' : ''}`}
        onDoubleClick={reset}
        onPointerDown={(e) => {
          if (scale <= 1) return;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          setOffset({ x: drag.current.ox + (e.clientX - drag.current.x), y: drag.current.oy + (e.clientY - drag.current.y) });
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
      >
        <div style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`, transformOrigin: 'center center', transition: drag.current ? 'none' : 'transform 120ms ease-out' }} className="w-full">
          {children}
        </div>
      </div>
      {overlay && <div className="absolute left-3 top-3 z-10 max-w-[calc(100%-1.5rem)]">{overlay}</div>}
      <div className="absolute bottom-3 right-3 flex items-center gap-1.5">
        <span className="rounded-md bg-white/90 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900/90 dark:text-slate-300 dark:ring-slate-700">{Math.round(scale * 100)}%</span>
        <button type="button" className={btn} onClick={() => zoom(1 / 1.4)} aria-label={t('zoomOut')} disabled={scale <= MIN}><ZoomOut className="h-4 w-4" aria-hidden /></button>
        <button type="button" className={btn} onClick={() => zoom(1.4)} aria-label={t('zoomIn')} disabled={scale >= MAX}><ZoomIn className="h-4 w-4" aria-hidden /></button>
        <button type="button" className={btn} onClick={reset} aria-label={t('zoomReset')}><Maximize2 className="h-4 w-4" aria-hidden /></button>
      </div>
    </div>
  );
}
