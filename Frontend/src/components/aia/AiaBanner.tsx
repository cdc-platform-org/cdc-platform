// The Aia main banner above the hero. Content comes from the admin (Admin -> Content -> Main banner, SiteContent page "aia-banner")
// and is fetched on every visit, so a new upload shows immediately. Georgian site -> Georgian banner, everything else -> the
// English one; an empty or broken image falls back to the other slot, and if there is none the section simply does not render.
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { getSiteContent } from '../../services/siteContentService';
import { bannerCandidates, isBannerActive, normalizeBanner, type AiaBannerContent } from '../../utils/aiaBanner';
import AiaBannerView from './AiaBannerView';

export default function AiaBanner() {
  const { t } = useTranslation('aiaLanding');
  const { locale } = useRouter();
  const [content, setContent] = useState<AiaBannerContent | null>(null);
  const [failed, setFailed] = useState<string[]>([]); // image URLs that did not load

  useEffect(() => {
    let alive = true;
    getSiteContent<unknown>('aia-banner')
      .then((row) => { if (alive) setContent(normalizeBanner(row?.content)); })
      .catch(() => { /* no banner is better than an error box on the landing page */ });
    return () => { alive = false; };
  }, []);

  const shown = useMemo(
    () => (content && isBannerActive(content) ? bannerCandidates(content, locale).find((c) => !failed.includes(c.slot.imageUrl)) : undefined),
    [content, locale, failed],
  );
  if (!shown) return null;
  return <AiaBannerView slot={shown.slot} alt={t('brand')} priority onBroken={() => setFailed((f) => [...f, shown.slot.imageUrl])} />;
}
