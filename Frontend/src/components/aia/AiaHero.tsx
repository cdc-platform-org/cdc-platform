// Above the fold of the Aia site: the headline, the goal field and the one call to action. The flow shown is
// goal -> free 3-minute diagnostic (/skill-test, public, no sign-up) -> personal Lego syllabus (/dashboard/my-learning).
// The goal is kept in sessionStorage (utils/aiaGoal.ts) and prefills the screening dialog of the syllabus later.
// Right under the goal field sits the "not sure what to learn?" block (market/MarketProfessions.tsx): a tap on a profession explains it in plain words,
// and "Learn this profession" puts its name into the goal and starts the same flow as the button above.
// A signed-in visitor gets "Open my syllabus" instead, because they have usually done the first two steps.
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useAiaText } from '../../hooks/useAiaText';
import { ArrowRight, Blocks, ClipboardCheck, Target } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { saveAiaGoal } from '../../utils/aiaGoal';
import MarketProfessions from '../market/MarketProfessions';

export default function AiaHero() {
  const t = useAiaText();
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

  // Same as the button, but the goal comes from the chosen profession instead of the field.
  const pickProfession = (name: string) => {
    setGoal(name);
    saveAiaGoal(name);
    router.push(isAuthenticated ? '/dashboard/my-learning?new=1' : '/skill-test');
  };

  return (
    // Everything the visitor has to read first sits in one clear card: the code rain of the page background (AiaShell) used to run straight
    // through the headline, the subtitle and the goal field and made them hard to read. The rain stays visible around the card.
    <section className="relative px-4 pb-10 pt-8 sm:px-6 sm:pt-10">
      <div className="mx-auto max-w-4xl rounded-3xl border border-cdc-border bg-cdc-surface/95 px-5 pb-8 pt-8 text-center shadow-xl backdrop-blur-md sm:px-10 sm:pb-10 sm:pt-10" data-testid="aia-hero-card">
        <p className="mx-auto inline-flex items-center gap-2 rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-xs font-bold text-violet-700 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-200">{t('hero.badge')}</p>
        <h1 className="mt-5 text-3xl font-black leading-tight tracking-tight sm:text-5xl" data-testid="aia-headline">{t('hero.title')}</h1>
        <p className="mx-auto mt-4 max-w-2xl text-base text-cdc-muted sm:text-lg">{t('hero.subtitle')}</p>

        <form onSubmit={go} className="mx-auto mt-8 max-w-xl text-left">
          <label htmlFor="aia-goal" className="block text-sm font-bold">{t('hero.goalLabel')}</label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input id="aia-goal" value={goal} onChange={(e) => setGoal(e.target.value)} maxLength={300} placeholder={t('hero.goalPlaceholder')} data-testid="aia-goal"
              className="min-h-[48px] flex-1 rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-violet-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-400" />
            <button type="submit" data-testid="aia-cta" className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 text-sm font-bold text-white hover:bg-violet-700">
              {isAuthenticated ? t('hero.ctaSignedIn') : t('hero.cta')}<ArrowRight className="h-4 w-4" aria-hidden />
            </button>
          </div>
          {isAuthenticated && (
            // A signed-in learner can start one more course next to the ones they already have: nothing of the earlier courses is touched.
            <Link href="/dashboard/my-learning?new=1" data-testid="aia-new-course" className="mt-3 inline-flex min-h-[44px] items-center justify-center rounded-xl border-2 border-violet-300 px-4 text-sm font-bold text-violet-700 no-underline hover:bg-violet-50 dark:border-violet-700 dark:text-violet-200 dark:hover:bg-violet-950/40">{t('hero.ctaNewCourse')}</Link>
          )}
          <p className="mt-2 text-xs text-cdc-muted">{t('hero.note')}</p>
        </form>

        <MarketProfessions onPick={pickProfession} className="mt-8 rounded-2xl border border-cdc-border bg-cdc-bg/60 p-4 text-left sm:p-5" />

        <ol className="mx-auto mt-8 flex max-w-2xl flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-center" aria-label={t('steps.title')}>
          {flow.map((item, i) => {
            const Icon = item.icon;
            return (
              // Sharper than the card around them: a violet border and tint, and a solid icon tile, so the three steps stand out on the white.
              <li key={item.label} className="flex flex-1 items-center gap-2.5 rounded-xl border-2 border-violet-300 bg-violet-50 px-3 py-2.5 text-left text-sm font-bold text-slate-900 shadow-sm dark:border-violet-700 dark:bg-violet-950/40 dark:text-slate-100">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-600 text-white"><Icon className="h-4 w-4" aria-hidden /></span>
                <span><span className="mr-1 text-violet-700 dark:text-violet-300">{i + 1}.</span>{item.label}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
