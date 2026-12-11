// /tools/qr-generator - the LEGO QR generator as a FREE public tool: any signed-in user, unlimited, no credits, no trial. It is the same component as the
// admin page (components/admin/qr-generator/QrGeneratorView.tsx, variant "public"): LINK ONLY (photo / video uploads stay admin-only so the public
// storage cannot be filled), the AIA emblem is off unless the user switches it on. Everything is drawn in the browser; no backend call is made.
// A visitor who is not signed in sees the tool's description and a sign-in / free registration button instead of the generator.
import { GetStaticProps } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { QrCode } from 'lucide-react';
import { useAuth } from '../../src/context/AuthContext';
import SEOHead from '../../src/components/seo/SEOHead';
import ToolVideoSection from '../../src/components/tools/ToolVideoSection';
import ToolErrorBoundary from '../../src/components/common/ToolErrorBoundary';
import AdminOnlyToolGate from '../../src/components/tools/AdminOnlyToolGate';
import ToolShell, { ToolChip, ToolPageHeader } from '../../src/components/tools/ToolShell';
import QrGeneratorView from '../../src/components/admin/qr-generator/QrGeneratorView';

const QR_PAID_STARTS_AT = new Date('2027-04-01T00:00:00+04:00');

const COPY = {
  ka: {
    title: 'LEGO QR გენერატორი',
    subtitle: 'შექმენი წვრილი LEGO სტილის QR კოდი ნებისმიერი ბმულისთვის და გადმოწერე PNG ან SVG ფორმატში.',
    free: 'უფასო და ულიმიტო',
    members: 'რეგისტრირებული მომხმარებლებისთვის',
    loginTitle: 'QR კოდის შესაქმნელად შედი ანგარიშში',
    loginBody: 'გენერატორი უფასოა და ულიმიტოა ყველა რეგისტრირებული მომხმარებლისთვის.',
    login: 'შესვლა / უფასო რეგისტრაცია QR კოდის შესაქმნელად',
  },
  en: {
    title: 'LEGO QR Generator',
    subtitle: 'Create a micro-LEGO style QR code for any link and download it as PNG or SVG.',
    free: 'Free until Mar 31, 2027 • 1 GEL / QR after',
    paidChip: '1 GEL / 1 lifetime QR code',
    members: 'For registered users',
    loginTitle: 'Sign in to create a QR code',
    loginBody: 'The generator is free and unlimited for every registered user.',
    login: 'Sign in / free registration to create a QR code',
  },
} as const;

export default function QrGeneratorToolPage() {
  const router = useRouter();
  const { isAuthenticated, loading } = useAuth();
  const c = COPY[router.locale === 'ka' ? 'ka' : 'en'];
  const isFreePeriod = Date.now() < QR_PAID_STARTS_AT.getTime();
  const loginHref = `/auth/login?redirect=${encodeURIComponent(router.asPath)}`;

  return (
    <>
      <SEOHead title={c.title} description={c.subtitle} />
      <ToolErrorBoundary>
        <AdminOnlyToolGate slug="qr-generator">
          <ToolShell>
            <ToolPageHeader icon={QrCode} accent="cyan" title={c.title} subtitle={c.subtitle} chips={<><ToolChip tone="success">{isFreePeriod ? c.free : (router.locale === 'ka' ? '1 ₾ / 1 უვადო QR კოდი' : '1 GEL / 1 lifetime QR code')}</ToolChip><ToolChip tone="brand">{c.members}</ToolChip></>} />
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
