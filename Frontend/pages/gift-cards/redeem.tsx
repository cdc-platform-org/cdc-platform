// /gift-cards/redeem?code=GIFT-… — the page the gift email links to: the
// recipient sees the card, the balance and the expiry, then goes spending it.
// The same checker also lives on the "Have a card?" tab of /gift-cards.
import { useRouter } from 'next/router';
import type { GetStaticProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import SiteHeader from '../../src/components/layout/SiteHeader';
import SiteFooter from '../../src/components/layout/SiteFooter';
import SEOHead from '../../src/components/seo/SEOHead';
import GiftCardBalanceChecker from '../../src/components/giftCards/GiftCardBalanceChecker';

export default function RedeemGiftCardPage() {
  const router = useRouter();
  const { t } = useTranslation('giftCards');
  const code = typeof router.query.code === 'string' ? router.query.code : undefined;

  return (
    <>
      <SEOHead title={t('seoTitle')} description={t('redeem.subtitle')} canonicalPath="/gift-cards/redeem" noIndex />
      <SiteHeader />
      <main className="min-h-screen bg-gradient-to-b from-indigo-50 via-white to-white dark:from-[#0b0f19] dark:via-[#0b0f19] dark:to-[#0b0f19]">
        <div className="px-4 py-10 sm:py-14">
          <GiftCardBalanceChecker initialCode={router.isReady ? code : undefined} />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['giftCards'])) },
});
