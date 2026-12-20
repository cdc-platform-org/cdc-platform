// Stencil touch-up dialog of the portrait tab (CncPortraitStudio.tsx): before tracing, the user paints on the AI-drawn
// black-and-white stencil. The brush fills gaps black (under the neck or the collar, a broken line), the eraser paints
// white over specks. Strokes are kept in the picture's own pixels and always replayed over the untouched AI stencil, so
// undo / redo / "back to the AI stencil" never lose quality. Runs in the browser only: no AI, no upload, no credits;
// the edited PNG then goes through the normal live preview. History: utils/strokeHistory.ts. Copy: cncDxf.json (stencil*).
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'next-i18next';
import { Check, Eraser, Paintbrush, Redo2, RotateCcw, Undo2, X } from 'lucide-react';
import { drawStroke } from './DrawingBoard';
import { loadImage } from './PhotoCropper';
import { addStroke, clearStrokes, redoStroke, sameStrokes, strokeHistory, undoStroke, type Stroke } from '../../../utils/strokeHistory';

/** Pure black: the tracer's threshold reads it as ink at any setting. */
const INK = '#000000';
/** Points closer than this (picture px) to the last kept one are skipped. */
const MIN_STEP = 1.5;

interface Props {
  /** The stencil exactly as the AI drew it. */
  base: File;
  /** Strokes of an earlier touch-up, replayed over `base`. */
  strokes: readonly Stroke[];
  onCancel: () => void;
  /** The edited picture (or `base` itself when every stroke was taken back) and the strokes that made it. */
  onApply: (file: File, strokes: readonly Stroke[]) => void;
}

