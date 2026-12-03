// Compact sticky "Buy" strip for the product page on phones (< md). It only
// appears until the page's own Buy button is fully in view, and sits
// just above the MobileTabBar (which
// publishes its height as --tabbar-h). The page decides who sees it: it is
// not rendered for admins (AdminModeBar owns the bottom edge for them) or
// once the product is purchased.
import { useEffect, useState, type RefObject } from 'react';
import { Sparkles } from 'lucide-react';

interface MobileBuyBarProps {
  // The in-page Buy button; price/promo visibility alone is insufficient.
  targetRef: RefObject<HTMLElement>;
  priceLabel: string;
  oldPriceLabel?: string;
  buttonLabel: string;
  onClick: () => void;
  disabled?: boolean;
}

export default function MobileBuyBar({ targetRef, priceLabel, oldPriceLabel, buttonLabel, onClick, disabled }: MobileBuyBarProps) {
  const [targetVisible, setTargetVisible] = useState(false);
  const [mobile, setMobile] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const el = targetRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    // Keep the CTA available until the entire real button clears the fixed
    // bottom tabs and purchase strip, avoiding a hide/show feedback loop.
    const observer = new IntersectionObserver(([entry]) => setTargetVisible(entry.isIntersecting && entry.intersectionRatio >= 1), {
      threshold: 1, rootMargin: '0px 0px -144px 0px',
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [targetRef]);

  // Publish the bar's height while it shows so the ScrollToTop button
  // (_app.tsx) moves up instead of covering the Buy button.
  useEffect(() => {
    if (targetVisible || !mobile) return;
    const root = document.documentElement;
    root.style.setProperty('--buybar-h', '4rem');
    return () => {
      root.style.removeProperty('--buybar-h');
    };
  }, [targetVisible, mobile]);

  if (targetVisible || !mobile) return null;

  return (
    <div data-mobile-buy-bar className="md:hidden fixed inset-x-0 z-50 bottom-[var(--tabbar-h,0px)] sm:bottom-0 border-t border-cdc-border bg-cdc-surface/95 backdrop-blur-xl shadow-[0_-4px_20px_rgba(15,23,42,0.08)] px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]">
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
