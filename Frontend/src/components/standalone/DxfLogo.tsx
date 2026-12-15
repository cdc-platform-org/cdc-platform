// Photo to CNC DXF mark: a rounded tile with a red cut contour around a blue engrave path and vector nodes.
// Same drawing as public/dxf/favicon.svg (keep the two in step).
export default function DxfLogo({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-hidden="true">
      <defs>
        <linearGradient id="dxf-logo-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0891b2" />
          <stop offset="1" stopColor="#1e3a8a" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill="url(#dxf-logo-bg)" />
      <path d="M32 11c9 0 16 7 16 16 0 8-5 12-6 18l-2 8H24l-2-8c-1-6-6-10-6-18 0-9 7-16 16-16z" fill="none" stroke="#ff4d4d" strokeWidth="3.5" strokeLinejoin="round" />
      <path d="M25 28c2-4 5-6 7-6s5 2 7 6M26 37c3 3 9 3 12 0" fill="none" stroke="#7dd3fc" strokeWidth="3" strokeLinecap="round" />
      <circle cx="32" cy="11" r="3" fill="#fff" />
      <circle cx="48" cy="27" r="3" fill="#fff" />
      <circle cx="16" cy="27" r="3" fill="#fff" />
    </svg>
  );
}
