// CNC studio, drawing tab: the freehand board (mouse, touch and pen through Pointer Events). Strokes are kept in the
// board's own units (BOARD_W x BOARD_H, y down) and sent as they are; the server smooths them into curves and scales
// the drawing to the chosen width (Backend services/cncDxf/designs.ts vectorizeDrawing). The eraser is a stroke too,
// painted in board colour here and cut away on the server, so undo simply drops the last stroke.
import { useEffect, useRef } from 'react';
import type { CncStroke } from '../../../services/cncDesignService';

export const BOARD_W = 1000;
export const BOARD_H = 700;
/** Points closer than this (board units) to the last kept one are skipped: smaller requests, same line. */
const MIN_STEP = 2.5;

/** One stroke (also used by the portrait tab's stencil touch-up, StencilEditor.tsx, which paints pure black ink). */
export function drawStroke(ctx: CanvasRenderingContext2D, s: CncStroke, ink = '#0f172a') {
  const p = s.points;
  ctx.strokeStyle = s.erase ? '#ffffff' : ink;
  ctx.fillStyle = ctx.strokeStyle;
  ctx.lineWidth = s.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (p.length === 2) { ctx.beginPath(); ctx.arc(p[0], p[1], s.width / 2, 0, Math.PI * 2); ctx.fill(); return; }
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  // Through the midpoints with the points as control points: a smooth line like the server's, without the shake.
  for (let i = 2; i < p.length - 2; i += 2) ctx.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
  ctx.lineTo(p[p.length - 2], p[p.length - 1]);
  ctx.stroke();
}

interface Props {
  strokes: CncStroke[];
  onAdd: (stroke: CncStroke) => void;
  width: number;
  erase: boolean;
  label: string;
}

export default function DrawingBoard({ strokes, onAdd, width, erase, label }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const current = useRef<CncStroke | null>(null);

  const repaint = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.setTransform(canvas.width / BOARD_W, 0, 0, canvas.height / BOARD_H, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, BOARD_W, BOARD_H);
    for (const s of strokes) drawStroke(ctx, s);
    if (current.current) drawStroke(ctx, current.current);
  };

  // Sharp lines on high-DPI screens: the bitmap follows the element's size times the pixel ratio.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const fit = () => {
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(canvas.clientWidth * ratio);
      canvas.height = Math.round(canvas.clientHeight * ratio);
      repaint();
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);
    return () => observer.disconnect();
    // repaint reads the latest strokes through the effect below; the observer only needs setting up once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { repaint(); }, [strokes]);

  const toBoard = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * BOARD_W * 10) / 10, Math.round(((e.clientY - r.top) / r.height) * BOARD_H * 10) / 10];
  };

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = toBoard(e);
    current.current = { points: [x, y], width, erase };
    repaint();
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = current.current;
    if (!s) return;
    const [x, y] = toBoard(e);
    const n = s.points.length;
    if (Math.hypot(x - s.points[n - 2], y - s.points[n - 1]) < MIN_STEP) return;
    if (n >= 3998) return; // the server's per-stroke limit
    s.points.push(x, y);
    repaint();
  };
  const up = () => {
    const s = current.current;
    current.current = null;
    if (s) onAdd(s);
  };

  return (
    <canvas ref={canvasRef} aria-label={label} role="img" data-testid="cnc-draw-board"
      className="block aspect-[10/7] w-full touch-none cursor-crosshair rounded-2xl border border-slate-300 dark:border-slate-700 bg-white"
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={(e) => { if (e.buttons === 0) up(); }} />
  );
}
