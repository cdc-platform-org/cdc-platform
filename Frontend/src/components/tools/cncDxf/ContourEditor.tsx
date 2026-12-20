// Pre-Flight clean-up editor (PreFlightPanel.tsx) of a generated file set: select stray contours right on the CAM /
// mockup preview and delete them, free of charge.
//  ContourToolbar    floating toolbar: Select / Pan, Delete, Undo, Redo, Reset, the outer-cut lock;
//  ContourEditLayer  wraps the preview SVG: click, Shift/Ctrl+click (add / remove), drag a box (window selection),
//                    and draws the selection; in Pan mode, with Space held or the middle button the drag pans instead;
//  ContourEditStatus the line under the preview (counts, how-to, the locked-outer-cut note).
// State and keyboard: useContourEditor.ts; geometry rules: utils/cncContours.ts. Copy: public/locales/<lang>/cncDxf.json (edit*).
import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useTranslation } from 'next-i18next';
import { Hand, Lock, LockOpen, MousePointer2, Redo2, RotateCcw, Trash2, Undo2 } from 'lucide-react';
import type { Box } from '../../../utils/cncContours';
import type { ContourEditorState } from './useContourEditor';

const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

export function ContourToolbar({ editor }: { editor: ContourEditorState }) {
  const { t } = useTranslation('cncDxf');
  const btn = (on = false) => `inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-lg px-1.5 text-xs font-bold transition disabled:opacity-35 ${on ? 'bg-cyan-600 text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'}`;
  const divider = <span className="mx-0.5 h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden />;
  const select = editor.mode === 'select';
  return (
    <div role="toolbar" aria-label={t('editToolbar')} className="flex flex-wrap items-center gap-0.5 rounded-xl bg-white/95 p-1 shadow-md ring-1 ring-slate-200 dark:bg-slate-900/95 dark:ring-slate-700" data-testid="cnc-edit-toolbar">
      {/* In Pan mode the Select button shows its name: the way back to cleaning up must be easy to find. */}
      <button type="button" className={btn(select)} aria-pressed={select} onClick={() => editor.setMode('select')} title={t('editSelect')} aria-label={t('editSelect')} data-testid="cnc-edit-select">
        <MousePointer2 className="h-4 w-4" aria-hidden />{!select && <span aria-hidden>{t('editSelect')}</span>}
      </button>
      <button type="button" className={btn(!select)} aria-pressed={!select} onClick={() => editor.setMode('pan')} title={t('editPan')} aria-label={t('editPan')} data-testid="cnc-edit-pan">
        <Hand className="h-4 w-4" aria-hidden />
      </button>
      {divider}
      <button type="button" className={btn()} disabled={editor.selected.size === 0} onClick={editor.deleteSelected} title={`${t('editDelete')} (Delete)`} aria-label={t('editDelete')} data-testid="cnc-edit-delete">
        <Trash2 className="h-4 w-4" aria-hidden />
      </button>
      <button type="button" className={btn()} disabled={!editor.canUndo} onClick={editor.undo} title={`${t('editUndo')} (${MOD}+Z)`} aria-label={t('editUndo')} data-testid="cnc-edit-undo">
        <Undo2 className="h-4 w-4" aria-hidden />
      </button>
      <button type="button" className={btn()} disabled={!editor.canRedo} onClick={editor.redo} title={`${t('editRedo')} (${MOD}+Shift+Z)`} aria-label={t('editRedo')} data-testid="cnc-edit-redo">
        <Redo2 className="h-4 w-4" aria-hidden />
      </button>
      <button type="button" className={btn()} disabled={editor.removedCount === 0} onClick={editor.reset} title={t('editReset')} aria-label={t('editReset')} data-testid="cnc-edit-reset">
        <RotateCcw className="h-4 w-4" aria-hidden />
      </button>
      {divider}
      <button type="button" className={btn(!editor.lockBorder)} aria-pressed={!editor.lockBorder} onClick={() => editor.setLockBorder(!editor.lockBorder)}
        title={editor.lockBorder ? t('editLockCut') : t('editUnlockCut')} aria-label={editor.lockBorder ? t('editLockCut') : t('editUnlockCut')} data-testid="cnc-edit-lock">
        {editor.lockBorder ? <Lock className="h-4 w-4" aria-hidden /> : <LockOpen className="h-4 w-4" aria-hidden />}
      </button>
    </div>
  );
}

