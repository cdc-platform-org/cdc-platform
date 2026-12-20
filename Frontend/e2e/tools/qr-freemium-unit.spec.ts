/**
 * LEGO QR freemium helpers without a browser: the 10 MB centre-logo limit and its 1024 px scaling (src/components/admin/qr-generator/qrLogo.ts),
 * the promo cutoff before / after 31 March and the badge text built from it (src/services/qrPromo.ts), and the photo page's
 * translations in all 9 languages (public/locales/<lang>/qrViewer.json), and the QR id kept across the BOG redirect so a paid CDC-button
 * removal reaches the code that asked for it (qrBrandingAfterPlan.ts), the free/premium labels (only link codes free after the promo), and
 * the cdc.org.ge label of free exports, drawn below the quiet zone (qrExportUtils.ts withCdcCornerLabel). The server-side rules have their own jest tests (Backend
 * qrPromo.test.ts, qrCodeCheckout.test.ts, qrViewer.test.ts); this checks what the page shows matches them.
 */
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { LOGO_MAX_BYTES, LOGO_MAX_SIDE, logoCanvasSize, validateLogoFile } from '../../src/components/admin/qr-generator/qrLogo';
import { QR_FREE_BASE_LABEL, QR_PREMIUM_LABEL, QR_PROMO_DEFAULT_ENDS_AT, isQrPromoActive, qrPromoLabel } from '../../src/services/qrPromo';
import {
  CDC_CORNER_LABEL, buildMicroLegoQr, exportSizePx, serializeSvg, withCdcCornerLabel, type QrStyle, type SvgNode,
} from '../../src/components/admin/qr-generator/qrExportUtils';
import {
  BRANDING_AFTER_PLAN_KEY, BRANDING_AFTER_PLAN_TTL_MS, clearBrandingAfterPlan, pendingBrandingAfterPlan, rememberBrandingAfterPlan,
} from '../../src/components/admin/qr-generator/qrBrandingAfterPlan';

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

test.describe('CDC-button removal paid through the plan dialog: the QR id survives the BOG redirect', () => {
  const memoryStore = () => {
    const m = new Map<string, string>();
    return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
  };
  const now = Date.parse('2026-12-19T12:00:00Z');

  test('the id kept before the redirect is read back after it, and cleared once applied', () => {
    const store = memoryStore();
    rememberBrandingAfterPlan(store, 'Ab3dE5gH9k', now);
    expect(pendingBrandingAfterPlan(store, now + 60_000)).toBe('Ab3dE5gH9k');
    clearBrandingAfterPlan(store);
    expect(pendingBrandingAfterPlan(store, now + 60_000)).toBeNull();
  });

  test('an abandoned payment expires after 24 h; a malformed id or entry is never used and is cleared', () => {
    const store = memoryStore();
    rememberBrandingAfterPlan(store, 'Ab3dE5gH9k', now);
    expect(pendingBrandingAfterPlan(store, now + BRANDING_AFTER_PLAN_TTL_MS - 1)).toBe('Ab3dE5gH9k');
    expect(pendingBrandingAfterPlan(store, now + BRANDING_AFTER_PLAN_TTL_MS)).toBeNull();
    expect(store.m.has(BRANDING_AFTER_PLAN_KEY)).toBe(false);

    rememberBrandingAfterPlan(store, '../admin', now);
    expect(store.m.has(BRANDING_AFTER_PLAN_KEY)).toBe(false);
    for (const raw of ['not json', JSON.stringify({ publicId: '../x', at: now }), JSON.stringify({ publicId: 'Ab3dE5gH9k' }), JSON.stringify({ publicId: 'Ab3dE5gH9k', at: now + 5_000 })]) {
      store.setItem(BRANDING_AFTER_PLAN_KEY, raw);
      expect(pendingBrandingAfterPlan(store, now)).toBeNull();
      expect(store.m.has(BRANDING_AFTER_PLAN_KEY)).toBe(false);
    }
  });
});

test.describe('free / premium labels', () => {
  test('only link codes are called free; Premium names the paid kinds and the branding removal', () => {
    expect(QR_FREE_BASE_LABEL).toEqual({ ka: 'ბმულის QR კოდები ყოველთვის უფასოა', en: 'Link QR codes are always free' });
    expect(QR_PREMIUM_LABEL.en).toBe('Premium: photo, document, video & PDF codes, no CDC branding');
    expect(QR_PREMIUM_LABEL.ka).toContain('ფოტოს, დოკუმენტის, ვიდეოსა და PDF-ის');
    for (const label of [...Object.values(QR_FREE_BASE_LABEL), ...Object.values(QR_PREMIUM_LABEL)]) expect(label).not.toMatch(/[\u0300-\u036F]/);
  });
});

