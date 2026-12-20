/**
 * Home page hero "Neon Studio" (2026-11-18): CDC-logo-inspired night/day sky
 * with a moving neon grid, the slogan, CTAs, stats and a rotating
 * poster window (HeroPosters). Georgian on `ka`, English on every other locale.
 * Texts can be overridden from /admin/cms/homepage (hero title, tagline under it, description,
 * kicker, shown only when set: no built-in kicker); the headline is the short platform name and the lighter tagline sits right under it; the defaults below apply when nothing is set. Under the band: the
 * event-photo slideshow and the featured-course rail.
 * The default headline, the one-line note and the two main buttons (free AI diagnostic, meet Aia) come from the
 * `aiaHome` namespace in all nine languages; Aia links go to the Aia domain when NEXT_PUBLIC_AIA_HOSTS is set,
 * else to the in-site /aia page (utils/aiaHosts.ts).
 * Aia is the product's lead character (2026-12-20): the default tagline names her in gradient text (`<aia>` tag in
 * hero.subtitle) and her button is a branded outline with the live orb and a status line - still an outline, so the
 * filled diagnostic button stays the single main call to action.
 */
import Link from 'next/link';
import { useRouter } from 'next/router';
import { Trans, useTranslation } from 'next-i18next';
import { ArrowRight, Play } from 'lucide-react';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import type { TFunction } from 'i18next';
import type { Course } from '../../types/lms';
import type { HomepageContent } from '../../types/siteContent';
import type { Tutorial } from '../../types/tutorial';
import { aiaLink } from '../../utils/aiaHosts';
import FeaturedCourseRail from '../courses/FeaturedCourseRail';
import HeroSlideshow from './HeroSlideshow';
import HeroPosters from './HeroPosters';
import AiaCodeRain from '../aia/AiaCodeRain';
import AiaOrb from '../aia/AiaOrb';
import HeroTrustStrip from '../common/HeroTrustStrip';
import styles from './HeroSection.module.css';

interface HeroSectionProps {
  courses: Course[];
  coursesLoading: boolean;
  t: TFunction<'home', undefined>;
  cms: HomepageContent | null;
  translate: (geo: ReactNode, eng: ReactNode) => ReactNode;
  promoVideo: Tutorial | null;
  setShowPromoVideo: Dispatch<SetStateAction<boolean>>;
}

const COPY = {
  ka: {
    graduates: 'კურსდამთავრებული',
    mentor: 'სასწავლო მხარდაჭერა',
    certs: 'გადამოწმებადი სერტიფიკატი',
    life: 'Center of Digital Careers',
    lifeLink: 'ყველა ფოტო',
  },
  en: {
    graduates: 'graduates',
    mentor: 'learning support',
    certs: 'verifiable certificates',
    life: 'Center of Digital Careers',
    lifeLink: 'All photos',
  },
} as const;

export default function HeroSection({ courses, coursesLoading, cms, translate, promoVideo, setShowPromoVideo }: HeroSectionProps) {
  const { locale } = useRouter();
  const { t: ta } = useTranslation('aiaHome');
  const lang: 'ka' | 'en' = locale === 'ka' ? 'ka' : 'en';
  const c = COPY[lang];
  const graduates = cms?.stats?.[0] ? translate(cms.stats[0].valueKa, cms.stats[0].valueEn) : '200+';
  const cmsTitle = cms?.heroTitleKa || cms?.heroTitleEn;
  const cmsTagline = cms?.heroTaglineKa || cms?.heroTaglineEn;
  const cmsSub = cms?.heroSubtitleKa || cms?.heroSubtitleEn;
  const cmsKicker = cms?.heroKickerKa || cms?.heroKickerEn;

  return (
    <section className={styles.hero} data-home-hero>
      <div className={styles.band}>
        <div className={styles.sky} aria-hidden="true" />
        <div className={styles.stars} aria-hidden="true" />
        <div className={styles.floor} aria-hidden="true"><div className={styles.plane} /></div>
        {/* Faint code rain in the two side margins only (the content column stays clear); Aia site uses the same component as a page background. */}
        <AiaCodeRain variant="edges" />
        <div className={styles.wrap}>
          <div>
            {cmsKicker && <p className={styles.kicker}><i aria-hidden="true" />{translate(cms?.heroKickerKa || cms?.heroKickerEn, cms?.heroKickerEn || cms?.heroKickerKa)}</p>}
            <h1 className={styles.title}>
              {cmsTitle ? (
                translate(cms?.heroTitleKa || cms?.heroTitleEn, cms?.heroTitleEn || cms?.heroTitleKa)
              ) : (
                ta('hero.title')
              )}
            </h1>
            <p className={styles.tagline} data-testid="hero-tagline">
              {cmsTagline
                ? translate(cms?.heroTaglineKa || cms?.heroTaglineEn, cms?.heroTaglineEn || cms?.heroTaglineKa)
                : <Trans t={ta} i18nKey="hero.subtitle" components={{ aia: <b className={styles.aiaName} /> }} />}
            </p>
            <p className={styles.sub}>{cmsSub ? translate(cms?.heroSubtitleKa || cms?.heroSubtitleEn, cms?.heroSubtitleEn || cms?.heroSubtitleKa) : ta('hero.note')}</p>
            <div className={styles.ctas}>
              <Link href="/skill-test" className={`${styles.cta} ${styles.main}`} data-testid="hero-cta-diagnostic">{ta('hero.ctaDiagnostic')}<ArrowRight size={17} aria-hidden="true" /></Link>
              <Link href={aiaLink('/aia')} className={`${styles.cta} ${styles.aia}`} data-testid="hero-cta-mentor">
                <AiaOrb size={32} live />
                <span className={styles.aiaText}><span>{ta('hero.ctaMentor')}</span><small>{ta('hero.mentorStatus')}</small></span>
              </Link>
              {promoVideo && (
                <button type="button" onClick={() => setShowPromoVideo(true)} className="inline-flex items-center gap-2 px-1 text-sm font-bold text-[color:var(--h-ink)] underline-offset-4 hover:underline"><Play size={15} aria-hidden="true" />{lang === 'ka' ? 'ნახე როგორ მუშაობს' : 'See how it works'}</button>
              )}
            </div>
            <HeroTrustStrip google={ta('hero.trustGoogle')} free={ta('hero.trustFree')} noCard={ta('hero.trustNoCard')} microsoft={ta('hero.trustMicrosoft')} />
            <dl className={styles.stats}>
              {[{ v: graduates, l: c.graduates }, { v: '24/7', l: c.mentor }, { v: '100%', l: c.certs }].map((s) => (
                <div key={s.l}><dt className="sr-only">{s.l}</dt><dd className="m-0"><b>{s.v}</b><span>{s.l}</span></dd></div>
              ))}
            </dl>
          </div>
          <HeroPosters lang={lang} />
        </div>
      </div>
      <div className={styles.after}>
        <div className={styles.life}>
          <HeroSlideshow alt={c.life} />
          <div className={styles.lifeCap}>{c.life} · <Link href="/about/gallery" className="text-white underline">{c.lifeLink}</Link></div>
        </div>
        <div className="mt-10"><FeaturedCourseRail courses={courses} loading={coursesLoading} lang={lang} /></div>
      </div>
    </section>
  );
}
