// Compact sticky "Buy" strip for the product page on phones (< md). It only
// appears while the page's own price + Buy block is out of view, so the
// two never show at once, and it sits just above the MobileTabBar (which
// publishes its height as --tabbar-h). The page decides who sees it: it is
// not rendered for admins (AdminModeBar owns the bottom edge for them) or
// once the product is purchased.
import { useEffect, useState, type RefObject } from 'react';
import { Sparkles } from 'lucide-react';

interface MobileBuyBarProps {
  // The in-page purchase block; the bar hides while any of it is on screen.
  targetRef: RefObject<HTMLElement>;
  priceLabel: string;
  oldPriceLabel?: string;
  buttonLabel: string;
  onClick: () => void;
  disabled?: boolean;
}

export default function MobileBuyBar({ targetRef, priceLabel, oldPriceLabel, buttonLabel, onClick, disabled }: MobileBuyBarProps) {
  const [targetVisible, setTargetVisible] = useState(true);

  useEffect(() => {
    const el = targetRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setTargetVisible(entry.isIntersecting), { threshold: 0 });
    observer.observe(el);
    return () => observer.disconnect();
  }, [targetRef]);

  // Publish the bar's height while it shows so the ScrollToTop button
  // (_app.tsx) moves up instead of covering the Buy button.
  useEffect(() => {
    if (targetVisible) return;
    const root = document.documentElement;
    root.style.setProperty('--buybar-h', '4rem');
    return () => {
      root.style.removeProperty('--buybar-h');
    };
  }, [targetVisible]);

  if (targetVisible) return null;

  return (
    <div className="md:hidden fixed inset-x-0 z-50 bottom-[var(--tabbar-h,0px)] sm:bottom-0 border-t border-cdc-border bg-cdc-surface/95 backdrop-blur-xl shadow-[0_-4px_20px_rgba(15,23,42,0.08)] px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex items-baseline gap-2">
          {oldPriceLabel && <s className="text-xs text-slate-500 truncate">{oldPriceLabel}</s>}
          <span className="text-lg font-black truncate">{priceLabel}</span>
        </div>
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          className="shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[44px] bg-gradient-to-r from-cyan-500 to-purple-600 text-white font-black text-sm px-5 rounded-xl border-none cursor-pointer disabled:opacity-60"
        >
          <Sparkles className="w-4 h-4" />
          {buttonLabel}
        </button>
      </div>
    </div>
  );
}
