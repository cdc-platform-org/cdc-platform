// Translation function for the Aia landing page: `ta(key)` returns the text the admin saved for the current site language
// (Admin -> AIA -> Settings -> Page texts, SiteContent "aia-texts") and otherwise the normal next-i18next translation, so with an
// empty database the page looks exactly as before. The overrides are fetched once per page load and shared by every block; while
// they load, or if the fetch fails, the built-in translations show (no flash of an error, no blocking).
// Only the `aiaLanding` namespace is overridable; any other namespace passes straight through to t().
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { getSiteContent } from '../services/siteContentService';
import { AIA_TEXTS_PAGE, fillAiaVars, normalizeAiaTexts, pickAiaOverride, type AiaTextOverrides } from '../utils/aiaTexts';

let shared: Promise<AiaTextOverrides> | null = null;
function loadOverrides(): Promise<AiaTextOverrides> {
  if (!shared) {
    shared = getSiteContent<unknown>(AIA_TEXTS_PAGE)
      .then((row) => normalizeAiaTexts(row?.content))
      .catch(() => { shared = null; return {}; }); // retry on the next mount
  }
  return shared;
}

export function useAiaText(ns = 'aiaLanding') {
  const { t } = useTranslation(ns);
  const { locale } = useRouter();
  const [overrides, setOverrides] = useState<AiaTextOverrides>({});
  useEffect(() => {
    if (ns !== 'aiaLanding') return;
    let alive = true;
    loadOverrides().then((o) => { if (alive) setOverrides(o); });
    return () => { alive = false; };
  }, [ns]);
  return useCallback((key: string, vars?: Record<string, string | number>): string => {
    const custom = ns === 'aiaLanding' ? pickAiaOverride(overrides, key, locale) : '';
    return custom ? fillAiaVars(custom, vars) : (t(key, vars) as string);
  }, [ns, overrides, locale, t]);
}
