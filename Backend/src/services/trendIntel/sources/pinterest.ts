/**
 * Trend source (c) — Pinterest Trends API v5 (trends/keywords/{region}/top/{type}).
 * Exports: collectPinterestSignals, PinterestTrend.
 *
 * Only when PINTEREST_ACCESS_TOKEN is set (an approved Pinterest app with
 * the trends scope); otherwise the source is reported "off". Region from
 * PINTEREST_TREND_REGION (default US).
 */
export interface PinterestTrend {
  keyword: string;
  type: 'growing' | 'seasonal';
  growthWow?: number;
  growthMom?: number;
  growthYoy?: number;
}

const INTERESTS = 'art,design,diy_and_crafts,home_decor,education,holidays_and_events';

export async function collectPinterestSignals(
  deps: { fetchImpl?: typeof fetch; token?: string; region?: string } = {}
): Promise<{ status: 'on' | 'off' | 'error'; signals: PinterestTrend[]; error?: string }> {
  const token = (deps.token ?? process.env.PINTEREST_ACCESS_TOKEN ?? '').trim();
  if (!token) return { status: 'off', signals: [] };
  const region = (deps.region ?? process.env.PINTEREST_TREND_REGION ?? 'US').trim() || 'US';
  const doFetch = deps.fetchImpl ?? fetch;
  const signals: PinterestTrend[] = [];
  for (const type of ['growing', 'seasonal'] as const) {
    try {
      const url = `https://api.pinterest.com/v5/trends/keywords/${encodeURIComponent(region)}/top/${type}?${new URLSearchParams({ interests: INTERESTS, limit: '25' })}`;
      const res = await doFetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
      if (!res.ok) return { status: 'error', signals, error: `Pinterest HTTP ${res.status}` };
      const body = (await res.json()) as { trends?: Array<{ keyword: string; pct_growth_wow?: number; pct_growth_mom?: number; pct_growth_yoy?: number }> };
      for (const t of body.trends ?? []) signals.push({ keyword: t.keyword, type, growthWow: t.pct_growth_wow, growthMom: t.pct_growth_mom, growthYoy: t.pct_growth_yoy });
    } catch (err) {
      return { status: 'error', signals, error: err instanceof Error ? err.message : String(err) };
    }
  }
  return { status: 'on', signals };
}
