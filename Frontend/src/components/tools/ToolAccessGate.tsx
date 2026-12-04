/**
 * <ToolAccessGate toolKey="..."> — universal onboarding for an ecosystem tool (Backend config/ecosystemTools.ts).
 *   - Signed-out visitor: the tool's landing (the `landing` render prop). Its main buttons call `start`, which
 *     opens the sign-in / Google modal (AuthModal); "register" there goes to /auth/register and comes back here.
 *   - Right after sign-in / sign-up: if the tool's automatic trial is on and this account never used it, the trial
 *     starts by itself (POST /api/tool-access/:toolKey/trial) and the user lands in the studio.
 *   - Trial or access over (expired / revoked): new generations are blocked with a clear message and a way to buy,
 *     while `history` (earlier files) stays usable.
 *   - Everything else (paid, course, admin grant, paywall, the countdown banner) is DigitalToolAccessGate's job.
 * The Backend is what enforces access (requireDigitalToolAccess); this only decides what to render.
 * Copy: public/locales/<lang>/toolAccess.json (pages must load the 'toolAccess' namespace).
 */
import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { Clock3, Loader2, ShieldOff, Sparkles } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAuthModal } from '../../context/AuthModalContext';
import DigitalToolAccessGate from './DigitalToolAccessGate';
import { getMyToolAccess, startToolTrial, type MyToolAccess } from '../../services/toolAccessService';

interface Props {
  toolKey: string;
  /** What a signed-out visitor sees; `start` opens sign-in and then starts the free trial. */
  landing: (start: () => void) => ReactNode;
  /** The tool itself. */
  children: ReactNode;
  /** Earlier results that stay available after the access has ended (e.g. the DXF file history). */
  history?: ReactNode;
  /** Passed to DigitalToolAccessGate: the page draws its own header/footer. */
  bare?: boolean;
}

type Phase = 'loading' | 'starting' | 'ready' | 'ended' | 'error';

export default function ToolAccessGate({ toolKey, landing, children, history, bare }: Props) {
  const { t } = useTranslation('toolAccess');
  const router = useRouter();
  const { user, isAuthenticated, loading } = useAuth();
  const { openAuthModal } = useAuthModal();
  const [phase, setPhase] = useState<Phase>('loading');
  const [state, setState] = useState<MyToolAccess | null>(null);
  const [showPaywall, setShowPaywall] = useState(false);
  const [trialNote, setTrialNote] = useState<string | null>(null);
  // One automatic start per page view: a failed start (network limit ...) falls through to the paywall, no loop.
  const triedStart = useRef(false);
  // Same rule as ProtectedRoute: accounts awaiting approval or rejected do not get the tool.
  const signedIn = isAuthenticated && user?.status !== 'PENDING_APPROVAL' && user?.status !== 'REJECTED';

  const load = useCallback(async () => {
    setPhase('loading');
    try {
      let current = await getMyToolAccess(toolKey);
      if (!current.allowed && current.canStartTrial && !triedStart.current) {
        triedStart.current = true;
        setPhase('starting');
        try {
          await startToolTrial(toolKey);
          setTrialNote(t('trialStarted', { days: current.trialDays }));
        } catch {
          // Abuse guard or a race: the paywall below explains what is possible.
        }
        current = await getMyToolAccess(toolKey);
      }
      setState(current);
      const status = current.ecosystem?.status;
      setPhase(!current.allowed && (status === 'expired' || status === 'revoked') ? 'ended' : 'ready');
    } catch {
      setPhase('error');
    }
  }, [toolKey, t]);

  useEffect(() => {
    if (loading || !signedIn) return;
    void load();
  }, [loading, signedIn, load]);

  const start = useCallback(() => {
    openAuthModal({
      message: t('signInToStart'),
      redirectPath: router.asPath,
      // Signing in re-renders this gate as signed in; the effect above then starts the trial.
      onSuccess: () => undefined,
    });
  }, [openAuthModal, router.asPath, t]);

  if (loading) return <Spinner label={t('checking')} />;
  if (!signedIn) return <>{landing(start)}</>;
  if (phase === 'loading' || phase === 'starting') return <Spinner label={phase === 'starting' ? t('starting') : t('checking')} />;
  if (phase === 'error') {
    return (
      <div role="alert" className="mx-auto my-16 max-w-md rounded-3xl border border-cdc-border bg-cdc-surface p-8 text-center">
        <p className="text-sm text-cdc-muted">{t('error')}</p>
        <button type="button" onClick={() => void load()} className="mt-4 rounded-full bg-cdc-primary px-5 py-2 text-sm font-bold text-white hover:opacity-90">{t('retry')}</button>
      </div>
    );
  }

  if (phase === 'ended' && !showPaywall && state) {
    const revoked = state.ecosystem?.status === 'revoked';
    const Icon = revoked ? ShieldOff : Clock3;
    return (
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-10 sm:px-6" data-testid="tool-access-ended">
        <section className="rounded-3xl border border-amber-200 bg-amber-50 p-6 dark:border-amber-900 dark:bg-amber-950/30 sm:p-8">
          <Icon className="h-8 w-8 text-amber-600" aria-hidden />
          <h1 className="mt-3 text-xl font-black text-slate-900 dark:text-white">{revoked ? t('revokedTitle') : t('expiredTitle')}</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-700 dark:text-slate-300">{revoked ? t('revokedBody') : t('expiredBody')}</p>
          {!revoked && (
            <button type="button" onClick={() => setShowPaywall(true)} className="mt-5 inline-flex items-center gap-2 rounded-full bg-cdc-primary px-6 py-3 text-sm font-bold text-white shadow-lg shadow-cdc-primary/25 hover:opacity-90" data-testid="tool-access-buy">
              <Sparkles className="h-4 w-4" aria-hidden />{t('getAccess')}
            </button>
          )}
        </section>
        {history}
      </div>
    );
  }

  return (
    <>
      {trialNote && (
        <p role="status" className="mx-auto mt-4 max-w-6xl px-4 text-sm font-semibold text-emerald-700 dark:text-emerald-300 sm:px-6" data-testid="tool-trial-started">{trialNote}</p>
      )}
      <DigitalToolAccessGate toolKey={toolKey} bare={bare}>{children}</DigitalToolAccessGate>
    </>
  );
}

function Spinner({ label }: { label: string }) {
  return (
    <p role="status" className="flex min-h-[50vh] items-center justify-center gap-2 text-sm text-cdc-muted">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />{label}
    </p>
  );
}
