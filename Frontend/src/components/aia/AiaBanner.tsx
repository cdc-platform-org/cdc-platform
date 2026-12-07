// The Aia main banner above the hero. Content comes from the admin (Admin -> Content -> Main banner, SiteContent page "aia-banner")
// and is fetched on every visit, so a new upload shows immediately. Georgian site -> Georgian banner, everything else -> the
// English one; an empty or broken image falls back to the other slot. With no usable banner at all it renders `fallback` once the
// fetch is over (nothing by default, so a bare AiaBanner simply does not render), and `placeholder` while it is still loading.
// AiaCover is the user of those two: it reserves the banner's height and falls back to the built-in picture.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { getSiteContent } from '../../services/siteContentService';
import { bannerCandidates, isBannerActive, normalizeBanner, type AiaBannerContent } from '../../utils/aiaBanner';
import AiaBannerView from './AiaBannerView';

interface Props {
  placeholder?: ReactNode; // while the banner is still being fetched
  fallback?: ReactNode; // when the fetch is over and no slot has a working image
  imageClassName?: string; // extra classes for the picture (the cover narrows its height on wide screens)
  reserveBottom?: boolean; // keep the text overlay clear of a button sitting on the banner's lower edge
}

export default function AiaBanner({ placeholder = null, fallback = null, imageClassName, reserveBottom }: Props) {
  const { t } = useTranslation('aiaLanding');
  const { locale } = useRouter();
  const [content, setContent] = useState<AiaBannerContent | null>(null);
  const [settled, setSettled] = useState(false); // the fetch has finished, successfully or not
  const [failed, setFailed] = useState<string[]>([]); // image URLs that did not load

  useEffect(() => {
    let alive = true;
    getSiteContent<unknown>('aia-banner')
      .then((row) => { if (alive) setContent(normalizeBanner(row?.content)); })
      .catch(() => { /* no banner is better than an error box on the landing page */ })
      .finally(() => { if (alive) setSettled(true); });
    return () => { alive = false; };
  }, []);

  const shown = useMemo(
    () => (content && isBannerActive(content) ? bannerCandidates(content, locale).find((c) => !failed.includes(c.slot.imageUrl)) : undefined),
    [content, locale, failed],
  );
  if (!shown) return <>{settled ? fallback : placeholder}</>;
  return <AiaBannerView slot={shown.slot} alt={t('cover.alt')} priority imageClassName={imageClassName} reserveBottom={reserveBottom} onBroken={() => setFailed((f) => [...f, shown.slot.imageUrl])} />;
}
