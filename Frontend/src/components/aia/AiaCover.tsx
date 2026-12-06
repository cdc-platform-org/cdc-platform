// Cover banner right under the top bar of the Aia site: the full-width brand picture (Georgian caption for ka, English for every
// other language) and, sitting on its lower edge, the "How to use AIA: video tutorial" button that opens AiaTutorialModal.
// The pictures are served from Cloudinary through next/image (host allowed in next.config.mjs), so they are resized per screen.
// Copy: public/locales/<lang>/aiaLanding.json (cover.alt, tutorial.*). The video link: utils/aiaTutorial.ts.
import { useCallback, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { PlayCircle } from 'lucide-react';
import { aiaTutorialVideoUrl } from '../../utils/aiaTutorial';
import AiaTutorialModal from './AiaTutorialModal';

const COVERS = {
  ka: 'https://res.cloudinary.com/dmcabui00/image/upload/v1796592023/u8y0nfup8ruatb6krywu.jpg',
  en: 'https://res.cloudinary.com/dmcabui00/image/upload/v1796592033/aywt0s4dynipgumcr79z.jpg',
};

export default function AiaCover() {
  const { t } = useTranslation('aiaLanding');
  const { locale } = useRouter();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  return (
    <section className="relative mb-7 sm:mb-8" aria-label={t('cover.alt')} data-testid="aia-cover">
      {/* The picture is 2753x1537. On phones it shows whole; from md up it is cropped to a calmer band so it does not push the headline off the screen. */}
      <div className="relative aspect-[2753/1537] w-full overflow-hidden bg-[#0b1230] md:aspect-auto md:h-[clamp(240px,26vw,380px)]">
        <Image
          src={locale === 'ka' ? COVERS.ka : COVERS.en}
          alt={t('cover.alt')}
          fill
          priority
          sizes="100vw"
          className="object-cover object-center"
        />
      </div>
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
