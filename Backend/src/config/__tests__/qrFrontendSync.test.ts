// Guards the QR billing part of the public QR tool against the PR 218 defects:
// mangled Georgian (high byte lost: U+10D0 letters turned into U+0300 combining
// marks), a relative /api URL production cannot serve, a wrong token key, and a
// price/date that drifts from what the backend enforces. Reads the frontend
// files as text (same approach as aiToolOfferSync.test.ts).
import fs from 'fs';
import path from 'path';

const frontend = path.resolve(__dirname, '../../../../Frontend');
const read = (file: string) => fs.readFileSync(path.join(frontend, file), 'utf8');
const view = () => read('src/components/admin/qr-generator/QrGeneratorView.tsx');

describe('public QR tool billing (frontend source)', () => {
  it('has no mangled Georgian text', () => {
    for (const source of [view(), read('pages/tools/qr-generator.tsx')]) {
      expect(source.match(/[\u0300-\u036F]/g)).toBeNull();
    }
  });

  it('shows both billing banner texts in Georgian', () => {
    expect(view()).toContain('2027 წლის 31 მარტის ჩათვლით უფასოა');
    expect(view()).toContain('ფასი: 1 ₾ ერთ უვადო QR კოდზე');
  });

  it('calls the API through the shared client, not a relative URL or its own token', () => {
    expect(view()).not.toMatch(/\bfetch\(/);
    expect(view()).not.toContain('localStorage');
    const service = read('src/services/qrBillingService.ts');
    expect(service).toContain("from './apiClient'");
    expect(service).not.toContain("'/api/");
  });

  it('paid start date matches the backend', () => {
    const backend = fs.readFileSync(path.resolve(__dirname, '../../services/payments/qrCodeCredits.ts'), 'utf8');
    const date = /QR_PAID_STARTS_AT = new Date\(['"]([^'"]+)['"]\)/;
    expect(read('src/services/qrBillingService.ts').match(date)?.[1]).toBe(backend.match(date)?.[1]);
  });
});
