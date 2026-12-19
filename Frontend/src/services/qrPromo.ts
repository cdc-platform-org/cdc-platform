// LEGO QR freemium copy and the launch promo's date, without any import so it can be unit-tested in Node (e2e/tools/qr-freemium-unit.spec.ts).
// The server decides (Backend services/payments/qrPromo.ts, env LEGO_QR_PROMO_UNTIL): the signed-in tool gets the real cutoff with the
// billing status and the tool page asks GET /payments/qr-code/promo; QR_PROMO_DEFAULT_ENDS_AT is only the fallback until that answer
// arrives (a backend test keeps the two defaults equal). The badge text is built from the date, so moving the cutoff by env keeps it true.
// Rules shown here: link and photo QR codes are always free (with the CDC corner button on the photo page); until the cutoff every code
// is; removing the CDC button is Premium (a plan) from day one.

/** First moment after the promo: 1 April 2027 00:00 Tbilisi time = free through 31 March. */
export const QR_PROMO_DEFAULT_ENDS_AT = '2027-04-01T00:00:00+04:00';
const TBILISI_OFFSET_MS = 4 * 60 * 60 * 1000; // UTC+4, no daylight saving

export type QrLang = 'ka' | 'en';
export interface QrPromoState { active: boolean; endsAt: string }

/** Client clock; only decides what the page shows before the server answers. */
export const isQrPromoActive = (now: number = Date.now(), endsAt: string = QR_PROMO_DEFAULT_ENDS_AT): boolean => now < Date.parse(endsAt);

// "until <month>": Georgian adds -მდე to the month's stem (მარტი -> მარტამდე, სექტემბერი -> სექტემბრამდე).
const KA_UNTIL = ['იანვრამდე', 'თებერვლამდე', 'მარტამდე', 'აპრილამდე', 'მაისამდე', 'ივნისამდე', 'ივლისამდე', 'აგვისტომდე', 'სექტემბრამდე', 'ოქტომბრამდე', 'ნოემბრამდე', 'დეკემბრამდე'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The promo's last day in Tbilisi: the day before the cutoff moment ("31 მარტამდე" for 2027-04-01T00:00+04:00). */
export function qrPromoLastDay(endsAt: string = QR_PROMO_DEFAULT_ENDS_AT): { day: number; month: number } | null {
  const ms = Date.parse(endsAt);
  if (!Number.isFinite(ms)) return null;
  const last = new Date(ms - 1 + TBILISI_OFFSET_MS);
  return { day: last.getUTCDate(), month: last.getUTCMonth() };
}

/** "ყველა QR კოდი უფასოა 31 მარტამდე" / "All QR codes free until March 31". */
export function qrPromoLabel(endsAt: string, lang: QrLang): string {
  const d = qrPromoLastDay(endsAt) ?? qrPromoLastDay(QR_PROMO_DEFAULT_ENDS_AT)!;
  return lang === 'ka' ? `ყველა QR კოდი უფასოა ${d.day} ${KA_UNTIL[d.month]}` : `All QR codes free until ${EN_MONTHS[d.month]} ${d.day}`;
}

/** Always true, also after the promo (Backend qrCodeAccess.ts QR_BASE_KINDS). */
export const QR_FREE_BASE_LABEL: Record<QrLang, string> = { ka: 'ბმულისა და ფოტოების QR კოდები უფასოა', en: 'Link & photo QR codes are free' };
export const QR_PREMIUM_LABEL: Record<QrLang, string> = { ka: 'Premium: CDC ღილაკის გარეშე, ვიდეო, მეტი საცავი', en: 'Premium: no CDC button, video, more storage' };
