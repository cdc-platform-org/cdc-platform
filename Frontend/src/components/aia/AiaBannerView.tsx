// Presentational part of the Aia main banner: one image, an optional title + slogan overlay and an optional call-to-action button
// (bottom right, lifted above the cover's centred tutorial button); no video button of its own, no extra UI.
// If the image fails to load, `onBroken` lets the parent switch to the fallback slot. Used by AiaBanner (public) and the admin preview.
import type { AiaBannerSlot } from '../../utils/aiaBanner';

interface Props {
  slot: AiaBannerSlot;
  alt: string;
  onBroken?: () => void;
  priority?: boolean;
  imageClassName?: string; // extra classes for the picture, e.g. a lower max height on wide screens
  reserveBottom?: boolean; // more room under the text, for a button that overlaps the banner's lower edge
}

export default function AiaBannerView({ slot, alt, onBroken, priority, imageClassName, reserveBottom }: Props) {
  const cta = slot.ctaLabel.trim() !== '' && slot.ctaUrl.trim() !== '';
  const text = slot.showText && (slot.title.trim() || slot.slogan.trim());
  return (
    <div className="relative w-full overflow-hidden bg-slate-950" data-testid="aia-banner">
      {/* eslint-disable-next-line @next/next/no-img-element -- admin-uploaded CDN image of unknown size; next/image would need every host allow-listed */}
      <img
        src={slot.imageUrl}
        alt={text ? '' : alt}
        onError={onBroken}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        className={`block max-h-[460px] min-h-[160px] w-full object-cover object-center ${imageClassName ?? ''}`}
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
