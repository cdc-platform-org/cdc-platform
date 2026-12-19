// /tools/qr-generator - the LEGO QR generator as a public tool for any signed-in user. Freemium (services/qrBillingService.ts): link and photo QR codes are always free (the
// photo page a scan opens carries a CDC corner button); a document QR costs one of 5 free codes, then 29 GEL / month or 249 GEL / year = Premium (also: no CDC button,
// video, more storage). It is the same component as the
// admin page (components/admin/qr-generator/QrGeneratorView.tsx, variant "public"): link, photo, document or video (uploads go through the per-user rate limited, byte-checked
// /api/qr-uploads endpoint, 30 per hour), the AIA emblem is off unless the user switches it on. Everything is drawn in the browser; the backend is asked only about billing.
// A visitor who is not signed in sees the tool's description and a sign-in / free registration button instead of the generator.
// The plan's limits in the sign-in box come from QR_UPLOAD_TIERS (qrBillingService.ts, kept equal to Backend services/qrUploads/qrLimits.ts).
// Header: "link & photo codes are free" always, the promo badge while the promo runs ("ყველა QR კოდი უფასოა 31 მარტამდე", text built from
// the cutoff), and the Premium chip with prices. The promo state comes from the server (GET /payments/qr-code/promo, env LEGO_QR_PROMO_UNTIL)
// after mount, with the default date as the first guess, so the badge ends by itself and the static HTML never shows a stale promo.
import { GetStaticProps } from 'next';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { Crown, QrCode, Sparkles } from 'lucide-react';
import { useAuth } from '../../src/context/AuthContext';
import SEOHead from '../../src/components/seo/SEOHead';
import { ogImagePath } from '../../src/utils/seo';
import ToolVideoSection from '../../src/components/tools/ToolVideoSection';
import ToolErrorBoundary from '../../src/components/common/ToolErrorBoundary';
import AdminOnlyToolGate from '../../src/components/tools/AdminOnlyToolGate';
import ToolShell, { ToolChip, ToolPageHeader } from '../../src/components/tools/ToolShell';
import QrGeneratorView from '../../src/components/admin/qr-generator/QrGeneratorView';
import {
  QR_FREE_BASE_LABEL, QR_FREE_CODES, QR_PLAN_DAILY_LIMIT, QR_PREMIUM_LABEL, QR_PROMO_DEFAULT_ENDS_AT, QR_UPLOAD_TIERS, getQrPromo, isQrPromoActive, qrPromoLabel,
  type QrPromoState,
} from '../../src/services/qrBillingService';

const P = QR_UPLOAD_TIERS.plan;
const F = QR_UPLOAD_TIERS.free;

const COPY = {
  ka: {
    title: 'LEGO QR გენერატორი',
    subtitle: 'შექმენი წვრილი LEGO სტილის QR კოდი ნებისმიერი ბმულისთვის, ფაილისთვის ან ფოტოებიდან აწყობილი PDF-ისთვის და გადმოწერე PNG ან SVG ფორმატში.',
    plans: '29 ₾ / თვე • 249 ₾ / წელი',
    members: 'რეგისტრირებული მომხმარებლებისთვის',
    loginTitle: 'QR კოდის შესაქმნელად შედი ანგარიშში',
    promoLoginBody: (label: string) => `${label} — დღეში ${QR_PLAN_DAILY_LIMIT} კოდამდე. ბმულისა და ფოტოების QR კოდები ამის შემდეგაც უფასო დარჩება.`,
    loginBody: `ბმულისა და ფოტოების QR კოდები ყველა რეგისტრირებული მომხმარებლისთვის უფასოა (დღეში ${QR_PLAN_DAILY_LIMIT} კოდამდე): დასკანერებისას ფოტოები პირდაპირ იხსნება, კუთხეში CDC-ის ღილაკით. დოკუმენტისთვის ${QR_FREE_CODES} უფასო კოდი გაქვს.`,
    freeTier: `უფასოდ შეგიძლია ატვირთო ფოტო ან დოკუმენტი ${F.maxMb.document} MB-მდე (ჯამში ${F.storageMb} MB) და ${F.pdfImages.maxImages}-მდე ფოტო ერთ PDF-ად გააერთიანო.`,
    premium: `Premium — 29 ₾ / თვე ან 249 ₾ / წელი: CDC ღილაკის გარეშე, ვიდეო ${P.maxMb.video} MB-მდე, ${P.pdfImages.maxImages} ფოტო ერთ PDF-ში, ${P.storageMb} MB საცავი, ${P.trafficGb} GB ტრაფიკი თვეში.`,
    login: 'შესვლა / უფასო რეგისტრაცია QR კოდის შესაქმნელად',
  },
  en: {
    title: 'LEGO QR Generator',
    subtitle: 'Create a micro-LEGO style QR code for any link, file or a PDF made from your photos, and download it as PNG or SVG.',
    plans: '29 GEL / month • 249 GEL / year',
    members: 'For registered users',
    loginTitle: 'Sign in to create a QR code',
    promoLoginBody: (label: string) => `${label} — up to ${QR_PLAN_DAILY_LIMIT} codes a day. Link and photo QR codes stay free after that too.`,
    loginBody: `Link and photo QR codes are free for every registered user (up to ${QR_PLAN_DAILY_LIMIT} a day): a scan opens the photos right away, with a CDC button in the corner. You get ${QR_FREE_CODES} free document codes.`,
    freeTier: `Free accounts can upload a photo or a document up to ${F.maxMb.document} MB (${F.storageMb} MB in total) and combine up to ${F.pdfImages.maxImages} photos into one PDF.`,
    premium: `Premium — 29 GEL / month or 249 GEL / year: no CDC button, video up to ${P.maxMb.video} MB, ${P.pdfImages.maxImages} photos per PDF, ${P.storageMb} MB storage, ${P.trafficGb} GB traffic a month.`,
    login: 'Sign in / free registration to create a QR code',
  },
} as const;

