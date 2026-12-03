/**
 * Knowledge curator - the optional search layer ("Layer B").
 * Exports: SearchProvider, SearchResultItem, getSearchProvider, braveProvider, tavilyProvider, MAX_SEARCH_RESULTS.
 *
 * Off by default. It is switched on by two environment variables: KNOWLEDGE_SEARCH_PROVIDER ("brave" or "tavily") and
 * KNOWLEDGE_SEARCH_API_KEY. A provider only ever ASKS: it is told to look on the allow-listed official domains
 * (a `site:` filter for Brave, `include_domains` for Tavily) and returns candidate links. Nothing it returns is trusted:
 * the curator filters every link against the allow-list again and fetches it through curatorFetch.ts like any other
 * page. The provider hosts are fixed constants, never taken from data. The request shapes follow each vendor's public
 * documentation and have not been run against the live services from this repository.
 */
export interface SearchResultItem {
  url: string;
  title: string;
}

export interface SearchProvider {
  name: 'brave' | 'tavily';
  search(query: string, domains: readonly string[]): Promise<SearchResultItem[]>;
}

export const MAX_SEARCH_RESULTS = 8;
const TIMEOUT_MS = 8_000;

type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const asItems = (list: unknown): SearchResultItem[] =>
  (Array.isArray(list) ? list : [])
    .map((item) => ({ url: String((item as { url?: unknown })?.url ?? ''), title: String((item as { title?: unknown })?.title ?? '').slice(0, 160) }))
    .filter((item) => item.url.startsWith('https://'))
    .slice(0, MAX_SEARCH_RESULTS);

export function braveProvider(apiKey: string, fetchImpl: FetchLike = fetch as unknown as FetchLike): SearchProvider {
  return {
    name: 'brave',
    async search(query, domains) {
      const sites = domains.slice(0, 12).map((domain) => `site:${domain}`).join(' OR ');
      const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(`${query} (${sites})`)}&count=${MAX_SEARCH_RESULTS}`;
      const res = await fetchImpl(url, { headers: { accept: 'application/json', 'x-subscription-token': apiKey }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`Brave search answered HTTP ${res.status}`);
      const body = (await res.json()) as { web?: { results?: unknown } };
      return asItems(body.web?.results);
    },
  };
}

export function tavilyProvider(apiKey: string, fetchImpl: FetchLike = fetch as unknown as FetchLike): SearchProvider {
  return {
    name: 'tavily',
    async search(query, domains) {
      const res = await fetchImpl('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ query, max_results: MAX_SEARCH_RESULTS, include_domains: domains.slice(0, 40) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Tavily search answered HTTP ${res.status}`);
      const body = (await res.json()) as { results?: unknown };
      return asItems(body.results);
    },
  };
}

/** The configured provider, or null (the default: only the registry is used). */
export function getSearchProvider(env: NodeJS.ProcessEnv = process.env): SearchProvider | null {
  const name = (env.KNOWLEDGE_SEARCH_PROVIDER ?? '').trim().toLowerCase();
  const key = (env.KNOWLEDGE_SEARCH_API_KEY ?? '').trim();
  if (!key) return null;
  if (name === 'brave') return braveProvider(key);
  if (name === 'tavily') return tavilyProvider(key);
  return null;
}
