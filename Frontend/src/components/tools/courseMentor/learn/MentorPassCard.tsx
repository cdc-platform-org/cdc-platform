/**
 * The student's AI Mentor pass: two plans (BASIC 7 GEL / MENTOR 29 GEL per learner, 30 days, no auto-charge), an optional promo / gift code,
 * and the current pass with its end date and renew / upgrade buttons. Shown on the course page (learn/[courseId].tsx) when the
 * student has no seat, and in compact form above the lessons while a pass runs. Prices come from the server (GET /learn/pass);
 * checkout re-prices everything (Backend routes/payments/mentorPassCheckout.ts). In a teacher's free group (seat source FREE_GROUP) the
 * student already learns at BASIC for free: the card only offers the MENTOR upgrade; with an unconfirmed e-mail it asks to confirm it first.
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { Check, CreditCard, Crown, Loader2, Sparkles, Ticket } from 'lucide-react';
import { apiErrorMessage } from '../../../../services/courseMentorService';
import { resendVerificationEmail } from '../../../../services/authService';
import { checkoutMentorPass, formatGel, getMentorPass, MentorPassInfo, MentorPassTier, MentorSeat } from '../../../../services/mentorPassService';

interface Props {
  seat: MentorSeat | null;
  /** Free group, e-mail not confirmed: confirming it gives the free BASIC seat (Backend seats/freeGroupSeat.ts). */
  needsEmail?: boolean;
  /** A 100% promo granted the pass at once: reload the course. */
  onGranted: () => void;
}

const TIERS: MentorPassTier[] = ['BASIC', 'MENTOR'];

