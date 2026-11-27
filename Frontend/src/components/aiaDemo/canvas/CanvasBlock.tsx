// Shared frame of one block of the live course canvas (diagnostic, profile, modules, finale):
// a heading with an icon, and either the filled content or a quiet dashed skeleton
// that says what will appear there - so the right-hand screen looks designed from
// the first second and visibly "fills in" while Aia talks.
import { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

interface Props {
  testId: string;
  icon: LucideIcon;
  title: string;
  /** Shown instead of the content while there is nothing to show yet. */
  emptyText: string;
  filled: boolean;
  children: ReactNode;
}

export default function CanvasBlock({ testId, icon: Icon, title, emptyText, filled, children }: Props) {
  return (
    <section data-testid={testId} data-filled={filled ? 'true' : 'false'} aria-label={title} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 sm:p-5">
      <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-cyan-300">
        <Icon className="h-4 w-4" aria-hidden="true" />
        {title}
      </h3>
      {filled ? (
        // The extra wrapper is deliberate: the site-wide scroll-reveal (MotionLayer) hides every
        // `section > div > .grid > *` that starts below the fold; this canvas fills in live on a
        // stage screen and has its own entrance animation, so nothing in it may ever be hidden.
        <div className="mt-3">
          <div>{children}</div>
        </div>
      ) : (
        <div className="mt-3 rounded-xl border border-dashed border-white/15 px-4 py-5 text-sm leading-relaxed text-slate-400">{emptyText}</div>
      )}
    </section>
  );
}
