/** AI exam proctoring section: intro + three columns. */
import { useTranslation } from 'next-i18next';
import { CheckCircle2, FileCheck2, ShieldCheck } from 'lucide-react';
import { FeatureCard, SectionHeading } from './shared';

const ITEMS = [['environment', ShieldCheck], ['defense', CheckCircle2], ['rubric', FileCheck2]] as const;

export default function ProctoringSection() {
  const { t } = useTranslation('about');
  return <section id="ai-proctoring" aria-labelledby="ai-proctoring-title" className="mb-20 scroll-mt-28">
    <SectionHeading id="ai-proctoring-title" eyebrow={t('proctoring.eyebrow')} title={t('proctoring.title')} intro={t('proctoring.intro')} />
    <div className="grid gap-5 md:grid-cols-3">
      {ITEMS.map(([key, Icon]) => <FeatureCard key={key} Icon={Icon} title={t(`proctoring.${key}Title`)} text={t(`proctoring.${key}Text`)} />)}
    </div>
  </section>;
}
