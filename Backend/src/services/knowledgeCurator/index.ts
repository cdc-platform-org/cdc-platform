/**
 * Knowledge curator - public entry point.
 *
 * An agent that drafts knowledge-base entries from OFFICIAL, PUBLIC sources only, with every link verified for real
 * and nothing published without an admin:
 *   urlGuard.ts         which URLs may be touched at all (https, allow-listed host, no IP, no credentials)
 *   sourceRegistry.ts   Layer A: the Verified Source Registry (official download / documentation pages) + the allow-list
 *   searchProviders.ts  Layer B (optional, env): a search engine limited to the allow-listed domains
 *   curatorFetch.ts     the only network door: SSRF-safe, every redirect hop re-checked, size / time limited
 *   linkValidator.ts    "does this link really answer 200?" for sourceUrl / officialInstallUrl
 *   prompts.ts          the note prompt + the checks a note must pass (no address, no price, no copied text)
 *   curatorAgent.ts     one run for one topic -> DRAFT documents
 *   freshness.ts        the 7-day "check for updates" of every link
 * Callers: routes/admin/adminKnowledgeLibrary.ts (the admin panel), services/knowledgeBase/documents.ts (link checks).
 */
export { curateTopic, DEFAULT_MAX_PAGES, HARD_MAX_PAGES, RUN_DEADLINE_MS } from './curatorAgent';
export type { CuratorDeps, CuratorRunInput, CuratorRunResult, MaterialType } from './curatorAgent';
export { MAX_MEDIA_PER_RUN } from './mediaDrafts';
export { assertFreshnessIdle, checkFreshness, FRESHNESS_CYCLE_DAYS, MAX_CHECKS_PER_RUN } from './freshness';
export type { FreshnessResult } from './freshness';
export { validateOfficialLink } from './linkValidator';
export type { LinkCheck, LinkValidator } from './linkValidator';
export { ALLOWED_DOMAINS, AUTO_VERIFY_HOSTS, SOURCE_REGISTRY, isAutoVerifyUrl, isOfficialUrl, isOfficialUrlForTool, matchRegistry } from './sourceRegistry';
export { getSearchProvider } from './searchProviders';
