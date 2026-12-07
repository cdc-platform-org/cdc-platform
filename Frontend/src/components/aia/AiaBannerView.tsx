// Presentational part of the Aia main banner: one image, an optional title + slogan overlay and an optional call-to-action button
// (bottom right, lifted above the cover's centred tutorial button); no video button of its own, no extra UI.
// The picture is always shown whole (object-contain, natural proportions, height capped to the screen): a fixed-height crop used to cut
// the top and bottom off wide-screen banners, taking the baked-in caption with it. On screens wider than the picture the side bars are
// filled with a blurred copy of the same image (cached, no second download), so there is no visible seam between picture and bar.
// If the image fails to load, `onBroken` lets the parent switch to the fallback slot. Used by AiaBanner (public) and the admin preview.
import type { AiaBannerSlot } from '../../utils/aiaBanner';

interface Props {
  slot: AiaBannerSlot;
  alt: string;
  onBroken?: () => void;
  priority?: boolean;
  reserveBottom?: boolean; // more room under the text, for a button that overlaps the banner's lower edge
}

export default function AiaBannerView({ slot, alt, onBroken, priority, reserveBottom }: Props) {
  const cta = slot.ctaLabel.trim() !== '' && slot.ctaUrl.trim() !== '';
  const text = slot.showText && (slot.title.trim() || slot.slogan.trim());
  return (
    <div className="relative w-full overflow-hidden bg-slate-950" data-testid="aia-banner">
      <div aria-hidden className="absolute inset-0 scale-125 transform-gpu bg-cover bg-center opacity-70 blur-2xl" style={{ backgroundImage: `url(${JSON.stringify(slot.imageUrl)})` }} />
      {/* eslint-disable-next-line @next/next/no-img-element -- admin-uploaded CDN image of unknown size; next/image would need every host allow-listed */}
      <img
        src={slot.imageUrl}
        alt={text ? '' : alt}
        onError={onBroken}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        className="relative block h-auto max-h-[min(60vh,580px)] w-full object-contain object-center"
      />
      {text ? (
        <div className="absolute inset-0 flex items-end bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent">
          <div className={`mx-auto w-full max-w-6xl px-4 sm:px-6 ${reserveBottom ? 'pb-9 sm:pb-12' : 'pb-5 sm:pb-8'}`}>
            {slot.title.trim() && <p className="max-w-3xl text-xl font-black leading-tight text-white drop-shadow sm:text-4xl">{slot.title}</p>}
            {slot.slogan.trim() && <p className="mt-1.5 max-w-2xl text-sm font-semibold text-cyan-200 drop-shadow sm:text-lg">{slot.slogan}</p>}
          </div>
        </div>
      ) : null}
      {cta ? (
        <div className="absolute inset-x-0 bottom-8 flex justify-end px-4 sm:bottom-10 sm:px-6">
          <a href={slot.ctaUrl} data-testid="aia-banner-cta" className="inline-flex min-h-[44px] items-center rounded-xl bg-cyan-400 px-5 text-sm font-bold text-slate-950 shadow-lg hover:bg-cyan-300">{slot.ctaLabel}</a>
        </div>
      ) : null}
    </div>
  );
}
