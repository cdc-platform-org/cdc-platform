// Before -> After visual of the Photo to CNC DXF landing (DxfLanding): a portrait photo on the left, the same face
// as a laser-ready vector drawing on plywood (CUT / ENGRAVE lines, vector nodes) on the right, a cyan arrow between.
// The two pictures are static WebP files in public/dxf/ (cropped from the 2000x1125 hero composite, 710x695 each,
// plus a 360px "-sm" copy for narrow screens); width/height attributes reserve the box, so nothing shifts on load.
// Labels come from the caller (cncDxfApp.json), so the pictures themselves carry no text to translate.
interface Props { beforeLabel: string; afterLabel: string }

// Native size of both crops: the card keeps this aspect ratio at every width.
const IMG_W = 710;
const IMG_H = 695;
// Each card is about half of the hero column: ~45vw on phones, ~240px from md up (column ~500px wide).
const SIZES = '(min-width: 768px) 240px, 45vw';

function Card({ name, alt }: { name: 'hero-photo' | 'hero-dxf'; alt: string }) {
  return (
    <div className="overflow-hidden rounded-2xl bg-slate-800 ring-1 ring-white/10 shadow-2xl shadow-black/40">
      {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized WebP pair with its own srcSet; no Vercel image-optimizer usage */}
      <img
        src={`/dxf/${name}.webp`}
        srcSet={`/dxf/${name}-sm.webp 360w, /dxf/${name}.webp ${IMG_W}w`}
        sizes={SIZES}
        width={IMG_W}
        height={IMG_H}
        alt={alt}
        // Above the fold on the landing: load at once, no lazy-loading.
        loading="eager"
        decoding="async"
        className="block h-auto w-full"
      />
    </div>
  );
}

export default function DxfBeforeAfter({ beforeLabel, afterLabel }: Props) {
  return (
    <div className="relative" data-testid="dxf-before-after">
      <div className="relative grid grid-cols-2 gap-4 sm:gap-6">
        <Card name="hero-photo" alt={beforeLabel} />
        <Card name="hero-dxf" alt={afterLabel} />
        {/* arrow between the halves, centred over the gap */}
        <span className="pointer-events-none absolute left-1/2 top-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-cyan-500 shadow-lg shadow-cyan-400/50 ring-4 ring-slate-950 sm:h-12 sm:w-12" aria-hidden>
          <svg viewBox="0 0 24 24" className="h-5 w-5 sm:h-6 sm:w-6" fill="none" stroke="#fff" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h14m-6-6 6 6-6 6" />
          </svg>
        </span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-4 text-center text-xs font-bold uppercase tracking-wider text-slate-400 sm:gap-6" aria-hidden>
        <span>{beforeLabel}</span>
        <span className="text-cyan-300">{afterLabel}</span>
      </div>
    </div>
  );
}
