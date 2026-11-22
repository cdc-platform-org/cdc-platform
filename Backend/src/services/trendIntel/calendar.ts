/**
 * Trend intelligence — seasonal calendar: holidays and seasons 6–8 weeks
 * ahead for Georgia, the US and the EU (buyers of printables plan early).
 * Exports: CalendarEvent, upcomingEvents, westernEaster, orthodoxEaster.
 *
 * A code table, no API. Moving feasts (Easter, US Mother's/Father's Day,
 * Thanksgiving) are computed. Used by ./index.ts and by
 * productAgent/trends.ts (upcomingOccasions) for the weekly briefs.
 */
export type Region = 'GE' | 'US' | 'EU' | 'GLOBAL';

export interface CalendarEvent {
  name: string;
  region: Region;
  date: string; // YYYY-MM-DD
  daysAway: number;
  // What sells for it, a hint for the brief writer.
  hint: string;
}

type Rule = { name: string; region: Region; hint: string; at: (year: number) => Date };

const fixed = (month: number, day: number) => (y: number) => new Date(Date.UTC(y, month - 1, day));
// n-th weekday (0 = Sunday) of a month; n = -1 means the last one.
const nthWeekday = (month: number, weekday: number, n: number) => (y: number) => {
  if (n > 0) {
    const first = new Date(Date.UTC(y, month - 1, 1));
    return new Date(Date.UTC(y, month - 1, 1 + ((weekday - first.getUTCDay() + 7) % 7) + (n - 1) * 7));
  }
  const last = new Date(Date.UTC(y, month, 0));
  return new Date(Date.UTC(y, month - 1, last.getUTCDate() - ((last.getUTCDay() - weekday + 7) % 7)));
};

// Anonymous Gregorian algorithm (Meeus/Jones/Butcher).
export function westernEaster(y: number): Date {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(y, month - 1, day));
}

// Julian computus, shifted to the Gregorian calendar (+13 days, 1900–2099).
export function orthodoxEaster(y: number): Date {
  const a = y % 4, b = y % 7, c = y % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31), day = ((d + e + 114) % 31) + 1;
  return new Date(Date.UTC(y, month - 1, day + 13));
}

const RULES: Rule[] = [
  { name: 'New Year (ახალი წელი)', region: 'GE', hint: 'biggest gifting and decor season in Georgia; planners, calendars, cards', at: fixed(1, 1) },
  { name: 'Orthodox Christmas (შობა)', region: 'GE', hint: 'religious and winter decor, cards', at: fixed(1, 7) },
  { name: "Valentine's Day", region: 'GLOBAL', hint: 'love prints, cards, couple coloring pages, mugs', at: fixed(2, 14) },
  { name: 'Mother’s Day in Georgia (დედის დღე)', region: 'GE', hint: 'floral prints, cards, mugs', at: fixed(3, 3) },
  { name: 'International Women’s Day', region: 'GE', hint: 'very popular in Georgia; floral and feminine art', at: fixed(3, 8) },
  { name: "St Patrick's Day", region: 'US', hint: 'green, clover, party printables', at: fixed(3, 17) },
  { name: 'Easter (Western)', region: 'EU', hint: 'spring pastel, bunnies, egg-hunt and coloring pages', at: westernEaster },
  { name: 'Orthodox Easter (აღდგომა)', region: 'GE', hint: 'red eggs, spring, church art', at: orthodoxEaster },
  { name: 'Independence Day of Georgia', region: 'GE', hint: 'Georgian flag and heritage art', at: fixed(5, 26) },
  { name: "Mother's Day (US)", region: 'US', hint: 'peak for floral prints, mugs, tote bags, coloring books for moms', at: nthWeekday(5, 0, 2) },
  { name: 'Graduation season', region: 'US', hint: 'grad party signs, gifts, motivational prints', at: fixed(5, 25) },
  { name: "Children’s Day / summer holidays (GE)", region: 'GE', hint: 'kids activity and coloring books', at: fixed(6, 1) },
  { name: "Father's Day (US)", region: 'US', hint: 'mugs, t-shirts, vintage/retro prints', at: nthWeekday(6, 0, 3) },
  { name: 'Back to school', region: 'GLOBAL', hint: 'planners, classroom decor, worksheets, stickers', at: fixed(8, 20) },
  { name: 'Start of school year (GE)', region: 'GE', hint: 'planners and study printables', at: fixed(9, 15) },
  { name: 'Tbilisoba and harvest (რთველი)', region: 'GE', hint: 'grapes, autumn, Tbilisi art', at: fixed(10, 20) },
  { name: 'Halloween', region: 'US', hint: 'spooky-cute art, coloring pages, party printables, stickers', at: fixed(10, 31) },
  { name: 'Thanksgiving (US)', region: 'US', hint: 'autumn and gratitude decor', at: nthWeekday(11, 4, 4) },
  { name: 'Black Friday / Cyber Monday', region: 'GLOBAL', hint: 'bundles and discounts sell best', at: (y) => new Date(nthWeekday(11, 4, 4)(y).getTime() + 86_400_000) },
  { name: 'Christmas (Western)', region: 'EU', hint: 'Christmas decor, cards, gift tags, mug wraps, coloring books', at: fixed(12, 25) },
];

const SEASONS: Array<{ name: string; month: number; day: number; hint: string }> = [
  { name: 'Spring', month: 3, day: 20, hint: 'pastel florals, botanical prints' },
  { name: 'Summer', month: 6, day: 21, hint: 'coastal, citrus, travel posters' },
  { name: 'Autumn', month: 9, day: 22, hint: 'warm palettes, cozy aesthetic, harvest' },
  { name: 'Winter', month: 12, day: 21, hint: 'winter landscapes, cozy interiors, holiday decor' },
];

export function upcomingEvents(now = new Date(), weeksAhead = 8, region?: Region): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  const consider = (name: string, reg: Region, hint: string, d: Date) => {
    const daysAway = Math.round((d.getTime() - now.getTime()) / 86_400_000);
    if (daysAway >= -3 && daysAway <= weeksAhead * 7 && (!region || reg === region || reg === 'GLOBAL')) {
      out.push({ name, region: reg, hint, date: d.toISOString().slice(0, 10), daysAway: Math.max(0, daysAway) });
    }
  };
  for (const year of [now.getUTCFullYear(), now.getUTCFullYear() + 1]) {
    for (const r of RULES) consider(r.name, r.region, r.hint, r.at(year));
    for (const s of SEASONS) consider(`${s.name} begins`, 'GLOBAL', s.hint, new Date(Date.UTC(year, s.month - 1, s.day)));
  }
  return out.sort((a, b) => a.daysAway - b.daysAway);
}
