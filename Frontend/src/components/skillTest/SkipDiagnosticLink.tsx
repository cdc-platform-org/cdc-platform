/**
 * Free diagnostic - the always-visible secondary way out: "I'm starting from zero, skip the diagnostic and build my syllabus".
 * It goes straight to the personal syllabus builder with the goal typed so far (no gap summary), see useSyllabusLauncher.ts.
 */
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'next-i18next';

export default function SkipDiagnosticLink({ onSkip, disabled = false }: { onSkip: () => void; disabled?: boolean }) {
  const { t } = useTranslation('skillTest');
  return (
    <button
      type="button"
      onClick={onSkip}
      disabled={disabled}
      data-testid="skip-diagnostic"
      className="inline-flex items-center gap-1.5 text-left text-sm font-semibold text-cdc-primary-ink underline underline-offset-4 hover:opacity-80 disabled:opacity-50"
    >
      {t('goal.skip')}
      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
    </button>
  );
}