export default function StencilEditor({ base, strokes, onCancel, onApply }: Props) {
  const { t } = useTranslation('cncDxf');
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [history, setHistory] = useState(() => strokeHistory(strokes));
  const [erase, setErase] = useState(false);
  const [size, setSize] = useState(18);
  const [saving, setSaving] = useState(false);
  const [cursor, setCursor] = useState<{ x: number; y: number; d: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** The AI stencil with every finished stroke: a drag only adds its own stroke on top of it. */
  const committed = useRef<HTMLCanvasElement | null>(null);
  const current = useRef<Stroke | null>(null);

  useEffect(() => { let on = true; void loadImage(base).then((i) => { if (on) setImg(i); }).catch(() => { if (on) onCancel(); }); return () => { on = false; }; }, [base, onCancel]);

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !committed.current) return;
    ctx.drawImage(committed.current, 0, 0);
    if (current.current) drawStroke(ctx, current.current, INK);
  }, []);

  useEffect(() => {
    if (!img) return;
    // A fresh layer per change (cheap next to the redraw): the stencil plus every stroke still in the history.
    const layer = document.createElement('canvas');
    layer.width = img.naturalWidth;
    layer.height = img.naturalHeight;
    const ctx = layer.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, layer.width, layer.height);
    ctx.drawImage(img, 0, 0);
    for (const s of history.strokes) drawStroke(ctx, s, INK);
    committed.current = layer;
    paint();
  }, [img, history.strokes, paint]);

  const undo = useCallback(() => setHistory(undoStroke), []);
  const redo = useCallback(() => setHistory(redoStroke), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onCancel(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel, undo, redo]);

  const toPicture = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const W = e.currentTarget.width;
    const H = e.currentTarget.height;
    return { x: Math.round(((e.clientX - r.left) / r.width) * W * 10) / 10, y: Math.round(((e.clientY - r.top) / r.height) * H * 10) / 10, scale: r.width / W, left: e.clientX - r.left, top: e.clientY - r.top };
  };

  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toPicture(e);
    current.current = { points: [p.x, p.y], width: size, erase };
    paint();
  };
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const p = toPicture(e);
    setCursor({ x: p.left, y: p.top, d: size * p.scale });
    const s = current.current;
    if (!s) return;
    const n = s.points.length;
    if (Math.hypot(p.x - s.points[n - 2], p.y - s.points[n - 1]) < MIN_STEP) return;
    s.points.push(p.x, p.y);
    paint();
  };
  const up = () => {
    const s = current.current;
    current.current = null;
    if (s) setHistory((h) => addStroke(h, s));
  };

  const apply = async () => {
    // Every stroke taken back: the AI stencil itself, not a re-encoded copy.
    if (history.strokes.length === 0 || !committed.current) { onApply(base, history.strokes); return; }
    if (sameStrokes(history.strokes, strokes)) { onApply(base, strokes); return; }
    setSaving(true);
    const blob = await new Promise<Blob | null>((resolve) => committed.current!.toBlob(resolve, 'image/png'));
    setSaving(false);
    if (!blob) return;
    onApply(new File([blob], 'ai-stencil-edited.png', { type: 'image/png', lastModified: Date.now() }), history.strokes);
  };

  const tool = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold ${on ? 'border-cyan-500 bg-cyan-50 text-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-200' : 'border-slate-300 text-slate-700 hover:border-cyan-400 dark:border-slate-700 dark:text-slate-200'}`;
  const plain = 'inline-flex items-center gap-1.5 rounded-full border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-cyan-400 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 p-3" role="dialog" aria-modal="true" aria-labelledby="cnc-stencil-title" data-testid="cnc-stencil-editor">
      <div className="flex max-h-full w-full max-w-3xl flex-col gap-4 overflow-auto rounded-3xl bg-white p-4 shadow-2xl dark:bg-slate-900 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 id="cnc-stencil-title" className="flex items-center gap-2 text-base font-black text-slate-900 dark:text-white"><Paintbrush className="h-5 w-5 text-cyan-600" aria-hidden />{t('stencilEditTitle')}</h2>
          <button type="button" onClick={onCancel} className="rounded-full p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={t('stencilCancel')}><X className="h-5 w-5" aria-hidden /></button>
        </div>
        <p className="text-xs text-slate-500">{t('stencilEditHint')}</p>

        <div className="flex justify-center rounded-2xl bg-slate-100 p-2 dark:bg-slate-950">
          {img ? (
            <div className="relative inline-block" onPointerLeave={() => setCursor(null)}>
              <canvas ref={canvasRef} width={img.naturalWidth} height={img.naturalHeight} aria-label={t('stencilEditTitle')} role="img" data-testid="cnc-stencil-canvas"
                className="block max-h-[58vh] w-auto max-w-full touch-none cursor-none rounded-lg bg-white"
                onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
              {cursor && <span className={`pointer-events-none absolute rounded-full border-2 ${erase ? 'border-rose-500' : 'border-cyan-500'}`} style={{ left: cursor.x - cursor.d / 2, top: cursor.y - cursor.d / 2, width: cursor.d, height: cursor.d }} aria-hidden />}
            </div>
          ) : <p className="py-16 text-sm text-slate-500">{t('preparingPhoto')}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={tool(!erase)} aria-pressed={!erase} onClick={() => setErase(false)} data-testid="cnc-stencil-brush"><Paintbrush className="h-3.5 w-3.5" aria-hidden />{t('stencilBrush')}</button>
          <button type="button" className={tool(erase)} aria-pressed={erase} onClick={() => setErase(true)} data-testid="cnc-stencil-eraser"><Eraser className="h-3.5 w-3.5" aria-hidden />{t('stencilEraser')}</button>
          <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
            {t('stencilSize')}
            <input type="range" min={4} max={80} value={size} onChange={(e) => setSize(Number(e.target.value))} className="w-28 accent-cyan-600" />
          </label>
          <button type="button" className={plain} onClick={undo} disabled={!history.past.length} data-testid="cnc-stencil-undo"><Undo2 className="h-3.5 w-3.5" aria-hidden />{t('stencilUndo')}</button>
          <button type="button" className={plain} onClick={redo} disabled={!history.future.length}><Redo2 className="h-3.5 w-3.5" aria-hidden />{t('stencilRedo')}</button>
          <button type="button" className={plain} onClick={() => setHistory(clearStrokes)} disabled={!history.strokes.length} data-testid="cnc-stencil-reset"><RotateCcw className="h-3.5 w-3.5" aria-hidden />{t('stencilReset')}</button>
        </div>

        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={onCancel} className="rounded-2xl border border-slate-300 px-5 py-2.5 text-sm font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200">{t('stencilCancel')}</button>
          <button type="button" onClick={() => void apply()} disabled={!img || saving} className="inline-flex items-center gap-2 rounded-2xl bg-cyan-600 px-5 py-2.5 text-sm font-black text-white shadow-lg shadow-cyan-600/25 hover:bg-cyan-500 disabled:opacity-50" data-testid="cnc-stencil-apply">
            <Check className="h-4 w-4" aria-hidden />{t('stencilApply')}
          </button>
        </div>
      </div>
    </div>
  );
}
