/**
 * Aia guided tour: coachmarks over the Design Studio. An animated hand points
 * at the tool or canvas to use now, a ring highlights it, and a small card
 * beside it says what to do, with "Next step" / "Back". Click-type steps also
 * advance by themselves when the learner clicks the highlighted element inside
 * the editor iframe (same origin, a capture listener on its document).
 * Scenarios are local data (scenarios.ts, tourStrings.ts): no AI call per step.
 * Positions are read every 250 ms because the editors lay out on their own
 * (panels open, window resizes); the overlay never blocks clicks, only the
 * card itself takes pointer events.
 */
import React, { RefObject, useEffect, useMemo, useState } from 'react';
import { Compass, Pointer, RotateCcw, X } from 'lucide-react';
import type { StudioMode } from '../editorBridge';
import { TOUR_SCENARIOS, TourStep } from './scenarios';
import { tourStrings } from './tourStrings';

interface Box { left: number; top: number; width: number; height: number }

interface GuidedTourProps {
  lang: string;
  mode: StudioMode;
  ready: boolean;
  frame: RefObject<HTMLIFrameElement | null>;
  /** The studio root, to find `data-tour` targets on the top bar. */
  root: RefObject<HTMLDivElement | null>;
  /** The lesson's practice task, shown on the first card. */
  taskText?: string | null;
  onClose: () => void;
}

const CARD_W = 300;
const GAP = 14;

function frameDoc(frame: HTMLIFrameElement | null): Document | null {
  try {
    return frame?.contentDocument ?? null;
  } catch {
    return null;
  }
}

function isShown(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 2 && r.height > 2;
}

/** The element a step points at, or null when it is not on screen. */
function resolveTarget(step: TourStep, frame: HTMLIFrameElement | null, root: HTMLElement | null): Element | null {
  const t = step.target;
  if (t.kind === 'shell') return root?.querySelector(`[data-tour="${t.id}"]`) ?? null;
  if (t.kind !== 'editor') return null;
  const doc = frameDoc(frame);
  if (!doc) return null;
  for (const sel of t.selectors) {
    const el = doc.querySelector(sel);
    if (el && isShown(el)) return el;
  }
  return null;
}

/** Viewport box of the target (editor boxes are shifted by the iframe's own position). */
function targetBox(step: TourStep, el: Element, frame: HTMLIFrameElement | null): Box | null {
  const r = el.getBoundingClientRect();
  if (step.target.kind === 'shell') return { left: r.left, top: r.top, width: r.width, height: r.height };
  const f = frame?.getBoundingClientRect();
  if (!f) return null;
  // Clip to the iframe so a huge canvas does not draw a ring outside the editor.
  const left = Math.max(f.left, f.left + r.left);
  const top = Math.max(f.top, f.top + r.top);
  const right = Math.min(f.right, f.left + r.right);
  const bottom = Math.min(f.bottom, f.top + r.bottom);
  if (right - left < 2 || bottom - top < 2) return null;
  return { left, top, width: right - left, height: bottom - top };
}

const sameBox = (a: Box | null, b: Box | null) =>
  a === b || (!!a && !!b && Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1);

