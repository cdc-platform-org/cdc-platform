// One line shown BEFORE an AI action runs: what it costs and which balance pays for it ("5 credits: 3 monthly +
// 2 extra"), or that the balance is short. Shown only to holders of the paid pass, who are the ones charged.
import { useTranslation } from 'next-i18next';
import { Info } from 'lucide-react';
import type { CreditStatus } from '../../services/aiCreditsService';
import { CREDIT_COSTS, type CreditAction } from './aiCreditCosts';
import { previewSpend } from './creditSpend';

export default function ActionCostNote({ action, status, className = '' }: { action: CreditAction; status: CreditStatus | null; className?: string }) {
  const { t } = useTranslation('aiCredits');
  const cost = CREDIT_COSTS[action];
  const spend = previewSpend(status, cost);
  if (!spend) return null;
  const text = !spend.enough
    ? t('actionCostShort', { count: cost })
    : t('actionCost', { count: cost, monthly: spend.fromMonthly, extra: spend.fromExtra });
  return (
    <p className={`inline-flex items-start gap-1.5 text-xs ${spend.enough ? 'text-cdc-muted' : 'font-semibold text-amber-700 dark:text-amber-400'} ${className}`} data-testid={`action-cost-${action}`}>
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />{text}
    </p>
  );
}
