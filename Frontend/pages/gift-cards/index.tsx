// Public gift card page: buy a card (amount, design, live preview, delivery,
// BOG payment) or, on the second tab, check a card's balance and go spend it.
// The form and the balance checker live in src/components/giftCards/; texts
// are in public/locales/<lang>/giftCards.json. `/gift-cards/redeem` (the page
// gift emails link to) and `/dashboard/gift-cards` (the buyer's cards) are
// separate pages.
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import type { GetStaticProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { Gift, Mail, Sparkles, Wallet, Search } from 'lucide-react';
import SiteHeader from '../../src/components/layout/SiteHeader';
import SiteFooter from '../../src/components/layout/SiteFooter';
import SEOHead from '../../src/components/seo/SEOHead';
import GiftCardBuyForm from '../../src/components/giftCards/GiftCardBuyForm';
import GiftCardBalanceChecker from '../../src/components/giftCards/GiftCardBalanceChecker';
import { useAuth } from '../../src/context/AuthContext';

type Tab = 'buy' | 'redeem';

export default function GiftCardsPage() {
  const router = useRouter();
  const { t } = useTranslation('giftCards');
  const { isAuthenticated } = useAuth();
  const [tab, setTab] = useState<Tab>('buy');
  const code = typeof router.query.code === 'string' ? router.query.code : undefined;

  // ?tab=redeem or ?code=GIFT-… opens the balance tab straight away.
  useEffect(() => {
    if (!router.isReady) return;
    if (router.query.tab === 'redeem' || typeof router.query.code === 'string') setTab('redeem');
  }, [router.isReady, router.query.tab, router.query.code]);

  const switchTab = useCallback(
    (next: Tab) => {
      setTab(next);
      // Keep the URL shareable ("…/gift-cards?tab=redeem") without a page reload.
      const { tab: _drop, ...rest } = router.query;
      router.replace({ pathname: router.pathname, query: next === 'redeem' ? { ...rest, tab: 'redeem' } : rest }, undefined, { shallow: true, scroll: false });
    },
    [router]
  );

  const steps = [
    { icon: Sparkles, title: t('how.step1Title'), desc: t('how.step1Desc') },
    { icon: Mail, title: t('how.step2Title'), desc: t('how.step2Desc') },
    { icon: Wallet, title: t('how.step3Title'), desc: t('how.step3Desc') },
  ];
  const perks = [t('perks.validity'), t('perks.balance'), t('perks.allProducts'), t('perks.printable')];

  return (
    <>
      <SEOHead title={t('seoTitle')} description={t('seoDesc')} canonicalPath="/gift-cards" />
      <SiteHeader />
      <main className="min-h-screen bg-gradient-to-b from-indigo-50 via-white to-white dark:from-[#0b0f19] dark:via-[#0b0f19] dark:to-[#0b0f19]">
        <section className="mx-auto max-w-6xl px-4 pb-6 pt-10 text-center sm:pt-14">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
            <Gift className="h-3.5 w-3.5" aria-hidden="true" /> {t('badge')}
          </span>
          <h1 className="mt-4 text-3xl font-black tracking-tight text-slate-900 dark:text-white sm:text-5xl">{t('title')}</h1>
          <p className="mx-auto mt-3 max-w-2xl text-sm text-slate-600 dark:text-slate-400 sm:text-base">{t('subtitle')}</p>
          <ul className="mt-5 flex flex-wrap justify-center gap-2">
            {perks.map((perk) => (
              <li key={perk} className="rounded-full border border-slate-200 bg-white/70 px-3 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300">
                ✓ {perk}
              </li>
            ))}
          </ul>

          <div role="tablist" aria-label={t('tabs.label')} className="mx-auto mt-8 inline-flex max-w-full flex-wrap justify-center gap-1 rounded-2xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
            {(['buy', 'redeem'] as const).map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`gift-tab-${id}`}
                aria-selected={tab === id}
                aria-controls={`gift-panel-${id}`}
                onClick={() => switchTab(id)}
                className={`flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold transition ${
                  tab === id ? 'bg-indigo-600 text-white shadow' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5'
                }`}
              >
                {id === 'redeem' && <Search className="h-4 w-4" aria-hidden="true" />}
                {t(`tabs.${id}`)}
              </button>
            ))}
          </div>
        </section>

        {/* Both panels stay mounted so the buy form keeps what was typed when switching tabs. */}
        <section id="gift-panel-buy" role="tabpanel" aria-labelledby="gift-tab-buy" hidden={tab !== 'buy'} className="mx-auto max-w-6xl px-4 pb-12">
          <GiftCardBuyForm />
        </section>
        <section id="gift-panel-redeem" role="tabpanel" aria-labelledby="gift-tab-redeem" hidden={tab !== 'redeem'} className="mx-auto max-w-6xl px-4 pb-12">
          <GiftCardBalanceChecker initialCode={code} onBuyClick={() => switchTab('buy')} />
        </section>

        <section className="mx-auto max-w-6xl px-4 pb-14">
          <h2 className="text-center text-xl font-black text-slate-900 dark:text-white sm:text-2xl">{t('how.title')}</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {steps.map(({ icon: Icon, title, desc }, i) => (
              <div key={title} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/60">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <p className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
                  {i + 1}. {title}
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{desc}</p>
              </div>
            ))}
          </div>
          {isAuthenticated && (
            <p className="mt-8 text-center text-sm">
              <Link href="/dashboard/gift-cards" className="font-bold text-indigo-600 hover:underline">
                {t('redeem.myCards')}
              </Link>
            </p>
          )}
        </section>
      </main>
      <SiteFooter />
    </>
  );
}

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['giftCards'])) },
});