test.describe('free exports: cdc.org.ge label outside the code', () => {
  const dark: QrStyle = { blockColor: '#67e8f9', bgColor: '#0f172a', transparentBg: false, accent: 'solid', logo: false, logoImage: null };
  const light: QrStyle = { ...dark, blockColor: '#1e1b4b', bgColor: '#ffffff' };
  // A 1x1 PNG: a real custom logo as qrLogo.prepareLogoFile would hand it over.
  const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  const textOf = (node: SvgNode): SvgNode | undefined => node.children?.find((c): c is SvgNode => typeof c !== 'string' && c.tag === 'text' && c.children?.[0] === CDC_CORNER_LABEL);

  test('the code itself is untouched: the label sits in a strip below the matrix and its 4-module quiet zone', () => {
    const plain = buildMicroLegoQr('https://cdc.org.ge/tools/qr-generator', 'H', dark).root;
    const labelled = withCdcCornerLabel(plain, dark);
    const size = Number(plain.attrs.width);
    // Every node of the code (background, finders, blocks, studs) is kept exactly; only the strip and the text are added after them.
    expect(labelled.children!.slice(0, plain.children!.length)).toEqual(plain.children);
    expect(labelled.children).toHaveLength(plain.children!.length + 2);
    expect(labelled.attrs.width).toBe(size);
    const height = Number(labelled.attrs.height);
    expect(height).toBeGreaterThan(size);
    expect(labelled.attrs.viewBox).toBe(`0 0 ${size} ${height}`);
    const text = textOf(labelled)!;
    expect(text).toBeDefined();
    // Below the whole square (matrix + quiet zone end at y = size), inside the strip, right-aligned at the matrix edge.
    expect(Number(text.attrs.y)).toBeGreaterThan(size);
    expect(Number(text.attrs.y)).toBeLessThan(height);
    expect(text.attrs['text-anchor']).toBe('end');
    expect(Number(text.attrs.x)).toBe(size - 40);
    // Discreet: a few percent of the width, muted.
    expect(Number(text.attrs['font-size'])).toBeLessThanOrEqual(size * 0.035);
    expect(Number(text.attrs['fill-opacity'])).toBeLessThan(1);
  });

  test('contrast follows the background; a transparent background gets no strip and the block colour', () => {
    const fillOn = (style: QrStyle) => textOf(withCdcCornerLabel(buildMicroLegoQr('https://cdc.org.ge', 'Q', style).root, style))!.attrs.fill;
    expect(fillOn(dark)).toBe('#ffffff');
    expect(fillOn(light)).toBe('#0f172a');
    const clear: QrStyle = { ...light, transparentBg: true };
    expect(fillOn(clear)).toBe('#1e1b4b');
    const root = buildMicroLegoQr('https://cdc.org.ge', 'Q', clear).root;
    const labelled = withCdcCornerLabel(root, clear);
    expect(labelled.children).toHaveLength(root.children!.length + 1);
  });

  test('a free account keeps its own centre logo, with the label added', () => {
    const style: QrStyle = { ...light, logo: true, logoImage: LOGO };
    const labelled = withCdcCornerLabel(buildMicroLegoQr('https://cdc.org.ge', 'H', style).root, style);
    expect(labelled.children!.some((c) => typeof c !== 'string' && c.tag === 'image' && c.attrs.href === LOGO)).toBe(true);
    expect(textOf(labelled)).toBeDefined();
  });

  test('SVG and PNG exports keep the taller proportion; an unlabelled (paid) export stays square and has no label', () => {
    const plain = buildMicroLegoQr('https://cdc.org.ge', 'H', dark).root;
    const labelled = withCdcCornerLabel(plain, dark);
    expect(exportSizePx(plain, 1024)).toEqual({ width: 1024, height: 1024 });
    const { width, height } = exportSizePx(labelled, 1024);
    expect(width).toBe(1024);
    expect(height).toBe(Math.round((1024 * Number(labelled.attrs.height)) / Number(labelled.attrs.width)));
    const svg = serializeSvg(labelled, 1024);
    expect(svg).toContain(`width="1024" height="${height}"`);
    expect(svg).toContain('>cdc.org.ge</text>');
    const paid = serializeSvg(plain, 1024);
    expect(paid).toContain('width="1024" height="1024"');
    expect(paid).not.toContain('cdc.org.ge');
  });
});
