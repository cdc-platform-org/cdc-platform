/** Pure drip calendar. Hours are configurable editorial defaults, not measured peaks. */
export const MARKETS = {
  GE: { locale: 'ka', zone: 'Asia/Tbilisi', hour: 20 },
  US: { locale: 'en', zone: 'America/New_York', hour: 19 },
  EU: { locale: 'en', zone: 'Europe/Berlin', hour: 19 },
} as const;
export type Market = keyof typeof MARKETS;
export type Format = 'CAROUSEL' | 'REEL' | 'STORY' | 'IMAGE' | 'PIN';
export type Channel = 'FACEBOOK' | 'INSTAGRAM' | 'PINTEREST';
export const STAGES = [
  { stage: 'LAUNCH', offset: 0, format: 'CAROUSEL' },
  { stage: 'VIDEO_REACH', offset: 1, format: 'REEL' },
  { stage: 'EDUCATION', offset: 3, format: 'IMAGE' },
  { stage: 'REMINDER', offset: 6, format: 'IMAGE' },
] as const;

function parts(date: Date, zone: string) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(p => [p.type, p.value]));
  return { y: +values.year, m: +values.month, d: +values.day, h: +values.hour, min: +values.minute, s: +values.second };
}

export function localSlot(day: Date, zone: string, hour: number): Date {
  const desired = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour);
  let utc = desired;
  for (let i = 0; i < 4; i++) {
    const p = parts(new Date(utc), zone);
    const difference = desired - Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s);
    if (!difference) break;
    utc += difference;
  }
  return new Date(utc);
}

export function dripCalendar(market: Market, now = new Date()) {
  const { zone, hour: defaultHour } = MARKETS[market];
  const configured = Number(process.env[`CMO_${market}_POST_HOUR`] ?? defaultHour);
  const hour = Number.isInteger(configured) && configured >= 0 && configured <= 23 ? configured : defaultHour;
  const p = parts(now, zone);
  const anchor = new Date(Date.UTC(p.y, p.m - 1, p.d));
  if (localSlot(anchor, zone, hour).getTime() <= now.getTime() + 30 * 60_000) anchor.setUTCDate(anchor.getUTCDate() + 1);
  return STAGES.map(s => {
    const day = new Date(anchor);
    day.setUTCDate(day.getUTCDate() + s.offset);
    return { ...s, scheduledAt: localSlot(day, zone, hour) };
  });
}

export function destination(productId: string, etsyListingId: string | null, market: Market): string | null {
  if (market !== 'GE' && !etsyListingId) return null;
  const url = new URL(market === 'GE'
    ? `/store/${encodeURIComponent(productId)}`
    : `https://www.etsy.com/listing/${encodeURIComponent(etsyListingId!)}`,
  process.env.FRONTEND_URL || 'https://cdc.org.ge');
  url.searchParams.set('utm_source', 'cdc_cmo');
  url.searchParams.set('utm_medium', 'social');
  url.searchParams.set('utm_campaign', `studio_${market.toLowerCase()}`);
  return url.toString();
}
