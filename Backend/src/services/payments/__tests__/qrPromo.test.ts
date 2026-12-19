/**
 * The LEGO QR promo cutoff (services/payments/qrPromo.ts): env LEGO_QR_PROMO_UNTIL with the default 2027-04-01T00:00:00+04:00, read on
 * every call (the switch happens by the clock, no deploy), and a malformed value can neither end the promo early nor make it endless.
 */
import { QR_PROMO_DEFAULT_ENDS_AT, isQrPromoActive, qrPromoEndsAt } from '../qrPromo';

const ENV = 'LEGO_QR_PROMO_UNTIL';
let saved: string | undefined;
beforeEach(() => { saved = process.env[ENV]; delete process.env[ENV]; });
afterEach(() => { if (saved === undefined) delete process.env[ENV]; else process.env[ENV] = saved; jest.restoreAllMocks(); });

describe('qrPromoEndsAt / isQrPromoActive', () => {
  it('defaults to the end of 31 March 2027 in Tbilisi (UTC+4)', () => {
    expect(QR_PROMO_DEFAULT_ENDS_AT).toBe('2027-04-01T00:00:00+04:00');
    expect(qrPromoEndsAt().toISOString()).toBe('2027-03-31T20:00:00.000Z');
  });

  it('is on before the cutoff and off from the cutoff moment on (pre / post 31 March)', () => {
    expect(isQrPromoActive(new Date('2026-12-19T12:00:00+04:00'))).toBe(true);
    expect(isQrPromoActive(new Date('2027-03-31T23:59:59.999+04:00'))).toBe(true);
    expect(isQrPromoActive(new Date('2027-04-01T00:00:00+04:00'))).toBe(false);
    expect(isQrPromoActive(new Date('2027-06-01T00:00:00Z'))).toBe(false);
  });

  it('follows the env on every call, with Z or an offset', () => {
    process.env[ENV] = '2027-05-01T00:00:00+04:00';
    expect(qrPromoEndsAt().toISOString()).toBe('2027-04-30T20:00:00.000Z');
    expect(isQrPromoActive(new Date('2027-04-15T12:00:00+04:00'))).toBe(true);
    process.env[ENV] = '2026-12-01T00:00:00Z';
    expect(isQrPromoActive(new Date('2026-12-19T12:00:00Z'))).toBe(false);
  });

  it('ignores a malformed value (no offset, not a date) and warns once per value', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const bad of ['2027-05-01', '2027-05-01T00:00:00', 'tomorrow', '2027-13-45T00:00:00Z']) {
      process.env[ENV] = bad;
      expect(qrPromoEndsAt().toISOString()).toBe('2027-03-31T20:00:00.000Z');
      expect(qrPromoEndsAt().toISOString()).toBe('2027-03-31T20:00:00.000Z');
    }
    expect(warn).toHaveBeenCalledTimes(4);
  });

  it('hands out a fresh Date, so a caller cannot move the cutoff for everyone', () => {
    const d = qrPromoEndsAt();
    d.setFullYear(2030);
    expect(qrPromoEndsAt().toISOString()).toBe('2027-03-31T20:00:00.000Z');
  });
});
