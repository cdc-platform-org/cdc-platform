/**
 * Coachmark: the visual part of Aia's guided tours, shared by the Design Studio tour
 * (studio/DesignStudio/tour/GuidedTour.tsx) and the lesson tour (personalCourses/LessonTour.tsx).
 * Draws, in viewport coordinates (position: fixed), a pulsing ring around the target, an animated hand
 * pointing at it and a small card beside it. It knows nothing about steps: the caller measures the target
 * and passes the texts and buttons. Only the card takes pointer events, so the page stays clickable.
 */
import React, { ReactNode, useMemo } from 'react';
import { Compass, Pointer, X } from 'lucide-react';

export interface Box { left: number; top: number; width: number; height: number }

interface CoachmarkProps {
  /** The highlighted element, or null (then the card is centred over `area` or the window). */
  box: Box | null;
  area?: Box | null;
  label: string;
  stepLabel?: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}

export const CARD_W = 300;
const GAP = 14;

export const boxOf = (r: DOMRect): Box => ({ left: r.left, top: r.top, width: r.width, height: r.height });

export const sameBox = (a: Box | null, b: Box | null) =>
  a === b || (!!a && !!b && Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1);

export default function Coachmark({ box, area, label, stepLabel, closeLabel, onClose, children }: CoachmarkProps) {
  // Card next to the target: right, else left, else below; centred over the area when there is no target.
  const card = useMemo(() => {
    const vw = typeof window === 'undefined' ? 1280 : window.innerWidth;
    const vh = typeof window === 'undefined' ? 800 : window.innerHeight;
    const clampX = (x: number) => Math.max(8, Math.min(x, vw - CARD_W - 8));
    const clampY = (y: number) => Math.max(8, Math.min(y, vh - 260));
    if (box && box.width < vw * 0.6) {
      const y = clampY(box.top + box.height / 2 - 60);
      if (box.left + box.width + GAP + CARD_W + 28 < vw) return { left: box.left + box.width + GAP + 28, top: y };
      if (box.left - GAP - CARD_W - 28 > 0) return { left: box.left - GAP - CARD_W - 28, top: y };
      return { left: clampX(box.left), top: clampY(box.top + box.height + GAP + 28) };
    }
    if (box) {
      // A wide target (a text block, the canvas): the card goes below it if there is room, else above, else over it.
      if (box.top + box.height + GAP + 220 < vh) return { left: clampX(box.left + box.width / 2 - CARD_W / 2), top: box.top + box.height + GAP };
      if (box.top - GAP - 220 > 0) return { left: clampX(box.left + box.width / 2 - CARD_W / 2), top: box.top - GAP - 220 };
    }
    const at = box ?? area;
    if (at) return { left: clampX(at.left + at.width / 2 - CARD_W / 2), top: clampY(at.top + Math.min(at.height / 3, 160)) };
    return { left: clampX(vw / 2 - CARD_W / 2), top: 120 };
  }, [box, area]);

  // Big targets get the hand in their middle; small ones (a tool, a button) at their lower right.
  const hand = box
    ? box.width > 160 && box.height > 160
      ? { left: box.left + box.width / 2, top: box.top + box.height / 2 }
      : { left: box.left + Math.min(box.width * 0.6, box.width - 12), top: box.top + box.height * 0.6 }
    : null;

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
        aria-label={label}
        className="pointer-events-auto absolute rounded-xl border border-cyan-400/40 bg-[#17171a] p-4 text-[#e8e8ec] shadow-2xl"
        style={{ left: card.left, top: card.top, width: CARD_W }}
      >
        <div className="mb-2 flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-cyan-500/20 text-cyan-300">
            <Compass className="h-3.5 w-3.5" aria-hidden />
          </span>
          <span className="text-xs font-semibold text-cyan-300">{label}</span>
          {stepLabel && <span className="ml-auto text-[11px] text-zinc-400">{stepLabel}</span>}
          <button type="button" onClick={onClose} aria-label={closeLabel} title={closeLabel}
            className={`${stepLabel ? '' : 'ml-auto'} rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white`}>
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** The two buttons every tour card ends with. */
export function CoachmarkNav({ backLabel, nextLabel, onBack, onNext }: { backLabel: string; nextLabel: string; onBack?: () => void; onNext: () => void }) {
  return (
    <div className="mt-3 flex items-center gap-2">
      {onBack && (
        <button type="button" onClick={onBack} className="rounded-md px-3 py-1.5 text-[13px] text-zinc-300 hover:bg-white/10">
          {backLabel}
        </button>
      )}
      <button type="button" onClick={onNext} className="ml-auto rounded-md bg-cyan-500 px-3 py-1.5 text-[13px] font-semibold text-[#0b2530] hover:bg-cyan-400">
        {nextLabel}
      </button>
    </div>
  );
}
