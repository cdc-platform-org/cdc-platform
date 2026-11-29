// "(6 credits)" shown on a button that spends AI credits. Rendered only for holders of the paid pass
// (`metered`), because everyone else does not spend credits on that action.
import { useTranslation } from 'next-i18next';
import { CREDIT_COSTS, type CreditAction } from './aiCreditCosts';

export default function CreditCost({ action, metered = true, className = 'ml-1 text-[0.85em] font-normal opacity-80' }: { action: CreditAction; metered?: boolean; className?: string }) {
  const { t } = useTranslation('aiCredits');
  if (!metered) return null;
  const count = CREDIT_COSTS[action];
  return <span className={className}>{t(count === 1 ? 'costOne' : 'costMany', { count })}</span>;
}
