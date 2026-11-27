// Shared frame of one block of the live course canvas (diagnostic, profile, modules, finale, previews):
// a hairline glass surface with a quiet heading, and either the filled content or a dashed skeleton
// that says what will appear there - so the right-hand screen looks designed from the first second
// and visibly "fills in" while Aia talks. `badge` marks the illustrative next-stage previews.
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
    <section data-testid={testId} data-filled={filled ? 'true' : 'false'} aria-label={title} className="rounded-3xl border border-white/[0.08] bg-white/[0.03] p-5 backdrop-blur-xl sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-[13px] font-semibold tracking-tight text-white">
          <Icon className="h-4 w-4 text-teal-400" aria-hidden="true" />
          {title}
        </h3>
        {badge && <span data-testid={`${testId}-badge`} className="rounded-full border border-indigo-400/30 bg-indigo-500/[0.12] px-2.5 py-0.5 text-[10px] font-semibold text-indigo-200">{badge}</span>}
      </div>
      {filled ? (
        // The extra wrapper is deliberate: the site-wide scroll-reveal (MotionLayer) hides every
        // `section > div > .grid > *` that starts below the fold; this canvas fills in live on a
        // stage screen and has its own entrance animation, so nothing in it may ever be hidden.
        <div className="mt-4">
          <div>{children}</div>
        </div>
      ) : (
        <div className="mt-4 rounded-2xl border border-dashed border-white/[0.12] px-4 py-5 text-[13px] leading-relaxed text-slate-500">{emptyText}</div>
      )}
    </section>
  );
}
