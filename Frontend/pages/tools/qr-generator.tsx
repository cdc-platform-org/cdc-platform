// /tools/qr-generator - the LEGO QR generator as a public tool for any signed-in user: free through 2027-03-31, then 1 GEL per code (services/qrBillingService.ts). It is the same component as the
// admin page (components/admin/qr-generator/QrGeneratorView.tsx, variant "public"): link, photo, document or video (uploads go through the per-user rate limited, byte-checked
// /api/qr-uploads endpoint, 30 per hour), the AIA emblem is off unless the user switches it on. Everything is drawn in the browser; the backend is asked only about billing.
// A visitor who is not signed in sees the tool's description and a sign-in / free registration button instead of the generator.
import { useEffect, useState } from 'react';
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
import { QR_PAID_STARTS_AT } from '../../src/services/qrBillingService';

const COPY = {
  ka: {
    title: 'LEGO QR გენერატორი',
    subtitle: 'შექმენი წვრილი LEGO სტილის QR კოდი ნებისმიერი ბმულისთვის და გადმოწერე PNG ან SVG ფორმატში.',
    free: '2027 წლის 31 მარტის ჩათვლით უფასო • შემდეგ 1 ₾ / კოდი',
    paid: '1 ₾ / 1 უვადო QR კოდი',
    members: 'რეგისტრირებული მომხმარებლებისთვის',
    loginTitle: 'QR კოდის შესაქმნელად შედი ანგარიშში',
    loginBody: 'გენერატორი 2027 წლის 31 მარტის ჩათვლით უფასოა ყველა რეგისტრირებული მომხმარებლისთვის.',
    paidLoginBody: 'ერთი უვადო QR კოდი 1 ₾ ღირს.',
    login: 'შესვლა / უფასო რეგისტრაცია QR კოდის შესაქმნელად',
  },
  en: {
    title: 'LEGO QR Generator',
    subtitle: 'Create a micro-LEGO style QR code for any link and download it as PNG or SVG.',
    free: 'Free until Mar 31, 2027 • 1 GEL / QR after',
    paid: '1 GEL / 1 lifetime QR code',
    members: 'For registered users',
    loginTitle: 'Sign in to create a QR code',
    loginBody: 'The generator is free for every registered user until March 31, 2027.',
    paidLoginBody: 'One lifetime QR code costs 1 GEL.',
    login: 'Sign in / free registration to create a QR code',
  },
} as const;

export default function QrGeneratorToolPage() {
  const router = useRouter();
  const { isAuthenticated, loading } = useAuth();
  const c = COPY[router.locale === 'ka' ? 'ka' : 'en'];
  // Decided after mount: the page is prerendered, possibly before the paid period starts.
  const [isPaid, setIsPaid] = useState(false);
  useEffect(() => { setIsPaid(Date.now() >= QR_PAID_STARTS_AT.getTime()); }, []);
  const loginHref = `/auth/login?redirect=${encodeURIComponent(router.asPath)}`;

  return (
    <>
      <SEOHead title={c.title} description={c.subtitle} />
      <ToolErrorBoundary>
        <AdminOnlyToolGate slug="qr-generator">
          <ToolShell>
            <ToolPageHeader icon={QrCode} accent="cyan" title={c.title} subtitle={c.subtitle} chips={<><ToolChip tone="success">{isPaid ? c.paid : c.free}</ToolChip><ToolChip tone="brand">{c.members}</ToolChip></>} />
            {loading ? (
              <p className="text-sm text-cdc-muted" role="status">…</p>
            ) : isAuthenticated ? (
              <QrGeneratorView variant="public" />
            ) : (
              <div className="rounded-2xl border border-cdc-border bg-cdc-surface p-6 text-center" data-testid="qr-login-gate">
                <h2 className="text-lg font-extrabold text-cdc-ink">{c.loginTitle}</h2>
                <p className="mt-1 text-sm text-cdc-muted">{isPaid ? c.paidLoginBody : c.loginBody}</p>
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
