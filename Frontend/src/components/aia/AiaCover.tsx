// Cover under the top bar of the Aia site: the full-width banner and, sitting on its lower edge, the "How to use AIA: video
// tutorial" button that opens AiaTutorialModal. The banner is the one the admin manages (AiaBanner, Admin -> Main banner); while it
// loads a frame of the same height is reserved, and when no slot has a working image the built-in brand picture below is shown
// (Georgian caption for ka, English for every other language, served from Cloudinary through next/image, which is allowed in
// next.config.mjs). Copy: public/locales/<lang>/aiaLanding.json (cover.alt, tutorial.*). The video link: utils/aiaTutorial.ts.
import { useCallback, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { PlayCircle } from 'lucide-react';
import { aiaTutorialVideoUrl } from '../../utils/aiaTutorial';
import AiaBanner from './AiaBanner';
import AiaTutorialModal from './AiaTutorialModal';

const COVERS = {
  ka: 'https://res.cloudinary.com/dmcabui00/image/upload/v1796592023/u8y0nfup8ruatb6krywu.jpg',
  en: 'https://res.cloudinary.com/dmcabui00/image/upload/v1796592033/aywt0s4dynipgumcr79z.jpg',
};
// The pictures are about 16:9 (the admin banner is the same shape, 2048x1143) and are always shown whole, never cropped: the frame keeps
// that proportion, its height is capped to the screen like the banner's (AiaBannerView), and on very wide screens the side bars are
// filled with a blurred copy of the picture. The loading placeholder uses the same frame, so nothing jumps when the banner arrives.
const FRAME = 'relative aspect-[2753/1537] max-h-[min(60vh,580px)] w-full overflow-hidden bg-[#0b1230]';

function DefaultCover() {
  const { t } = useTranslation('aiaLanding');
  const { locale } = useRouter();
  const src = locale === 'ka' ? COVERS.ka : COVERS.en;
  return (
    <div className={FRAME}>
      <Image src={src} alt="" aria-hidden fill sizes="100vw" className="scale-125 transform-gpu object-cover opacity-70 blur-2xl" />
      <Image src={src} alt={t('cover.alt')} fill priority sizes="100vw" className="object-contain object-center" />
    </div>
  );
}

export default function AiaCover() {
  const { t } = useTranslation('aiaLanding');
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  return (
    <section className="relative mb-7 sm:mb-8" aria-label={t('cover.alt')} data-testid="aia-cover">
      <AiaBanner placeholder={<div className={FRAME} aria-hidden />} fallback={<DefaultCover />} reserveBottom />
      <div className="absolute inset-x-0 bottom-0 z-10 flex translate-y-1/2 justify-center px-4">
        <button
          type="button"
          onClick={() => setOpen(true)}
          data-testid="aia-tutorial-button"
          className="group inline-flex min-h-[48px] max-w-full items-center gap-2.5 rounded-full bg-violet-600 py-2 pl-2 pr-5 text-sm font-bold text-white shadow-lg shadow-violet-900/30 ring-4 ring-cdc-bg transition hover:bg-violet-700 focus:outline-none focus-visible:ring-violet-300 sm:text-base"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/20 transition group-hover:bg-white/30"><PlayCircle className="h-5 w-5" aria-hidden /></span>
          <span className="text-left leading-tight">{t('tutorial.button')}</span>
        </button>
      </div>
      {open && <AiaTutorialModal url={aiaTutorialVideoUrl()} onClose={close} />}
    </section>
  );
}
