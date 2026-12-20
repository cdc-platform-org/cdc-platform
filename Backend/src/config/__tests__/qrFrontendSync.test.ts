// Guards the QR billing part of the public QR tool against the PR 218 defects:
// mangled Georgian (high byte lost: U+10D0 letters turned into U+0300 combining
// marks), a relative /api URL production cannot serve, a wrong token key, and a
// price/date that drifts from what the backend enforces. Reads the frontend
// files as text (same approach as aiToolOfferSync.test.ts).
import fs from 'fs';
import path from 'path';
import { QR_TIER_LIMITS } from '../../services/qrUploads/qrLimits';
import { QR_PROMO_DEFAULT_ENDS_AT } from '../../services/payments/qrPromo';
import { QR_BASE_KINDS } from '../../services/payments/qrCodeAccess';

const frontend = path.resolve(__dirname, '../../../../Frontend');
const read = (file: string) => fs.readFileSync(path.join(frontend, file), 'utf8');
const view = () => read('src/components/admin/qr-generator/QrGeneratorView.tsx');
const panel = () => read('src/components/admin/qr-generator/QrPlanPanel.tsx');

describe('public QR tool billing (frontend source)', () => {
  it('has no mangled Georgian text', () => {
    const extra = ['src/services/qrPromo.ts', 'src/components/admin/qr-generator/QrBrandingToggle.tsx', 'src/components/admin/qr-generator/imagesToPdfCopy.ts'];
    for (const source of [view(), panel(), read('pages/tools/qr-generator.tsx'), ...extra.map(read)]) {
      expect(source.match(/[\u0300-\u036F]/g)).toBeNull();
    }
  });

  it('shows the plan prices and the link-codes-free line in Georgian, and no old pay-per-code or free-code-counter copy', () => {
    expect(panel()).toContain('free: QR_FREE_BASE_LABEL.ka,');
    expect(panel()).not.toContain('უფასო კოდები:');
    expect(read('pages/tools/qr-generator.tsx')).toContain('29 ₾ / თვე');
    expect(read('pages/tools/qr-generator.tsx')).toContain('249 ₾ / წელი');
    for (const source of [view(), panel(), read('pages/tools/qr-generator.tsx')]) {
      expect(source).not.toContain('31 მარტის');
      expect(source).not.toMatch(/1 ₾ ერთ|1 ₾ \/ კოდი|1 GEL per|1 GEL \//);
    }
  });

  it('calls the API through the shared client, not a relative URL or its own token', () => {
    expect(view()).not.toMatch(/\bfetch\(/);
    expect(view()).not.toContain('localStorage');
    const service = read('src/services/qrBillingService.ts');
    expect(service).toContain("from './apiClient'");
    expect(service).not.toContain("'/api/");
  });

  it('plan prices and limits match the backend', () => {
    const backend = fs.readFileSync(path.resolve(__dirname, '../../services/payments/qrCodeAccess.ts'), 'utf8');
    const service = read('src/services/qrBillingService.ts');
    expect(backend).toContain('QR_PLAN_DAILY_LIMIT = 50');
    expect(service).toContain('QR_PLAN_DAILY_LIMIT = 50');
    // The 5 free document codes are gone on both sides (owner decision 2026-12-20).
    expect(backend).not.toContain('QR_FREE_CODES');
    expect(service).not.toContain('QR_FREE_CODES');
    expect(backend).toContain('priceTetri: 2900');
    expect(backend).toContain('priceTetri: 24900');
    expect(service).toContain('QR_PRICE_MONTHLY_GEL = 29');
    expect(service).toContain('QR_PRICE_ANNUAL_GEL = 249');
  });

  it('the default promo date matches the backend; the badge text is built from the cutoff on the tool page, the banner and the store card', () => {
    const promo = read('src/services/qrPromo.ts');
    const frontendEnd = promo.match(/QR_PROMO_DEFAULT_ENDS_AT = '([^']+)'/)?.[1];
    expect(frontendEnd).toBeDefined();
    expect(frontendEnd).toBe(QR_PROMO_DEFAULT_ENDS_AT);
    expect(promo).toContain("'მარტამდე'");
    expect(promo).toContain('ყველა QR კოდი უფასოა');
    const page = read('pages/tools/qr-generator.tsx');
    expect(page).toMatch(/data-testid="qr-promo-badge"><ToolChip[^>]*>\{promoLabel\}/);
    // The page asks the server (env LEGO_QR_PROMO_UNTIL) after mount; the static HTML carries no promo badge.
    expect(page).toContain('getQrPromo()');
    expect(panel()).toContain('qrPromoLabel(status.promo?.endsAt');
    expect(read('src/components/marketplace/useStoreTools.ts')).toContain('qrPromoLabel(');
  });

  it('only link codes are free after the promo on both sides, the labels say so, and every export says its kind', () => {
    expect(QR_BASE_KINDS).toEqual(['link']);
    const promo = read('src/services/qrPromo.ts');
    expect(promo).toContain("QR_FREE_BASE_LABEL: Record<QrLang, string> = { ka: 'ბმულის QR კოდები ყოველთვის უფასოა', en: 'Link QR codes are always free' }");
    expect(promo).toContain("QR_PREMIUM_LABEL: Record<QrLang, string> = { ka: 'Premium: ფოტოს, დოკუმენტის, ვიდეოსა და PDF-ის კოდები, CDC ნიშნის გარეშე', en: 'Premium: photo, document, video & PDF codes, no CDC branding' }");
    // No copy may still promise free photo codes or free document codes.
    for (const source of [promo, panel(), read('pages/tools/qr-generator.tsx'), read('src/components/marketplace/useStoreTools.ts')]) {
      expect(source).not.toMatch(/ბმულისა და ფოტოების|Link (&|and) photo|დოკუმენტის უფასო კოდები|free document codes/);
    }
    expect(view()).toContain("CODE_KIND: Record<Source, QrCodeKind> = { url: 'link', image: 'image', pdf: 'pdf', document: 'document', video: 'video' }");
    expect(view()).toContain('spendQrCode(CODE_KIND[source])');
  });

  it('the photo page shows the CDC corner button only on the server\'s word, and the switch asks the server (402 opens the plan dialog)', () => {
    const viewer = read('src/components/qrViewer/QrPhotoViewer.tsx');
    expect(viewer).toContain('{data.showCdcButton && (');
    expect(viewer).toContain('href="/tools/qr-generator"');
    const toggle = read('src/components/admin/qr-generator/QrBrandingToggle.tsx');
    expect(toggle).toContain("if (result === 'premium') onPremiumRequired();");
    expect(view()).toContain("setPaywall('branding')");
    expect(read('src/services/qrBillingService.ts')).toContain('err.response?.status === 402) return \'premium\'');
  });

  it('the centre logo takes files up to 10 MB and is scaled to 1024 px in the browser (no upload, no backend limit involved)', () => {
    const logo = read('src/components/admin/qr-generator/qrLogo.ts');
    expect(logo).toContain('LOGO_MAX_MB = 10;');
    expect(logo).toContain('LOGO_MAX_BYTES = LOGO_MAX_MB * 1024 * 1024;');
    expect(logo).toContain('LOGO_MAX_SIDE = 1024;');
    expect(logo).not.toMatch(/apiClient|fetch\(/);
    expect(view()).toContain('{LOGO_MAX_MB} MB');
  });
});

describe('free-tier branding and locked uploads (frontend source)', () => {
  it('every free export (PNG and SVG, from the same SVG tree as the preview) gets the cdc.org.ge label; a plan or the admin page does not', () => {
    const utils = read('src/components/admin/qr-generator/qrExportUtils.ts');
    expect(utils).toContain("CDC_CORNER_LABEL = 'cdc.org.ge'");
    expect(view()).toContain('const cornerLabel = !premium;');
    expect(view()).toContain('withCdcCornerLabel(build.root, style)');
    // PNG keeps the taller proportion of the labelled SVG.
    expect(view()).toContain('svgToPngBlob(svg, size, exportSizePx(root, size).height)');
    // A plan that ended while the page was open: the server's free spend (BASE / PROMO) still labels the export.
    expect(read('src/services/qrBillingService.ts')).toContain("return data?.reason === 'BASE' || data?.reason === 'PROMO' ? 'free' : 'ok';");
    expect(view()).toContain("if (spent === 'free' && !cornerLabel) blob = await render(withCdcCornerLabel(built.build.root, style));");
  });

  it('the own centre logo stays open to free accounts (no plan check on picking it)', () => {
    const pickLogo = view().match(/const pickLogo = async[\s\S]*?\n {2}};/)?.[0];
    expect(pickLogo).toBeDefined();
    expect(pickLogo).not.toMatch(/premium|billing|setPaywall/);
  });

  it('a tab the server lists no upload kind for shows the plan prompt; the PDF tab follows the photo kind', () => {
    expect(view()).toContain("const pdfLocked = isPublic && !maxMbFor('image');");
    expect(view()).toContain('<QrUploadLocked kind="pdf"');
    expect(view()).toContain("setPaywall(kind === 'video' ? 'video' : 'upload')");
    expect(panel()).toContain("upload: t.uploadTitle");
    // A refused Photos -> PDF upload opens the plan dialog even when the status could not be read.
    expect(read('src/components/admin/qr-generator/ImagesToPdfPanel.tsx')).toContain("if (data.code === 'PLAN_REQUIRED') { onPlanRequired(); return; }");
    expect(view()).toContain("onPlanRequired={() => { setPaywall('upload');");
  });
});

describe('QR upload and traffic limits (frontend copy = backend rules)', () => {
  const MB = 1024 * 1024;
  const GB = 1024 * MB;
  it('QR_UPLOAD_TIERS in qrBillingService.ts mirrors QR_TIER_LIMITS (incl. photos per PDF)', () => {
    const service = read('src/services/qrBillingService.ts');
    for (const tier of ['free', 'plan'] as const) {
      const l = QR_TIER_LIMITS[tier];
      const maxMb = Object.entries(l.maxMb).map(([k, v]) => `${k}: ${v}`).join(', ');
      const pdf = `pdfImages: { maxImages: ${l.pdfImages.maxImages}, maxTotalMb: ${l.pdfImages.maxTotalMb} }`;
      expect(service).toContain(`${tier}: { maxMb: { ${maxMb} }, storageMb: ${l.quotaBytes / MB}, trafficGb: ${l.trafficBytesPerMonth! / GB}, ${pdf} }`);
    }
  });

  it('the tool page shows the Premium chip with the prices, and the plan limits in the sign-in box', () => {
    const page = read('pages/tools/qr-generator.tsx');
    expect(page).toMatch(/data-testid="qr-premium-chip"><ToolChip[^>]*>\{`\$\{QR_PREMIUM_LABEL\[lang\]\} • \$\{c\.plans\}`\}/);
    expect(page).toContain('data-testid="qr-login-premium">{c.premium}');
    expect(page).toContain('GB ტრაფიკი თვეში');
  });
});
