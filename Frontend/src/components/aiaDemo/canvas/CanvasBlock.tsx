// Shared frame of one block of the live course canvas (diagnostic, profile, modules, finale, previews):
// a quiet glass card with a small gradient icon tile and a heading, and either the filled content or a
// dashed skeleton that says what will appear there - so the right-hand screen looks designed from the
// first second and visibly "fills in" while Aia talks. `badge` marks the illustrative next-stage previews.
import { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

interface Props {
  testId: string;
  icon: LucideIcon;
  title: string;
  /** Shown instead of the content while there is nothing to show yet. */
  emptyText: string;
  filled: boolean;
  /** A small pill next to the heading (e.g. "Next stage · preview"). */
  badge?: string;
  children: ReactNode;
}

export default function CanvasBlock({ testId, icon: Icon, title, emptyText, filled, badge, children }: Props) {
  return (
    <section data-testid={testId} data-filled={filled ? 'true' : 'false'} aria-label={title} className="rounded-[24px] border border-white/[0.08] bg-aia-panel/75 p-5 shadow-[0_20px_50px_-30px_rgba(0,0,0,0.8)] backdrop-blur-xl sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2.5 text-[13px] font-semibold tracking-wide text-aia-ink">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-aia-cyan/25 to-aia-violet/25 text-aia-cyan-soft ring-1 ring-white/10">
            <Icon className="h-4 w-4" aria-hidden="true" />
          </span>
          {title}
        </h3>
        {badge && <span data-testid={`${testId}-badge`} className="rounded-full border border-aia-violet/35 bg-aia-violet/[0.14] px-2.5 py-0.5 text-[10px] font-semibold text-aia-violet-soft">{badge}</span>}
      </div>
      {filled ? (
        // The extra wrapper is deliberate: the site-wide scroll-reveal (MotionLayer) hides every
        // `section > div > .grid > *` that starts below the fold; this canvas fills in live on a
        // stage screen and has its own entrance animation, so nothing in it may ever be hidden.
        <div className="mt-4">
          <div>{children}</div>
        </div>
      ) : (
        <div className="mt-4 rounded-2xl border border-dashed border-white/[0.14] bg-white/[0.015] px-4 py-5 text-[13px] leading-relaxed text-aia-faint">{emptyText}</div>
      )}
    </section>
  );
}
