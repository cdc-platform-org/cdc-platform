// Before -> After visual of the Photo to CNC DXF landing (DxfLanding): a soft photographic portrait on the left,
// the same face as a clean vector drawing burnt into plywood on the right (red CUT contour, engraved lines,
// vector nodes). Pure SVG, no image files, so it is sharp on any screen and costs no request.
// Labels come from the caller (cncDxfApp.json), so the drawing itself has no text to translate.
interface Props { beforeLabel: string; afterLabel: string }

// One face outline shared by both halves, so "before" and "after" read as the same portrait.
const HEAD = 'M120 52c30 0 50 22 50 52 0 24-10 40-20 50l-4 18c-8 8-18 12-26 12s-18-4-26-12l-4-18c-10-10-20-26-20-50 0-30 20-52 50-52z';
const HAIR = 'M70 100c-4-36 18-60 50-60s56 22 50 60c-6-16-18-28-34-30-10 8-30 12-52 10-6 4-12 10-14 20z';
const SHOULDERS = 'M40 260c6-40 34-58 66-64l14 14 14-14c32 6 60 24 66 64z';

export default function DxfBeforeAfter({ beforeLabel, afterLabel }: Props) {
  return (
    <div className="relative" data-testid="dxf-before-after">
      <svg viewBox="0 0 520 300" className="h-auto w-full drop-shadow-2xl" role="img" aria-label={`${beforeLabel} → ${afterLabel}`}>
        <defs>
          <radialGradient id="ba-skin" cx="45%" cy="40%" r="65%">
            <stop offset="0" stopColor="#e7e5e4" />
            <stop offset="0.6" stopColor="#a8a29e" />
            <stop offset="1" stopColor="#57534e" />
          </radialGradient>
          <linearGradient id="ba-photo-bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#334155" />
            <stop offset="1" stopColor="#0f172a" />
          </linearGradient>
          <linearGradient id="ba-wood" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#d6b07a" />
            <stop offset="0.5" stopColor="#e2c08f" />
            <stop offset="1" stopColor="#cfa46b" />
          </linearGradient>
          <filter id="ba-blur"><feGaussianBlur stdDeviation="2.2" /></filter>
          <clipPath id="ba-left"><rect x="10" y="10" width="240" height="280" rx="22" /></clipPath>
          <clipPath id="ba-right"><rect x="270" y="10" width="240" height="280" rx="22" /></clipPath>
        </defs>

        {/* BEFORE: photographic, soft, grey */}
        <g clipPath="url(#ba-left)">
          <rect x="10" y="10" width="240" height="280" fill="url(#ba-photo-bg)" />
          <g transform="translate(10 10)" filter="url(#ba-blur)">
            <path d={SHOULDERS} fill="#44403c" />
            <path d={HEAD} fill="url(#ba-skin)" />
            <path d={HAIR} fill="#1c1917" />
            <ellipse cx="102" cy="112" rx="8" ry="5" fill="#292524" />
            <ellipse cx="140" cy="112" rx="8" ry="5" fill="#292524" />
            <path d="M120 118l-6 26h12" fill="none" stroke="#57534e" strokeWidth="3" />
            <path d="M104 158c10 7 24 7 34 0" fill="none" stroke="#7f1d1d" strokeWidth="4" strokeLinecap="round" />
          </g>
        </g>

        {/* AFTER: vector drawing engraved into plywood */}
        <g clipPath="url(#ba-right)">
          <rect x="270" y="10" width="240" height="280" fill="url(#ba-wood)" />
          {[40, 78, 121, 170, 214, 252].map((y) => (
            <path key={y} d={`M270 ${y}c60 -8 120 10 240 -4`} fill="none" stroke="#b98b52" strokeOpacity="0.35" strokeWidth="1.5" />
          ))}
          <g transform="translate(270 10)" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d={SHOULDERS} stroke="#3f2a14" strokeWidth="2.5" />
            <path d={HAIR} stroke="#3f2a14" strokeWidth="2.5" />
            <path d="M84 70c14-8 40-10 66 2M78 86c18-10 52-12 82 2" stroke="#3f2a14" strokeWidth="1.6" />
            <path d="M94 112c5-5 12-5 16 0M132 112c5-5 12-5 16 0" stroke="#3f2a14" strokeWidth="2.5" />
            <path d="M120 118l-6 26h12" stroke="#3f2a14" strokeWidth="2.2" />
            <path d="M104 158c10 7 24 7 34 0" stroke="#3f2a14" strokeWidth="2.5" />
            {/* the outer CUT contour (red, as in the DXF CUT layer) */}
            <path d="M120 30c40 0 64 30 62 72-1 26-12 42-22 54l-2 22c14 4 40 16 50 46H32c10-30 36-42 50-46l-2-22C70 144 59 128 58 102c-2-42 22-72 62-72z" stroke="#ef4444" strokeWidth="3" />
            {[[120, 30], [182, 102], [160, 156], [208, 224], [32, 224], [80, 156], [58, 102]].map(([cx, cy]) => (
              <rect key={`${cx}-${cy}`} x={cx - 3.5} y={cy - 3.5} width="7" height="7" fill="#fff" stroke="#ef4444" strokeWidth="1.5" />
            ))}
          </g>
        </g>

        {/* arrow between the halves */}
        <circle cx="260" cy="150" r="20" fill="#0891b2" stroke="#fff" strokeWidth="3" />
        <path d="M251 150h16m-6-7 7 7-7 7" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div className="mt-3 grid grid-cols-2 gap-4 text-center text-xs font-bold uppercase tracking-wider text-slate-400">
        <span>{beforeLabel}</span>
        <span className="text-cyan-300">{afterLabel}</span>
      </div>
    </div>
  );
}
