// /tools/qr-generator - the LEGO QR generator as a public tool for any signed-in user: 5 free codes per account, then 29 GEL / month or 249 GEL / year (services/qrBillingService.ts). It is the same component as the
// admin page (components/admin/qr-generator/QrGeneratorView.tsx, variant "public"): link, photo, document or video (uploads go through the per-user rate limited, byte-checked
// /api/qr-uploads endpoint, 30 per hour), the AIA emblem is off unless the user switches it on. Everything is drawn in the browser; the backend is asked only about billing.
// A visitor who is not signed in sees the tool's description and a sign-in / free registration button instead of the generator.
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

const COPY = {
  ka: {
    title: 'LEGO QR გენერატორი',
    subtitle: 'შექმენი წვრილი LEGO სტილის QR კოდი ნებისმიერი ბმულისთვის და გადმოწერე PNG ან SVG ფორმატში.',
    free: 'პირველი 5 უვადო QR კოდი უფასოა',
    plans: '29 ₾ / თვე • 249 ₾ / წელი',
    members: 'რეგისტრირებული მომხმარებლებისთვის',
    loginTitle: 'QR კოდის შესაქმნელად შედი ანგარიშში',
    loginBody: 'ყველა ახალ ანგარიშს აქვს 5 უფასო უვადო QR კოდი. შემდეგ: 29 ₾ / თვე (დღეში 50 კოდამდე) ან 249 ₾ / წელი.',
    login: 'შესვლა / უფასო რეგისტრაცია QR კოდის შესაქმნელად',
  },
  en: {
    title: 'LEGO QR Generator',
    subtitle: 'Create a micro-LEGO style QR code for any link and download it as PNG or SVG.',
    free: 'Your first 5 lifetime QR codes are free',
    plans: '29 GEL / month • 249 GEL / year',
    members: 'For registered users',
    loginTitle: 'Sign in to create a QR code',
    loginBody: 'Every new account gets 5 free lifetime QR codes. After that: 29 GEL / month (up to 50 codes a day) or 249 GEL / year.',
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
            <ToolPageHeader icon={QrCode} accent="cyan" title={c.title} subtitle={c.subtitle} chips={<><ToolChip tone="success">{c.free}</ToolChip><ToolChip tone="brand">{c.plans}</ToolChip><ToolChip tone="brand">{c.members}</ToolChip></>} />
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