export default function GuidedTour({ lang, mode, ready, frame, root, taskText, onClose }: GuidedTourProps) {
  const t = tourStrings(lang);
  const steps = TOUR_SCENARIOS[mode];
  // Each mode keeps its own place, so switching Photo <-> Vector does not lose progress.
  const [stepByMode, setStepByMode] = useState<Record<StudioMode, number>>({ photo: 0, vector: 0 });
  const index = stepByMode[mode];
  const done = index >= steps.length;
  const step = done ? null : steps[index];
  const [box, setBox] = useState<Box | null>(null);
  const [frameBox, setFrameBox] = useState<Box | null>(null);

  const go = (next: number) => setStepByMode((s) => ({ ...s, [mode]: Math.max(0, Math.min(next, steps.length)) }));

  // Track where the target (and the editor area) are on screen.
  useEffect(() => {
    if (!step) {
      setBox(null);
      return undefined;
    }
    const measure = () => {
      const f = frame.current?.getBoundingClientRect();
      const fb = f ? { left: f.left, top: f.top, width: f.width, height: f.height } : null;
      setFrameBox((old) => (sameBox(old, fb) ? old : fb));
      const el = ready ? resolveTarget(step, frame.current, root.current) : null;
      const b = el ? targetBox(step, el, frame.current) : null;
      setBox((old) => (sameBox(old, b) ? old : b));
    };
    measure();
    const timer = window.setInterval(measure, 250);
    window.addEventListener('resize', measure);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', measure);
    };
  }, [step, ready, frame, root]);

  // Auto-advance: a press on the highlighted tool / canvas inside the editor.
  useEffect(() => {
    if (!step || step.advance === 'next' || step.target.kind !== 'editor' || !ready) return undefined;
    const doc = frameDoc(frame.current);
    if (!doc) return undefined;
    let timer = 0;
    const onPress = (e: Event) => {
      const el = resolveTarget(step, frame.current, root.current);
      if (!el || !(e.target instanceof Node) || !el.contains(e.target)) return;
      // Let the editor handle the click first (tool switch, first point), then move on.
      timer = window.setTimeout(() => setStepByMode((s) => (s[mode] === index ? { ...s, [mode]: index + 1 } : s)), 350);
    };
    doc.addEventListener('pointerdown', onPress, true);
    return () => {
      doc.removeEventListener('pointerdown', onPress, true);
      window.clearTimeout(timer);
    };
  }, [step, ready, frame, root, mode, index]);

  // Card next to the target: right, else left, else below; centred over the editor when there is no target.
  const card = useMemo(() => {
    const vw = typeof window === 'undefined' ? 1280 : window.innerWidth;
    const vh = typeof window === 'undefined' ? 800 : window.innerHeight;
    const clampX = (x: number) => Math.max(8, Math.min(x, vw - CARD_W - 8));
    const clampY = (y: number) => Math.max(8, Math.min(y, vh - 240));
    if (box && box.width < vw * 0.6) {
      const y = clampY(box.top + box.height / 2 - 60);
      if (box.left + box.width + GAP + CARD_W < vw) return { left: box.left + box.width + GAP + 28, top: y };
      if (box.left - GAP - CARD_W > 0) return { left: box.left - GAP - CARD_W - 28, top: y };
      return { left: clampX(box.left), top: clampY(box.top + box.height + GAP + 28) };
    }
    const area = box ?? frameBox;
    if (area) return { left: clampX(area.left + area.width / 2 - CARD_W / 2), top: clampY(area.top + Math.min(area.height / 3, 160)) };
    return { left: clampX(vw / 2 - CARD_W / 2), top: 120 };
  }, [box, frameBox]);

  // Big targets (the canvas) get the hand in their middle; tools get it at their lower right.
  const hand = box
    ? box.width > 160 && box.height > 160
      ? { left: box.left + box.width / 2, top: box.top + box.height / 2 }
      : { left: box.left + box.width * 0.6, top: box.top + box.height * 0.6 }
    : null;

  const text = step ? t.steps[mode][step.id] : null;
  const missingTarget = !!step && step.target.kind !== 'none' && ready && !box;

  return (
    <div className="pointer-events-none fixed inset-0 z-[60]" aria-live="polite">
      <style>{`
        @keyframes aia-tap { 0%,100% { transform: translate(0,0) scale(1); } 45% { transform: translate(-6px,-8px) scale(1); } 60% { transform: translate(0,0) scale(.88); } }
        @keyframes aia-ring { 0% { opacity: .9; } 100% { opacity: .35; } }
        @media (prefers-reduced-motion: reduce) { .aia-tap, .aia-ring { animation: none !important; } }
      `}</style>

      {box && (
        <div
          className="aia-ring absolute rounded-md border-2 border-cyan-400 shadow-[0_0_0_4px_rgba(34,211,238,0.25)]"
          style={{ left: box.left - 4, top: box.top - 4, width: box.width + 8, height: box.height + 8, animation: 'aia-ring 1.1s ease-in-out infinite alternate' }}
          aria-hidden
        />
      )}
      {hand && (
        <div className="absolute" style={{ left: hand.left, top: hand.top }} aria-hidden>
          <div className="aia-tap" style={{ animation: 'aia-tap 1.2s ease-in-out infinite' }}>
            <Pointer className="h-9 w-9 fill-white text-violet-700 drop-shadow-[0_2px_6px_rgba(0,0,0,0.55)]" strokeWidth={1.6} />
          </div>
        </div>
      )}

      <div
        role="dialog"
        aria-label={t.guide}
        className="pointer-events-auto absolute rounded-xl border border-cyan-400/40 bg-[#17171a] p-4 text-[#e8e8ec] shadow-2xl"
        style={{ left: card.left, top: card.top, width: CARD_W }}
      >
        <div className="mb-2 flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-cyan-500/20 text-cyan-300">
            <Compass className="h-3.5 w-3.5" aria-hidden />
          </span>
          <span className="text-xs font-semibold text-cyan-300">{t.guide}</span>
          {step && <span className="ml-auto text-[11px] text-zinc-400">{t.stepOf(index + 1, steps.length)}</span>}
          <button type="button" onClick={onClose} aria-label={t.close} title={t.close}
            className={`${step ? '' : 'ml-auto'} rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white`}>
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        {step && text ? (
          <>
            <p className="text-sm font-semibold">{text.title}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-zinc-300">{text.body}</p>
            {step.id === 'intro' && taskText && (
              <div className="mt-3 rounded-lg bg-white/5 p-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-violet-300">{t.task}</p>
                <p className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-[12px] text-zinc-200">{taskText}</p>
              </div>
            )}
            {step.advance !== 'next' && <p className="mt-2 text-[11px] text-zinc-500">{t.orClick}</p>}
            {missingTarget && <p className="mt-2 text-[11px] text-amber-300">{t.notVisible}</p>}
            <div className="mt-3 flex items-center gap-2">
              {index > 0 && (
                <button type="button" onClick={() => go(index - 1)} className="rounded-md px-3 py-1.5 text-[13px] text-zinc-300 hover:bg-white/10">
                  {t.back}
                </button>
              )}
              <button type="button" onClick={() => go(index + 1)}
                className="ml-auto rounded-md bg-cyan-500 px-3 py-1.5 text-[13px] font-semibold text-[#0b2530] hover:bg-cyan-400">
                {index === steps.length - 1 ? t.finish : t.next}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm font-semibold">{t.doneTitle}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-zinc-300">{t.doneBody}</p>
            <div className="mt-3 flex items-center gap-2">
              <button type="button" onClick={() => go(0)} className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] text-zinc-300 hover:bg-white/10">
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                {t.restart}
              </button>
              <button type="button" onClick={onClose} className="ml-auto rounded-md bg-cyan-500 px-3 py-1.5 text-[13px] font-semibold text-[#0b2530] hover:bg-cyan-400">
                {t.close}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
