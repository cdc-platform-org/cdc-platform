// Guards the QR billing part of the public QR tool against the PR 218 defects:
// mangled Georgian (high byte lost: U+10D0 letters turned into U+0300 combining
// marks), a relative /api URL production cannot serve, a wrong token key, and a
// price/date that drifts from what the backend enforces. Reads the frontend
// files as text (same approach as aiToolOfferSync.test.ts).
import fs from 'fs';
import path from 'path';
import { QR_TIER_LIMITS } from '../../services/qrUploads/qrLimits';
import { QR_PROMO_ENDS_AT } from '../../services/payments/qrPromo';

const frontend = path.resolve(__dirname, '../../../../Frontend');
const read = (file: string) => fs.readFileSync(path.join(frontend, file), 'utf8');
const view = () => read('src/components/admin/qr-generator/QrGeneratorView.tsx');
const panel = () => read('src/components/admin/qr-generator/QrPlanPanel.tsx');

describe('public QR tool billing (frontend source)', () => {
  it('has no mangled Georgian text', () => {
    for (const source of [view(), panel(), read('pages/tools/qr-generator.tsx')]) {
      expect(source.match(/[\u0300-\u036F]/g)).toBeNull();
    }
  });

  it('shows the plan prices and the free-code counter in Georgian, and no old pay-per-code copy', () => {
    expect(panel()).toContain('უფასო კოდები:');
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
    for (const [name, value] of [['QR_FREE_CODES', '5'], ['QR_PLAN_DAILY_LIMIT', '50']]) {
      expect(backend).toContain(`${name} = ${value}`);
    }
    expect(backend).toContain('priceTetri: 2900');
    expect(backend).toContain('priceTetri: 24900');
    expect(service).toContain('QR_PRICE_MONTHLY_GEL = 29');
    expect(service).toContain('QR_PRICE_ANNUAL_GEL = 249');
  });

  it('the promo end date and its badge match the backend, on the tool page, the in-tool banner and the store card', () => {
    const service = read('src/services/qrBillingService.ts');
    const frontendEnd = service.match(/QR_PROMO_ENDS_AT = '([^']+)'/)?.[1];
    expect(frontendEnd).toBeDefined();
    expect(Date.parse(frontendEnd!)).toBe(QR_PROMO_ENDS_AT.getTime());
    expect(service).toContain("QR_PROMO_LABEL = { ka: 'უფასო 31 მარტამდე', en: 'Free until March 31' }");
    expect(read('pages/tools/qr-generator.tsx')).toMatch(/data-testid="qr-promo-badge"><ToolChip[^>]*>\{QR_PROMO_LABEL\[lang\]\}/);
    expect(panel()).toContain('QR_PROMO_LABEL.ka');
    expect(read('src/components/marketplace/useStoreTools.ts')).toContain('QR_PROMO_LABEL[');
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

  it('the tool page shows the plan limits chip next to the price badge', () => {
    const page = read('pages/tools/qr-generator.tsx');
    expect(page).toMatch(/\{c\.plans\}<\/ToolChip><span data-testid="qr-plan-limits-chip"><ToolChip tone="neutral">\{c\.limits\}/);
    expect(page).toContain('GB ტრაფიკი თვეში');
  });
});
