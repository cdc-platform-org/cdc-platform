// Public read of the market-intelligence list: GET /api/market-professions?lang=ka|en (no sign-in). Only professions an admin (or the agent's
// autoPublish switch) has published come back. The answer goes through normalizeMarketProfessions (utils/marketProfessions.ts) because it is
// untrusted data. Any failure (endpoint not live yet, offline, rate limit) gives an empty list: the block is simply not shown, nothing else breaks.
// A good answer is kept in memory for a few minutes (and a request still in flight is shared) so the home page and /skill-test do not ask
// twice in one visit; a failure is never kept, the next visit asks again.
import apiClient from './apiClient';
import { normalizeMarketProfessions, type MarketProfession } from '../utils/marketProfessions';

const TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, { at: number; list: Promise<MarketProfession[]> }>();

export function fetchMarketProfessions(lang: 'ka' | 'en'): Promise<MarketProfession[]> {
  const hit = cache.get(lang);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.list;
  const list = apiClient
    .get<{ data?: { professions?: unknown } }>('/market-professions', { params: { lang } })
    .then((res) => normalizeMarketProfessions(res.data?.data?.professions))
    .catch(() => {
      cache.delete(lang);
      return [] as MarketProfession[];
    });
  cache.set(lang, { at: Date.now(), list });
  return list;
}
