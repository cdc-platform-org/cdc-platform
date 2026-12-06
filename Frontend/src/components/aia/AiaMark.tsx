// The Aia mark: three stacked "Lego" bricks (the personal syllabus built from ready modules) in the CDC violet / cyan
// pair. A plain inline SVG, so it works as the header logo, in the footer and as the source for the favicon in public/aia/.
export default function AiaMark({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} role="img" aria-hidden="true">
      <defs>
        <linearGradient id="aia-mark-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7c3aed" />
          <stop offset="1" stopColor="#0891b2" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="12" fill="url(#aia-mark-bg)" />
      <rect x="11" y="28" width="26" height="8" rx="2.5" fill="#ffffff" />
      <rect x="15" y="18" width="18" height="8" rx="2.5" fill="#ffffff" fillOpacity="0.85" />
      <rect x="19" y="8" width="10" height="8" rx="2.5" fill="#ffffff" fillOpacity="0.65" />
    </svg>
  );
}
