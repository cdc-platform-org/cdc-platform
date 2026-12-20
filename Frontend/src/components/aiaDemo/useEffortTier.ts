// The AI effort tier of the Aia chat (auto / fast / deep - Backend services/ai/aiQuotaService.ts): the user's
// pick (kept in localStorage), the tier list the server sends with every answer, and the one-time
// "answered by the fast model" pill. A deep request past its quota is answered by the fast model and the
// answer says so (`fallbackApplied`); the pill then shows once and stays hidden until deep is back. While
// deep is used up this hook re-reads the list just after `resetAt`, so the option comes back by itself.
// useAiaDemo.ts wires it into the turns; the picker and the pill are in EffortTierPicker.tsx.
import { useCallback, useEffect, useRef, useState } from 'react';
import { EFFORT_TIERS, EffortMeta, EffortTier, EffortTierStatus, getEffortStatus } from '../../services/aiaDemoService';

const STORAGE_KEY = 'aia.effortTier';
const PILL_MS = 8000;
// setTimeout cannot wait longer than ~24.8 days; a reset further out is simply re-checked then.
const MAX_TIMER_MS = 2_147_000_000;
// A reset time the browser clock already passed (clocks apart) is asked again at this pace, not in a tight loop.
const RECHECK_MS = 30_000;

const isTier = (value: unknown): value is EffortTier => typeof value === 'string' && (EFFORT_TIERS as string[]).includes(value);

export interface FallbackNotice {
  resetAt: string | null;
}

export function useEffortTier() {
  const [tier, setTier] = useState<EffortTier>('auto');
  const [statuses, setStatuses] = useState<EffortTierStatus[]>([]);
  const [fallbackNotice, setFallbackNotice] = useState<FallbackNotice | null>(null);
  const [recheck, setRecheck] = useState(0);
  /** For async callers that must send the latest pick, not the one of the render they started in. */
  const tierRef = useRef<EffortTier>('auto');
  // Once per used-up period: set when the pill was shown, cleared when the server reports deep available again.
  const noticeShownRef = useRef(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (isTier(saved)) {
        tierRef.current = saved;
        setTier(saved);
      }
    } catch {
      // Storage blocked (private mode): the default "auto" stays.
    }
  }, []);

  const select = useCallback((next: EffortTier) => {
    tierRef.current = next;
    setTier(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // not kept across visits - still used for this one
    }
  }, []);

  const applyStatuses = useCallback((list?: EffortTierStatus[] | null) => {
    if (!Array.isArray(list)) return;
    setStatuses(list);
    if (list.find((s) => s.tier === 'deep')?.available) {
      noticeShownRef.current = false;
      setFallbackNotice(null);
    }
  }, []);

  /** After every answer: the fresh list first, then the pill if this answer was a deep -> fast fallback. */
  const applyEffort = useCallback(
    (meta: EffortMeta | null | undefined, list?: EffortTierStatus[] | null) => {
      applyStatuses(list);
      if (meta?.fallbackApplied && !noticeShownRef.current) {
        noticeShownRef.current = true;
        setFallbackNotice({ resetAt: meta.resetAt });
      }
    },
    [applyStatuses]
  );

  const dismissFallback = useCallback(() => setFallbackNotice(null), []);

  // The pill is a quiet hint, not a dialog: it goes away by itself.
  useEffect(() => {
    if (!fallbackNotice) return;
    const timer = setTimeout(() => setFallbackNotice(null), PILL_MS);
    return () => clearTimeout(timer);
  }, [fallbackNotice]);

  const deep = statuses.find((s) => s.tier === 'deep');
  const deepAvailable = deep?.available ?? true;
  const deepResetAt = deep?.resetAt ?? null;

  // Deep used up: ask the server again 1 s after it frees up (the server clock decides, hence the margin).
  useEffect(() => {
    if (deepAvailable || !deepResetAt) return;
    const wait = new Date(deepResetAt).getTime() - Date.now();
    const delay = wait > 0 ? Math.min(wait + 1000, MAX_TIMER_MS) : RECHECK_MS;
    const timer = setTimeout(() => {
      getEffortStatus()
        .then(applyStatuses)
        .catch(() => undefined)
        .finally(() => setRecheck((n) => n + 1));
    }, delay);
    return () => clearTimeout(timer);
  }, [deepAvailable, deepResetAt, recheck, applyStatuses]);

  return { tier, tierRef, statuses, fallbackNotice, select, applyStatuses, applyEffort, dismissFallback };
}

export type EffortTierState = ReturnType<typeof useEffortTier>;
