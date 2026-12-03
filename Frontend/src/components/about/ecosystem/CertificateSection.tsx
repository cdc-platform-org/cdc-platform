/**
 * CDC certificate section: three numbered value points plus a showcase
 * gallery of five sample certificates (Cloudinary). The large preview and
 * thumbnails use object-contain so no certificate text is ever cropped;
 * any image opens the shared Lightbox (arrows, Esc / backdrop close, 1 / 5).
 * The five URLs are used exactly as supplied (no Cloudinary transforms);
 * next/image runs unoptimized here, same as the rest of AboutHubPage.
 */
import { useCallback, useState } from 'react';
import Image from 'next/image';
import { useTranslation } from 'next-i18next';
import { Maximize2 } from 'lucide-react';
import Lightbox from '../../shared/Lightbox';
import { panel, SectionHeading } from './shared';

const CERTIFICATES = [
  'https://res.cloudinary.com/dmcabui00/image/upload/v1795681043/w7bbi4djlek2csi7oxrf.png',
  'https://res.cloudinary.com/dmcabui00/image/upload/v1795681039/ise4vdrckdnxj96152th.png',
  'https://res.cloudinary.com/dmcabui00/image/upload/v1795681039/vdbdvrjjcsdd44tkajzh.png',
  'https://res.cloudinary.com/dmcabui00/image/upload/v1795681037/ykikwdvwufn4wu0lnegq.png',
  'https://res.cloudinary.com/dmcabui00/image/upload/v1795681035/peb7mtfj4jmp0sqomatx.png',
];
const VALUES = ['proof', 'trust', 'verifiable'] as const;

export default function CertificateSection() {
  const { t } = useTranslation('about');
  const [selected, setSelected] = useState(0);
  const [lightbox, setLightbox] = useState<number | null>(null);
  const close = useCallback(() => setLightbox(null), []);
  const total = CERTIFICATES.length;
  const alt = (index: number) => t('certificate.imageAlt', { n: index + 1, total });

  return <section id="cdc-certificate" aria-labelledby="cdc-certificate-title" className="mb-20 scroll-mt-28">
    <SectionHeading id="cdc-certificate-title" eyebrow={t('certificate.eyebrow')} title={t('certificate.title')} intro={t('certificate.intro')} />
    <div className="grid items-start gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-10">
      <ol className="m-0 grid list-none gap-4 p-0">
        {VALUES.map((key, index) => <li key={key} className={`${panel} flex gap-5 p-6`}>
          <span className="text-3xl font-black tabular-nums leading-none text-cdc-primary-ink" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
          <div><h3 className="text-base font-bold">{t(`certificate.${key}Title`)}</h3><p className="mt-2 text-sm leading-relaxed text-cdc-muted">{t(`certificate.${key}Text`)}</p></div>
        </li>)}
      </ol>
      <div role="group" aria-label={t('certificate.galleryLabel')}>
        <button type="button" onClick={() => setLightbox(selected)} aria-label={`${t('certificate.enlarge')}: ${alt(selected)}`}
          className="group relative block w-full overflow-hidden rounded-xl border border-cdc-border bg-white p-3 shadow-lg shadow-slate-900/5 sm:p-4 dark:bg-slate-100">
          <Image unoptimized src={CERTIFICATES[selected]} alt={alt(selected)} width={1400} height={1050} priority={selected === 0}
            className="aspect-[4/3] h-auto w-full object-contain" />
          <span className="absolute bottom-4 right-4 inline-flex items-center gap-2 rounded-full bg-slate-950/80 px-3 py-1.5 text-xs font-bold text-white opacity-90 transition-opacity group-hover:opacity-100">
            <Maximize2 size={14} aria-hidden="true" />{selected + 1} / {total}
          </span>
        </button>
        <ul className="m-0 mt-4 grid list-none grid-cols-5 gap-2 p-0 sm:gap-3">
          {CERTIFICATES.map((path, index) => <li key={path}>
            <button type="button" onClick={() => { setSelected(index); setLightbox(index); }} aria-label={t('certificate.showImage', { n: index + 1 })} aria-pressed={index === selected}
              className={`block w-full overflow-hidden rounded-lg border-2 bg-white p-1 transition-colors dark:bg-slate-100 ${index === selected ? 'border-cdc-primary' : 'border-cdc-border hover:border-cdc-primary/50'}`}>
              <Image unoptimized src={path} alt="" width={360} height={270} loading="lazy" className="aspect-[4/3] h-auto w-full object-contain" />
            </button>
          </li>)}
        </ul>
      </div>
    </div>
    <Lightbox images={CERTIFICATES.map((url, index) => ({ url, alt: alt(index) }))} index={lightbox} onClose={close} onIndexChange={setLightbox}
      labels={{ close: t('lightbox.close'), previous: t('lightbox.previous'), next: t('lightbox.next'), zoomIn: t('lightbox.zoomIn'), zoomOut: t('lightbox.zoomOut') }} />
  </section>;
}
