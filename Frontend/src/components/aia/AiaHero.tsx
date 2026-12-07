// Above the fold of the Aia site: the headline, the goal field and the one call to action. The flow shown is
// goal -> free 3-minute diagnostic (/skill-test, public, no sign-up) -> personal Lego syllabus (/dashboard/my-learning).
// The goal is kept in sessionStorage (utils/aiaGoal.ts) and prefills the screening dialog of the syllabus later.
// A signed-in visitor gets "Open my syllabus" instead, because they have usually done the first two steps.
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { ArrowRight, Blocks, ClipboardCheck, Target } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { saveAiaGoal } from '../../utils/aiaGoal';

export default function AiaHero() {
  const { t } = useTranslation('aiaLanding');
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const [goal, setGoal] = useState('');
  const flow = [
    { icon: Target, label: t('hero.flow1') },
    { icon: ClipboardCheck, label: t('hero.flow2') },
    { icon: Blocks, label: t('hero.flow3') },
  ];

  const go = (e: FormEvent) => {
    e.preventDefault();
    saveAiaGoal(goal);
    router.push(isAuthenticated ? '/dashboard/my-learning?new=1' : '/skill-test');
  };

  return (
    // The gradient is translucent on purpose: the code rain of the page background (AiaShell) shows through it.
    <section className="relative overflow-hidden border-b border-cdc-border bg-gradient-to-b from-violet-50/60 via-transparent to-transparent dark:from-violet-950/20">
      <div className="mx-auto max-w-4xl px-4 pb-14 pt-10 text-center sm:px-6 sm:pt-12">
        <p className="mx-auto inline-flex items-center gap-2 rounded-full border border-violet-200 bg-white px-3 py-1 text-xs font-bold text-violet-700 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-200">{t('hero.badge')}</p>
        <h1 className="mt-5 text-3xl font-black leading-tight tracking-tight sm:text-5xl" data-testid="aia-headline">{t('hero.title')}</h1>
        <p className="mx-auto mt-4 max-w-2xl text-base text-cdc-muted sm:text-lg">{t('hero.subtitle')}</p>

        <form onSubmit={go} className="mx-auto mt-8 max-w-xl text-left">
          <label htmlFor="aia-goal" className="block text-sm font-bold">{t('hero.goalLabel')}</label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input id="aia-goal" value={goal} onChange={(e) => setGoal(e.target.value)} maxLength={300} placeholder={t('hero.goalPlaceholder')} data-testid="aia-goal"
              className="min-h-[48px] flex-1 rounded-xl border border-cdc-border bg-cdc-surface px-4 text-base text-cdc-ink placeholder:text-cdc-muted focus:outline-none focus:ring-2 focus:ring-violet-500" />
            <button type="submit" data-testid="aia-cta" className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 text-sm font-bold text-white hover:bg-violet-700">
              {isAuthenticated ? t('hero.ctaSignedIn') : t('hero.cta')}<ArrowRight className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <p className="mt-2 text-xs text-cdc-muted">{t('hero.note')}</p>
        </form>

        <ol className="mx-auto mt-8 flex max-w-2xl flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-center" aria-label={t('steps.title')}>
          {flow.map((item, i) => {
            const Icon = item.icon;
            return (
              <li key={item.label} className="flex flex-1 items-center gap-2 rounded-xl border border-cdc-border bg-cdc-surface px-3 py-2 text-left text-sm font-semibold">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-200"><Icon className="h-4 w-4" aria-hidden /></span>
                <span><span className="mr-1 text-cdc-muted">{i + 1}.</span>{item.label}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