export default function MentorPassCard({ seat, needsEmail = false, onGranted }: Props) {
  const { t } = useTranslation('courseMentor');
  const { locale } = useRouter();
  const [info, setInfo] = useState<MentorPassInfo | null>(null);
  const [promo, setPromo] = useState('');
  const [busy, setBusy] = useState<MentorPassTier | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(!seat);
  const [mail, setMail] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');

  useEffect(() => {
    getMentorPass().then(setInfo).catch((err) => setError(apiErrorMessage(err, t('errors.load'))));
  }, [t]);

  // A school / pilot / AI-led course covers the student: nothing to buy here. A free group still offers the MENTOR upgrade.
  if (seat && seat.source !== 'PASS' && seat.source !== 'FREE_GROUP') return null;
  const freeGroup = seat?.source === 'FREE_GROUP';
  const tiers: MentorPassTier[] = freeGroup ? ['MENTOR'] : TIERS;

  const resend = async () => {
    setMail('sending');
    try {
      await resendVerificationEmail();
      setMail('sent');
    } catch {
      setMail('error');
    }
  };

  const buy = async (tier: MentorPassTier) => {
    setBusy(tier);
    setError(null);
    try {
      const result = await checkoutMentorPass(tier, locale ?? 'ka', promo.trim() || undefined);
      if (result.redirectUrl) {
        window.location.assign(result.redirectUrl);
        return;
      }
      setBusy(null);
      onGranted();
    } catch (err) {
      setError(apiErrorMessage(err, t('errors.generic')));
      setBusy(null);
    }
  };

  const endsOn = seat?.expiresAt ? new Date(seat.expiresAt).toLocaleDateString(locale ?? 'ka') : null;
  const daysLeft = seat?.expiresAt ? Math.max(0, Math.ceil((new Date(seat.expiresAt).getTime() - Date.now()) / 86_400_000)) : null;

  return (
    <section className="rounded-2xl border border-cdc-border bg-cdc-surface p-4 md:p-5 mb-4 min-w-0" aria-labelledby="mentor-pass-title">
      {seat ? (
        <div className="flex flex-wrap items-center gap-3">
          <p id="mentor-pass-title" className="flex-1 min-w-0 text-sm text-cdc-ink">
            <span className="font-extrabold">{freeGroup ? t('pass.freeGroup') : t(`pass.tier.${seat.tier}`)}</span>
            {endsOn && <> · {t('pass.activeUntil', { date: endsOn, days: daysLeft })}</>}
          </p>
          <button type="button" onClick={() => setOpen((v) => !v)}
            className="rounded-xl px-4 py-2 text-sm font-bold text-cdc-ink bg-cdc-surface border border-cdc-border cursor-pointer">
            {freeGroup ? t('pass.upgrade') : seat.tier === 'BASIC' ? t('pass.upgradeOrRenew') : t('pass.renew')}
          </button>
        </div>
      ) : (
        <>
          <h2 id="mentor-pass-title" className="text-lg font-extrabold text-cdc-ink">{t('pass.title')}</h2>
          <p className="text-sm text-cdc-muted mt-1">{t('pass.subtitle')}</p>
          {needsEmail && (
            <div role="status" className="mt-3 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
              <p className="font-semibold">{t('pass.verifyEmailForFree')}</p>
              <button type="button" onClick={resend} disabled={mail === 'sending' || mail === 'sent'}
                className="mt-2 rounded-lg border border-amber-400 bg-transparent px-3 py-1.5 text-xs font-bold text-amber-900 dark:text-amber-100 cursor-pointer disabled:opacity-60">
                {mail === 'sent' ? t('pass.emailSent') : mail === 'sending' ? t('pass.emailSending') : t('pass.resendEmail')}
              </button>
              {mail === 'error' && <p role="alert" className="mt-1 text-xs font-semibold text-red-600">{t('errors.generic')}</p>}
            </div>
          )}
        </>
      )}

      {open && (
        <div className="mt-4">
          <div className={`grid grid-cols-1 gap-3 ${tiers.length > 1 ? 'sm:grid-cols-2' : ''}`}>
            {tiers.map((tier) => {
              const features = t(`pass.features.${tier}`, { returnObjects: true, chat: info?.basic.chatPerDay ?? 3, grades: info?.basic.aiGradesPerMonth ?? 20 }) as unknown;
              const list = Array.isArray(features) ? (features as string[]) : [];
              const highlight = tier === 'MENTOR';
              return (
                <div key={tier} className={`rounded-xl border p-4 flex flex-col min-w-0 ${highlight ? 'border-cdc-primary bg-cdc-primary-soft' : 'border-cdc-border bg-cdc-bg'}`}>
                  <p className="inline-flex items-center gap-1.5 font-extrabold text-cdc-ink">
                    {highlight ? <Crown className="w-4 h-4 text-cdc-primary" aria-hidden /> : <Sparkles className="w-4 h-4 text-cdc-muted" aria-hidden />}
                    {t(`pass.tier.${tier}`)}
                  </p>
                  <p className="text-2xl font-extrabold text-cdc-ink mt-1">
                    {info ? formatGel(info.prices[tier]) : '…'}
                    <span className="text-sm font-semibold text-cdc-muted"> {t('pass.perLearner')}</span>
                  </p>
                  <ul className="mt-3 space-y-1.5 text-sm text-cdc-ink flex-1">
                    {list.map((f, i) => (
                      <li key={i} className="flex items-start gap-2"><Check className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" aria-hidden /><span className="min-w-0">{f}</span></li>
                    ))}
                  </ul>
                  <button type="button" onClick={() => buy(tier)} disabled={!!busy || !info}
                    className={`mt-4 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold border-none cursor-pointer disabled:opacity-60 ${highlight ? 'bg-cdc-primary text-white' : 'bg-cdc-surface text-cdc-ink border border-cdc-border'}`}>
                    {busy === tier ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <CreditCard className="w-4 h-4" aria-hidden />}
                    {busy === tier ? t('pass.redirecting') : seat?.tier === tier ? t('pass.renewThis') : t('pass.choose')}
                  </button>
                </div>
              );
            })}
          </div>
          <label className="mt-4 flex flex-col sm:flex-row sm:items-center gap-2 text-sm text-cdc-ink">
            <span className="inline-flex items-center gap-1.5 font-bold shrink-0"><Ticket className="w-4 h-4 text-cdc-muted" aria-hidden />{t('pass.promoLabel')}</span>
            <input value={promo} onChange={(e) => setPromo(e.target.value.toUpperCase())} maxLength={40} placeholder={t('pass.promoPlaceholder')}
              className="w-full sm:w-56 min-w-0 rounded-xl border border-cdc-border bg-cdc-bg px-3 py-2 text-sm text-cdc-ink uppercase tracking-wider" />
          </label>
          <p className="mt-2 text-xs text-cdc-muted">{t('pass.noAutoCharge')}</p>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-red-600">{error}</p>}
    </section>
  );
}
