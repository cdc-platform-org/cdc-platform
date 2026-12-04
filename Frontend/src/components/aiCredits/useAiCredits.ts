// Loads the caller's credit status for the current paid 30-day period and lets a screen refresh it after an
// AI action (the server is the source of truth: spending happens there, this only reads).
// A refresh also tells every other mounted copy of this hook to reload (window event), so a balance shown in a
// header (e.g. the standalone CNC DXF app shell) follows what a tool below it just spent.
import { useCallback, useEffect, useState } from 'react';
import { getCreditStatus, type CreditStatus } from '../../services/aiCreditsService';

const CHANGED_EVENT = 'cdc:ai-credits-changed';

export function useAiCredits(enabled = true) {
  const [status, setStatus] = useState<CreditStatus | null>(null);

  const load = useCallback(async () => {
    if (!enabled) return null;
    try {
      const next = await getCreditStatus();
      setStatus(next);
      return next;
    } catch {
      return null; // not signed in or offline: the meter just stays hidden
    }
  }, [enabled]);

  const refresh = useCallback(async () => {
    const next = await load();
    // Listeners only load (never refresh), so this cannot loop.
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGED_EVENT));
    return next;
  }, [load]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const onChanged = () => { void load(); };
    window.addEventListener(CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(CHANGED_EVENT, onChanged);
  }, [load]);

  return { status, refresh };
}