export default function QrGeneratorToolPage() {
  const router = useRouter();
  const { isAuthenticated, loading } = useAuth();
  const lang = router.locale === 'ka' ? 'ka' : 'en';
  const c = COPY[lang];
  // First guess from the default date, then the server's answer (it follows LEGO_QR_PROMO_UNTIL). Set after mount: the static HTML
  // carries no promo badge, so a page built before the cutoff can never keep showing it.
  const [promo, setPromo] = useState<QrPromoState | null>(null);
  useEffect(() => {
    setPromo({ active: isQrPromoActive(), endsAt: QR_PROMO_DEFAULT_ENDS_AT });
    getQrPromo().then(setPromo).catch(() => { /* keep the default */ });
  }, []);
  const promoLabel = promo?.active ? qrPromoLabel(promo.endsAt, lang) : null;
  const loginHref = `/auth/login?redirect=${encodeURIComponent(router.asPath)}`;

  return (
    <>
      <SEOHead title={c.title} description={c.subtitle} ogImage={ogImagePath('/api/og/page/qr-generator', router.locale)} ogImageWidth={1200} ogImageHeight={630} />
      <ToolErrorBoundary>
        <AdminOnlyToolGate slug="qr-generator">
          <ToolShell>
            <ToolPageHeader icon={QrCode} accent="cyan" title={c.title} subtitle={c.subtitle} chips={<>
              <span data-testid="qr-free-base-chip"><ToolChip tone="success">{QR_FREE_BASE_LABEL[lang]}</ToolChip></span>
              {promoLabel && <span data-testid="qr-promo-badge"><ToolChip tone="success" icon={Sparkles}>{promoLabel}</ToolChip></span>}
              <span data-testid="qr-premium-chip"><ToolChip tone="brand" icon={Crown}>{`${QR_PREMIUM_LABEL[lang]} • ${c.plans}`}</ToolChip></span>
              <ToolChip tone="neutral">{c.members}</ToolChip>
            </>} />
            {loading ? (
              <p className="text-sm text-cdc-muted" role="status">…</p>
            ) : isAuthenticated ? (
              <QrGeneratorView variant="public" />
            ) : (
              <div className="rounded-2xl border border-cdc-border bg-cdc-surface p-6 text-center" data-testid="qr-login-gate">
                <h2 className="text-lg font-extrabold text-cdc-ink">{c.loginTitle}</h2>
                <p className="mt-1 text-sm text-cdc-muted">{promoLabel ? c.promoLoginBody(promoLabel) : c.loginBody}</p>
                <p className="mt-1 text-sm text-cdc-muted">{c.freeTier}</p>
                <p className="mt-1 text-xs text-cdc-muted" data-testid="qr-login-premium">{c.premium}</p>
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