/** A drag shorter than this (screen px) is a click. */
const DRAG_PX = 4;
/** How close (screen px) to a line a click still hits it. */
const HIT_PX = 6;

interface Drag { x: number; y: number; start: { x: number; y: number }; additive: boolean; moved: boolean }

/**
 * `render(overlay)` draws the preview SVG with `overlay` inside its y-up millimetre group (CamLines / MaterialMockup
 * children). Screen points are mapped through the SVG's own viewBox and box on screen, so zoom and pan need no extra maths.
 */
export function ContourEditLayer({ editor, heightMm, render }: { editor: ContourEditorState; heightMm: number; render: (overlay: ReactNode) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const select = editor.mode === 'select';

  const toMm = (clientX: number, clientY: number) => {
    const svg = ref.current?.querySelector('svg');
    const vb = svg?.viewBox.baseVal;
    if (!svg || !vb || !vb.width || !vb.height) return null;
    const r = svg.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    // preserveAspectRatio xMidYMid meet: one scale, the picture centred in the element.
    const s = Math.min(r.width / vb.width, r.height / vb.height);
    const vx = vb.x + (clientX - (r.left + (r.width - vb.width * s) / 2)) / s;
    const vy = vb.y + (clientY - (r.top + (r.height - vb.height * s) / 2)) / s;
    return { x: vx, y: heightMm - vy, pxPerMm: s };
  };
  const boxOf = (a: { x: number; y: number }, b: { x: number; y: number }): Box => ({ minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y) });

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    // Pan mode, Space held or the middle button: leave the event to ZoomPanViewport, which pans.
    if (!select || editor.panKey.current || e.button === 1) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    ref.current?.focus({ preventScroll: true });
    const p = toMm(e.clientX, e.clientY);
    if (!p) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, start: p, additive: e.shiftKey || e.ctrlKey || e.metaKey, moved: false };
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_PX) return;
    d.moved = true;
    const p = toMm(e.clientX, e.clientY);
    if (p) setMarquee(boxOf(d.start, p));
  };
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const p = toMm(e.clientX, e.clientY);
    setMarquee(null);
    if (!p) return;
    if (d.moved) editor.boxSelect(boxOf(d.start, p), d.additive);
    else editor.click(p.x, p.y, HIT_PX / p.pxPerMm, d.additive);
  };
  const cancel = () => { drag.current = null; setMarquee(null); };

  const overlay = (
    <g pointerEvents="none" data-testid="cnc-edit-overlay">
      {editor.pendingPath && <path d={editor.pendingPath} fill="#f97316" fillOpacity={0.22} fillRule="evenodd" stroke="#f97316" strokeWidth={2.5} vectorEffect="non-scaling-stroke" data-testid="cnc-edit-selection" />}
      {marquee && <rect x={marquee.minX} y={marquee.minY} width={marquee.maxX - marquee.minX} height={marquee.maxY - marquee.minY} fill="#06b6d4" fillOpacity={0.1} stroke="#0891b2" strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
    </g>
  );

  return (
    <div ref={ref} tabIndex={0} data-testid="cnc-edit-layer"
      className={`rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${select ? 'cursor-crosshair touch-none' : ''}`}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
      // A double-click in Select mode is two clicks, not "fit to view".
      onDoubleClick={(e) => { if (select) e.stopPropagation(); }}>
      {render(overlay)}
    </div>
  );
}

export function ContourEditStatus({ editor }: { editor: ContourEditorState }) {
  const { t } = useTranslation('cncDxf');
  return (
    <div className="mt-2 space-y-1 text-xs" data-testid="cnc-edit-status">
      <p className="font-semibold text-slate-700 dark:text-slate-200">{t('editStatus', { selected: editor.selected.size, removed: editor.removedCount })}</p>
      {editor.lockedNote && <p className="text-amber-700 dark:text-amber-400" role="status">{t('editLockedNote')}</p>}
      {editor.empty && <p className="font-semibold text-red-700 dark:text-red-400" role="status">{t('editEmpty')}</p>}
      <p className="text-slate-500">{t('editHint')}</p>
    </div>
  );
}
