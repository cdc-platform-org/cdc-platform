// Lazy per-locale loader for AI tool usage rules (see ./types.ts for the
// data contract and how to add a tool). Falls back to English.
import { useEffect, useState } from 'react';
import type { ToolRulesLocale } from './types';

export type { ToolRulesLocale, ToolUsageRuleSet } from './types';

const loaders: Record<string, () => Promise<{ default: ToolRulesLocale }>> = {
  en: () => import('./en'),
  ka: () => import('./ka'),
  de: () => import('./de'),
  es: () => import('./es'),
  fr: () => import('./fr'),
  uk: () => import('./uk'),
  tr: () => import('./tr'),
  az: () => import('./az'),
  hy: () => import('./hy'),
};

const cache = new Map<string, ToolRulesLocale>();
const keyFor = (locale: string | undefined) => (locale && loaders[locale] ? locale : 'en');

export async function loadToolRules(locale: string | undefined): Promise<ToolRulesLocale> {
  const key = keyFor(locale);
  const hit = cache.get(key);
  if (hit) return hit;
  const rules = (await loaders[key]()).default;
  cache.set(key, rules);
  return rules;
}

export function useToolRules(locale: string | undefined): ToolRulesLocale | null {
  const [rules, setRules] = useState<ToolRulesLocale | null>(() => cache.get(keyFor(locale)) ?? null);
  useEffect(() => {
    let active = true;
    loadToolRules(locale).then(value => { if (active) setRules(value); }).catch(() => { /* rules are optional */ });
    return () => { active = false; };
  }, [locale]);
  return rules;
}
