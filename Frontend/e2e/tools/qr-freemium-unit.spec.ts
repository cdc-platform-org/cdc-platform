/**
 * LEGO QR freemium helpers without a browser: the 10 MB centre-logo limit and its 1024 px scaling (src/components/admin/qr-generator/qrLogo.ts),
 * the promo cutoff before / after 31 March and the badge text built from it (src/services/qrPromo.ts), and the photo page's
 * translations in all 9 languages (public/locales/<lang>/qrViewer.json). The server-side rules have their own jest tests (Backend
 * qrPromo.test.ts, qrCodeCheckout.test.ts, qrViewer.test.ts); this checks what the page shows matches them.
 */
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { LOGO_MAX_BYTES, LOGO_MAX_SIDE, logoCanvasSize, validateLogoFile } from '../../src/components/admin/qr-generator/qrLogo';
import { QR_PROMO_DEFAULT_ENDS_AT, isQrPromoActive, qrPromoLabel } from '../../src/services/qrPromo';

const MB = 1024 * 1024;

test.describe('centre logo: up to 10 MB, scaled to 1024 px', () => {
  test('accepts exactly 10 MB and refuses one byte more', () => {
    expect(LOGO_MAX_BYTES).toBe(10 * MB);
    expect(validateLogoFile({ name: 'logo.png', size: 10 * MB })).toBeNull();
    expect(validateLogoFile({ name: 'logo.svg', size: 10 * MB })).toBeNull();
    expect(validateLogoFile({ name: 'logo.png', size: 10 * MB + 1 })).toBe('The logo exceeds 10 MB.');
    expect(validateLogoFile({ name: 'logo.gif', size: 1000 })).toBe('Only PNG, JPG, WebP or SVG logos are allowed.');
    expect(validateLogoFile({ name: 'logo.png', size: 0 })).toBe('The file is empty.');
  });

  test('a big raster logo is scaled down to 1024 px on its long edge, a small one is never scaled up', () => {
    expect(LOGO_MAX_SIDE).toBe(1024);
    expect(logoCanvasSize(4000, 2000, false)).toEqual({ width: 1024, height: 512 });
    expect(logoCanvasSize(1500, 3000, false)).toEqual({ width: 512, height: 1024 });
    expect(logoCanvasSize(300, 200, false)).toEqual({ width: 300, height: 200 });
  });

  test('an SVG is drawn at the full 1024 px (vector: sharp for print), a size-less SVG as a square', () => {
    expect(logoCanvasSize(100, 50, true)).toEqual({ width: 1024, height: 512 });
    expect(logoCanvasSize(0, 0, true)).toEqual({ width: 1024, height: 1024 });
    expect(logoCanvasSize(100, 50, true, 512)).toEqual({ width: 512, height: 256 });
  });
});

test.describe('promo cutoff and badge', () => {
  test('free through 31 March 2027 in Tbilisi, off from 1 April 00:00 (+04:00)', () => {
    expect(QR_PROMO_DEFAULT_ENDS_AT).toBe('2027-04-01T00:00:00+04:00');
    expect(isQrPromoActive(Date.parse('2026-12-19T12:00:00+04:00'))).toBe(true);
    expect(isQrPromoActive(Date.parse('2027-03-31T23:59:59+04:00'))).toBe(true);
    expect(isQrPromoActive(Date.parse('2027-04-01T00:00:00+04:00'))).toBe(false);
  });

  test('the badge says the last free day, also when the cutoff is moved', () => {
    expect(qrPromoLabel(QR_PROMO_DEFAULT_ENDS_AT, 'ka')).toBe('ყველა QR კოდი უფასოა 31 მარტამდე');
    expect(qrPromoLabel(QR_PROMO_DEFAULT_ENDS_AT, 'en')).toBe('All QR codes free until March 31');
    expect(qrPromoLabel('2027-10-01T00:00:00+04:00', 'ka')).toBe('ყველა QR კოდი უფასოა 30 სექტემბრამდე');
    expect(qrPromoLabel('2027-02-01T00:00:00Z', 'en')).toBe('All QR codes free until February 1');
    expect(qrPromoLabel('not a date', 'en')).toBe('All QR codes free until March 31');
  });
});

test.describe('photo page translations', () => {
  const LOCALES = ['ka', 'en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az'];
  const load = (lang: string) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'locales', lang, 'qrViewer.json'), 'utf8')) as Record<string, string>;
  const en = load('en');

  test('every language has every key, non-empty, with the same placeholders', () => {
    for (const lang of LOCALES) {
      const t = load(lang);
      expect(Object.keys(t).sort(), lang).toEqual(Object.keys(en).sort());
      for (const [key, value] of Object.entries(t)) {
        expect(value.trim(), `${lang}.${key}`).not.toBe('');
        expect((value.match(/\{\{\w+\}\}/g) ?? []).sort(), `${lang}.${key}`).toEqual((en[key].match(/\{\{\w+\}\}/g) ?? []).sort());
      }
    }
  });
});
