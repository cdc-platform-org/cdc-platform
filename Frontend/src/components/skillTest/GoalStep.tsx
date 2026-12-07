/**
 * Free diagnostic, step 1 - the visitor's own goal. No track cards: one field, one start button, the always-visible "I'm starting from zero"
 * link, and the professions the market asks for (a tap puts the profession into the field and starts the diagnostic).
 * While the AI writes the questions (`busy`, about 10-20 seconds) the same screen shows what is happening and locks the field.
 */
import { FormEvent } from 'react';
import { ArrowRight, Loader2, Target } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import MarketProfessionsSlot from './MarketProfessionsSlot';
import SkipDiagnosticLink from './SkipDiagnosticLink';

interface Props {
  goal: string;
  onGoalChange: (goal: string) => void;
  onStart: () => void;
  onSkip: () => void;
  /** A profession was tapped in the market list: its name is the goal, and the diagnostic starts for it. */
  onPickProfession: (goal: string) => void;
  busy: boolean;
  error: string | null;
  /** The questions come in English for every language except Georgian and English. */
  englishNote: boolean;
}

export default function GoalStep({ goal, onGoalChange, onStart, onSkip, onPickProfession, busy, error, englishNote }: Props) {
  const { t } = useTranslation('skillTest');
  const canStart = goal.trim().length >= 3 && !busy;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (canStart) onStart();
  };

  return (
    <div>
      <form onSubmit={submit}>
        <label htmlFor="skill-goal" className="flex items-center gap-2 text-sm font-bold text-cdc-ink">
          <Target className="h-4 w-4 text-cdc-primary-ink" aria-hidden="true" />
          {t('goal.label')}
        </label>
        <p className="mt-1 text-xs text-cdc-muted">{t('goal.intro')}</p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            id="skill-goal"
            value={goal}
            onChange={(e) => onGoalChange(e.target.value)}
            maxLength={300}
            disabled={busy}
            placeholder={t('goal.placeholder')}
            data-testid="skill-goal"
            className="min-h-[48px] flex-1 rounded-xl border border-cdc-border bg-cdc-surface px-4 text-base text-cdc-ink placeholder:text-cdc-muted focus:outline-none focus:ring-2 focus:ring-cdc-primary disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!canStart}
            data-testid="skill-goal-start"
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-cdc-primary px-5 text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ArrowRight className="h-4 w-4" aria-hidden="true" />}
            {t('goal.start')}
          </button>
        </div>
      </form>

      {busy && (
        <div className="mt-5 flex items-start gap-3 rounded-xl border border-cdc-border bg-cdc-surface p-4" role="status" aria-live="polite" data-testid="skill-goal-preparing">
          <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-cdc-primary-ink" aria-hidden="true" />
          <div>
            <p className="text-sm font-bold text-cdc-ink">{t('goal.preparing')}</p>
            <p className="mt-0.5 text-xs text-cdc-muted">{t('goal.preparingHint')}</p>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700" data-testid="skill-goal-error">{error}</p>}

      {/* The professions the market asks for (hidden until the market-intelligence list has published ones). */}
      <div className="mt-6"><MarketProfessionsSlot onPick={onPickProfession} disabled={busy} /></div>

      <div className="mt-6">
        <SkipDiagnosticLink onSkip={onSkip} disabled={busy} />
      </div>
      {englishNote && <p className="mt-6 text-xs text-cdc-muted">{t('englishNote')}</p>}
    </div>
  );
}
