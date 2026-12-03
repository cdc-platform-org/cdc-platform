/**
 * Knowledge curator - "is this link real?" for sourceUrl and officialInstallUrl.
 * Exports: LinkCheck, LinkValidator, validateOfficialLink.
 *
 * A link is accepted only when it is https on an allow-listed official host (every redirect hop too), the address
 * behind it is public, and a real request answers 2xx (curatorFetch.ts, mode "status"). Nothing is ever taken on
 * trust: not from the model, not from a search engine, not from an admin's edit. The result carries the time of the
 * check, which becomes verifiedAt / freshnessCheckedAt on the document.
 */
import { CuratorFetchError, Transport, fetchPublicPage } from './curatorFetch';

export interface LinkCheck {
  ok: boolean;
  /** The address after redirects (still on the allow-list), when ok. */
  finalUrl: string | null;
  status: number | null;
  /** Why it was refused: a machine code and a short message. */
  reason: string | null;
  checkedAt: Date;
}

export type LinkValidator = (url: string) => Promise<LinkCheck>;

export const validateOfficialLink: (url: string, transport?: Transport) => Promise<LinkCheck> = async (url, transport) => {
  const checkedAt = new Date();
  try {
    const page = await fetchPublicPage(url, { mode: 'status' }, transport);
    return { ok: true, finalUrl: page.finalUrl, status: page.status, reason: null, checkedAt };
  } catch (err) {
    if (err instanceof CuratorFetchError) return { ok: false, finalUrl: null, status: err.status, reason: `${err.code}: ${err.message}`, checkedAt };
    return { ok: false, finalUrl: null, status: null, reason: 'NETWORK: unexpected error', checkedAt };
  }
};
