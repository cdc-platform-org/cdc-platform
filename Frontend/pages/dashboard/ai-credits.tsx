// AI credits usage page (like a "Usage" settings page): this period's allowance, when it renews, what each
// AI action costs, and the one-time top-up packs. The only place where extra credits are bought; meters and
// the one-time offer link here. Data: services/aiCreditsService.ts; prices mirror Backend creditCosts.ts.
import { GetServerSideProps } from 'next';
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { Loader2 } from 'lucide-react';
import ProtectedRoute from '../../src/components/auth/ProtectedRoute';
import SiteHeader from '../../src/components/layout/SiteHeader';
import SiteFooter from '../../src/components/layout/SiteFooter';
import BackButton from '../../src/components/common/BackButton';
import SEOHead from '../../src/components/seo/SEOHead';
import CreditMeter from '../../src/components/aiCredits/CreditMeter';
import TopupPacks from '../../src/components/aiCredits/TopupPacks';
import { useAiCredits } from '../../src/components/aiCredits/useAiCredits';
import { CREDIT_COSTS, type CreditAction } from '../../src/components/aiCredits/aiCreditCosts';

// The rows of the price table; mentor.escalation is shown as the full gpt-4o answer (1 + 3 credits).
// `label` is a key under "actions" in aiCredits.json (action keys contain dots, which i18next would nest).
const PRICE_ROWS: Array<{ key: CreditAction; label: string; credits: number }> = [
  { key: 'mentor.message', label: 'mentorMessage', credits: CREDIT_COSTS['mentor.message'] },
  { key: 'mentor.escalation', label: 'mentorStrong', credits: CREDIT_COSTS['mentor.message'] + CREDIT_COSTS['mentor.escalation'] },
  { key: 'educator.essay-generate', label: 'essayGenerate', credits: CREDIT_COSTS['educator.essay-generate'] },
  { key: 'educator.essay-grade', label: 'essayGrade', credits: CREDIT_COSTS['educator.essay-grade'] },
  { key: 'cnc-dxf.vector', label: 'dxfGenerate', credits: CREDIT_COSTS['cnc-dxf.vector'] },
  { key: 'cnc-dxf.ai-portrait', label: 'dxfGenerateAi', credits: CREDIT_COSTS['cnc-dxf.ai-portrait'] },
];

function UsageContent() {
  const { t } = useTranslation('aiCredits');
  const credits = useAiCredits();
  const status = credits.status;

  return (
    <>
      <SEOHead title={t('pageTitle')} description={t('pageSubtitle')} noIndex />
      <SiteHeader />
      <main className="min-h-screen bg-cdc-bg px-4 py-8">
        <div className="mx-auto max-w-3xl">
          <BackButton />
          <h1 className="mt-4 text-2xl font-bold text-cdc-ink">{t('pageTitle')}</h1>
          <p className="mt-1 text-sm text-cdc-muted">{t('pageSubtitle')}</p>

          <section className="mt-6">
            {!status ? (
              <Loader2 className="h-5 w-5 animate-spin text-cdc-muted" aria-hidden />
            ) : status.metered ? (
              <CreditMeter status={status} hideUsageLink />
            ) : (
              <div className="rounded-xl border border-cdc-border bg-cdc-surface p-4 text-sm text-cdc-muted">
                {t('noPass')} <Link href="/dashboard/ai-tools" className="font-semibold text-cdc-primary hover:underline">{t('noPassLink')}</Link>
              </div>
            )}
          </section>

          {status?.metered && (
            <section className="mt-8">
              <h2 className="text-lg font-semibold text-cdc-ink">{t('topupTitle')}</h2>
              <p className="mb-3 mt-1 text-sm text-cdc-muted">{t('topupNote')}</p>
              <TopupPacks />
            </section>
          )}

          <section className="mt-8">
            <h2 className="text-lg font-semibold text-cdc-ink">{t('costsTitle')}</h2>
            <div className="mt-3 overflow-hidden rounded-xl border border-cdc-border bg-cdc-surface">
              <table className="w-full text-sm">
                <tbody>
                  {PRICE_ROWS.map((row) => (
                    <tr key={row.key} className="border-b border-cdc-border last:border-0">
                      <td className="px-4 py-2.5 text-cdc-ink">{t(`actions.${row.label}`)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold text-cdc-ink">{t(row.credits === 1 ? 'costOne' : 'costMany', { count: row.credits })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-cdc-muted">{t('costsNote')}</p>
          </section>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

export default function AiCreditsUsagePage() {
  return (
    <ProtectedRoute>
      <UsageContent />
    </ProtectedRoute>
  );
}

export const getServerSideProps: GetServerSideProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'aiCredits'])) },
});
