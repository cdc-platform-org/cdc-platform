/**
 * "What is CDC?" + "Why learn with us?" block with the presentation video.
 * variant="compact" is the home page strip (short text, chip list, one-line
 * advantages, link to /about#what-is-cdc); variant="full" is the About page
 * block (long text, a card per area, full advantage cards, calls to action).
 * Same data and copy for both: structure in ./introData.ts, words in
 * public/locales/<lang>/cdcIntro.json, video in src/config/presentationVideo.ts.
 * Copy follows Backend/src/config/courseCopyStandards.ts (no prices, no
 * "free N-day trial"); Backend/src/config/__tests__/cdcIntroCopy.test.ts
 * enforces it for all 9 locales.
 */
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { ArrowRight } from 'lucide-react';
import PresentationVideo from './PresentationVideo';
import { INTRO_ADVANTAGES, INTRO_ITEMS } from './introData';

const card = 'rounded-xl border border-cdc-border bg-cdc-surface';
// Inline line-height: Georgian descenders clip below ~1.2 (same fix as the home SectionHeader).
const headingStyle = { lineHeight: 1.25 } as const;

export default function CdcIntroSection({ variant }: { variant: 'compact' | 'full' }) {
  const { t } = useTranslation('cdcIntro');
  const full = variant === 'full';

  return (
    <section
      id="what-is-cdc"
      aria-labelledby="what-is-cdc-title"
      data-cdc-intro={variant}
      className={full ? 'mb-20 scroll-mt-28' : 'mx-auto max-w-7xl scroll-mt-24 pt-16 sm:pt-24'}
    >
      <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-12">
        <div>
          <span className="cdc-eyebrow mb-4">{t('eyebrow')}</span>
          <h2 id="what-is-cdc-title" style={headingStyle} className="text-2xl font-extrabold tracking-tight text-cdc-ink sm:text-3xl lg:text-[2.5rem]">
            {t('whatTitle')}
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-cdc-muted sm:text-base">{t(full ? 'whatText' : 'whatTextShort')}</p>
          {!full && (
            <>
              <ul aria-label={t('itemsLabel')} className="m-0 mt-6 flex list-none flex-wrap gap-2 p-0">
                {INTRO_ITEMS.map(({ key, Icon }) => (
                  <li key={key} className="cdc-chip inline-flex items-center gap-1.5">
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {t(`items.${key}.title`)}
                  </li>
                ))}
              </ul>
              <Link href="/about#what-is-cdc" className="mt-6 inline-flex items-center gap-1.5 text-sm font-bold text-cdc-primary-ink no-underline hover:underline">
                {t('learnMore')}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </>
          )}
        </div>
        <PresentationVideo />
      </div>

      {full && (
        <ul aria-label={t('itemsLabel')} className="m-0 mt-8 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4">
          {INTRO_ITEMS.map(({ key, Icon }) => (
            <li key={key} className={`${card} p-5`}>
              <span className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-lg border border-cdc-primary/20 bg-cdc-primary-soft text-cdc-primary-ink">
                <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h3 className="text-base font-bold">{t(`items.${key}.title`)}</h3>
              <p className="mt-2 text-xs leading-relaxed text-cdc-muted sm:text-sm">{t(`items.${key}.text`)}</p>
            </li>
          ))}
        </ul>
      )}

      <div className={full ? 'mt-14' : 'mt-12 sm:mt-16'}>
        <h2 style={headingStyle} className="text-xl font-extrabold tracking-tight text-cdc-ink sm:text-2xl lg:text-3xl">{t('whyTitle')}</h2>
        {full && <p className="mt-3 max-w-2xl text-sm leading-relaxed text-cdc-muted sm:text-base">{t('whyIntro')}</p>}
        <ul className={`m-0 mt-6 grid list-none gap-4 p-0 sm:grid-cols-2 ${full ? '' : 'lg:grid-cols-4'}`}>
          {INTRO_ADVANTAGES.map(({ key, Icon }) => (
            <li key={key} data-advantage={key} className={`${full ? 'vip-card p-6 sm:p-7' : 'vip-card p-5'}`}>
              <span className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-lg bg-cdc-primary-soft text-cdc-primary-ink">
                <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h3 className="text-base font-bold text-cdc-ink sm:text-lg">{t(`advantages.${key}.title`)}</h3>
              <p className="mt-2 text-sm leading-relaxed text-cdc-muted">{t(`advantages.${key}.${full ? 'text' : 'short'}`)}</p>
            </li>
          ))}
        </ul>
        {full && (
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/courses" className="learning-primary no-underline">
              {t('ctaCourses')}
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
            <Link href="/tools" className="inline-flex min-h-[2.75rem] items-center gap-2 rounded-xl border border-cdc-border bg-cdc-surface px-4 text-[.8125rem] font-bold text-cdc-ink no-underline transition-colors hover:border-cdc-primary/40">
              {t('ctaTools')}
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
