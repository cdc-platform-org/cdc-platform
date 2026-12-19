// /tools/qr-generator - the LEGO QR generator as a public tool for any signed-in user: 5 free codes per account, then 29 GEL / month or 249 GEL / year (services/qrBillingService.ts). It is the same component as the
// admin page (components/admin/qr-generator/QrGeneratorView.tsx, variant "public"): link, photo, document or video (uploads go through the per-user rate limited, byte-checked
// /api/qr-uploads endpoint, 30 per hour), the AIA emblem is off unless the user switches it on. Everything is drawn in the browser; the backend is asked only about billing.
// A visitor who is not signed in sees the tool's description and a sign-in / free registration button instead of the generator.
// The plan's limits chip next to the price comes from QR_UPLOAD_TIERS (qrBillingService.ts, kept equal to Backend services/qrUploads/qrLimits.ts).
import { GetStaticProps } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { QrCode } from 'lucide-react';
import { useAuth } from '../../src/context/AuthContext';
import SEOHead from '../../src/components/seo/SEOHead';
import { ogImagePath } from '../../src/utils/seo';
import ToolVideoSection from '../../src/components/tools/ToolVideoSection';
import ToolErrorBoundary from '../../src/components/common/ToolErrorBoundary';
import AdminOnlyToolGate from '../../src/components/tools/AdminOnlyToolGate';
import ToolShell, { ToolChip, ToolPageHeader } from '../../src/components/tools/ToolShell';
import QrGeneratorView from '../../src/components/admin/qr-generator/QrGeneratorView';
import { QR_PLAN_DAILY_LIMIT, QR_UPLOAD_TIERS } from '../../src/services/qrBillingService';

const P = QR_UPLOAD_TIERS.plan;
const F = QR_UPLOAD_TIERS.free;

const COPY = {
  ka: {
    title: 'LEGO QR გენერატორი',
    subtitle: 'შექმენი წვრილი LEGO სტილის QR კოდი ნებისმიერი ბმულისთვის, ფაილისთვის ან ფოტოებიდან აწყობილი PDF-ისთვის და გადმოწერე PNG ან SVG ფორმატში.',
    free: 'პირველი 5 უვადო QR კოდი უფასოა',
    plans: '29 ₾ / თვე • 249 ₾ / წელი',
    limits: `დღეში ${QR_PLAN_DAILY_LIMIT} კოდი • ფოტო ${P.maxMb.image} MB • დოკუმენტი ${P.maxMb.document} MB • ვიდეო ${P.maxMb.video} MB • ${P.pdfImages.maxImages} ფოტო ერთ PDF-ში • ${P.storageMb} MB საცავი • ${P.trafficGb} GB ტრაფიკი თვეში`,
    members: 'რეგისტრირებული მომხმარებლებისთვის',
    loginTitle: 'QR კოდის შესაქმნელად შედი ანგარიშში',
    loginBody: `ყველა ახალ ანგარიშს აქვს 5 უფასო უვადო QR კოდი, ფოტოს ან დოკუმენტის ატვირთვა ${F.maxMb.document} MB-მდე (ჯამში ${F.storageMb} MB) და ${F.pdfImages.maxImages}-მდე ფოტოს PDF-ად გაერთიანება. შემდეგ: 29 ₾ / თვე (დღეში ${QR_PLAN_DAILY_LIMIT} კოდამდე, ვიდეო ${P.maxMb.video} MB-მდე) ან 249 ₾ / წელი.`,
    login: 'შესვლა / უფასო რეგისტრაცია QR კოდის შესაქმნელად',
  },
  en: {
    title: 'LEGO QR Generator',
    subtitle: 'Create a micro-LEGO style QR code for any link, file or a PDF made from your photos, and download it as PNG or SVG.',
    free: 'Your first 5 lifetime QR codes are free',
    plans: '29 GEL / month • 249 GEL / year',
    limits: `${QR_PLAN_DAILY_LIMIT} codes a day • photo ${P.maxMb.image} MB • document ${P.maxMb.document} MB • video ${P.maxMb.video} MB • ${P.pdfImages.maxImages} photos per PDF • ${P.storageMb} MB storage • ${P.trafficGb} GB traffic a month`,
    members: 'For registered users',
    loginTitle: 'Sign in to create a QR code',
    loginBody: `Every new account gets 5 free lifetime QR codes, photo or document uploads up to ${F.maxMb.document} MB (${F.storageMb} MB in total) and PDFs of up to ${F.pdfImages.maxImages} photos. After that: 29 GEL / month (up to ${QR_PLAN_DAILY_LIMIT} codes a day, video up to ${P.maxMb.video} MB) or 249 GEL / year.`,
    login: 'Sign in / free registration to create a QR code',
  },
} as const;

export default function QrGeneratorToolPage() {
  const router = useRouter();
  const { isAuthenticated, loading } = useAuth();
  const c = COPY[router.locale === 'ka' ? 'ka' : 'en'];
  const loginHref = `/auth/login?redirect=${encodeURIComponent(router.asPath)}`;

  return (
    <>
      <SEOHead title={c.title} description={c.subtitle} ogImage={ogImagePath('/api/og/page/qr-generator', router.locale)} ogImageWidth={1200} ogImageHeight={630} />
      <ToolErrorBoundary>
        <AdminOnlyToolGate slug="qr-generator">
          <ToolShell>
            <ToolPageHeader icon={QrCode} accent="cyan" title={c.title} subtitle={c.subtitle} chips={<><ToolChip tone="success">{c.free}</ToolChip><ToolChip tone="brand">{c.plans}</ToolChip><span data-testid="qr-plan-limits-chip"><ToolChip tone="neutral">{c.limits}</ToolChip></span><ToolChip tone="brand">{c.members}</ToolChip></>} />
            {loading ? (
              <p className="text-sm text-cdc-muted" role="status">…</p>
            ) : isAuthenticated ? (
              <QrGeneratorView variant="public" />
            ) : (
              <div className="rounded-2xl border border-cdc-border bg-cdc-surface p-6 text-center" data-testid="qr-login-gate">
                <h2 className="text-lg font-extrabold text-cdc-ink">{c.loginTitle}</h2>
                <p className="mt-1 text-sm text-cdc-muted">{c.loginBody}</p>
                <Link href={loginHref} className="vip-btn-primary mt-4 inline-block no-underline" data-testid="qr-login-cta">{c.login}</Link>
              </div>
            )}
            <ToolVideoSection toolKey="qr-generator" />
          </ToolShell>
        </AdminOnlyToolGate>
      </ToolErrorBoundary>
    </>
  );
}

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common'])) },
});
