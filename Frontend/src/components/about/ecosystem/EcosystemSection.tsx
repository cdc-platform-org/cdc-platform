/** "Lego" multi-agent engine section: intro + 2×2 feature cards. */
import { useTranslation } from 'next-i18next';
import { Blocks, BookmarkCheck, RefreshCw, Target } from 'lucide-react';
import { FeatureCard, SectionHeading } from './shared';

const CARDS = [['modular', Blocks], ['weekly', RefreshCw], ['mastery', Target], ['checkpoint', BookmarkCheck]] as const;

export default function EcosystemSection() {
  const { t } = useTranslation('about');
  return <section id="ai-ecosystem" aria-labelledby="ai-ecosystem-title" className="mb-20 scroll-mt-28">
    <SectionHeading id="ai-ecosystem-title" eyebrow={t('ecosystem.eyebrow')} title={t('ecosystem.title')} intro={t('ecosystem.intro')} />
    <div className="grid gap-5 md:grid-cols-2">
      {CARDS.map(([key, Icon]) => <FeatureCard key={key} Icon={Icon} title={t(`ecosystem.${key}Title`)} text={t(`ecosystem.${key}Text`)} />)}
    </div>
  </section>;
}
