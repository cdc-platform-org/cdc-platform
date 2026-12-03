/**
 * Hero text column of the About overview: positioning copy, a light badge
 * and two anchor links that jump to the mentor and certificate sections.
 * The cover video on the right stays in AboutHubPage (AboutVideo).
 */
import { useTranslation } from 'next-i18next';
import { Award, BrainCircuit, Sparkles } from 'lucide-react';

export default function AboutEcosystemHero() {
  const { t } = useTranslation('about');
  return <div>
    <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-cdc-primary/25 bg-cdc-primary-soft px-3 py-1.5 text-[11px] font-bold uppercase tracking-widest text-cdc-primary-ink">
      <Sparkles size={13} aria-hidden="true" />{t('hero.badge')}
    </p>
    <h1 className="text-[1.9rem] font-black sm:text-[2.6rem] lg:text-[2.8rem]">{t('hero.title')}</h1>
    <p className="mt-6 max-w-xl text-base leading-relaxed text-cdc-muted">{t('hero.text')}</p>
    <nav aria-label={t('hero.jumpNav')} className="mt-8 flex flex-wrap gap-3">
      <a href="#personal-mentor" className="learning-primary no-underline"><BrainCircuit size={17} aria-hidden="true" />{t('hero.ctaMentor')}</a>
      <a href="#cdc-certificate" className="inline-flex min-h-[2.75rem] items-center gap-2 rounded-xl border border-cdc-border bg-cdc-surface px-4 text-[.8125rem] font-bold text-cdc-ink no-underline transition-colors hover:border-cdc-primary/40"><Award size={17} aria-hidden="true" />{t('hero.ctaCertificate')}</a>
    </nav>
  </div>;
}
