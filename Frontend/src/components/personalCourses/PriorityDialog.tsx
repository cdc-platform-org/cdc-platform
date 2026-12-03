/**
 * "Lego Aia" - what Aia offers when a priority change cannot happen as asked:
 *   FOCUS_OCCUPIED -> finish the current course first / switch to this one (the current one keeps all its progress) / 30-day pass;
 *   NEEDS_MONTHLY  -> the 30-day pass (the only way to learn courses in parallel).
 * The learner decides; "switch" resends the same change with swap=true. Nothing is ever deleted by switching.
 */
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { Offers, Priority } from '../../services/personalCourseService';
import { CARD_CLASS } from '../dashboard/home/dashboardShared';

export interface PriorityConflict {
  courseId: string;
  target: Priority;
  code: 'FOCUS_OCCUPIED' | 'NEEDS_MONTHLY';
  currentFocusTitle: string | null;
  offers: Offers;
}

interface Props {
  conflict: PriorityConflict;
  busy: boolean;
  onSwap: () => void;
  onClose: () => void;
}

export default function PriorityDialog({ conflict, busy, onSwap, onClose }: Props) {
  const { t } = useTranslation('personalCourses');
  useEscapeToClose(true, onClose);
  const occupied = conflict.code === 'FOCUS_OCCUPIED';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="presentation" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="priority-dialog-title" className={`${CARD_CLASS} w-full max-w-md p-5`} onClick={(e) => e.stopPropagation()}>
        <h2 id="priority-dialog-title" className="text-lg font-extrabold text-cdc-ink">
          {occupied ? t('occupied.title') : t('errors.NEEDS_MONTHLY')}
        </h2>
        {occupied && conflict.currentFocusTitle && <p className="mt-1 text-sm text-cdc-muted">{t('occupied.body', { title: conflict.currentFocusTitle })}</p>}
        <div className="mt-4 flex flex-col gap-2">
          {occupied && (
            <>
              <button type="button" onClick={onClose} className="vip-btn-secondary cursor-pointer">
                {t('occupied.finish')}
              </button>
              <button type="button" onClick={onSwap} disabled={busy} className="vip-btn-primary cursor-pointer disabled:opacity-60">
                {t('occupied.swap')}
              </button>
              <p className="text-xs text-cdc-muted">{t('occupied.swapHint')}</p>
            </>
          )}
          <Link href="/contact" className="vip-btn-secondary text-center no-underline">
            {t('occupied.upgrade', { price: conflict.offers.monthlyGel })}
          </Link>
          <p className="text-xs text-cdc-muted">{t('plan.upgradeNote')}</p>
          {!occupied && (
            <button type="button" onClick={onClose} className="vip-btn-secondary cursor-pointer">
              {t('close')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
