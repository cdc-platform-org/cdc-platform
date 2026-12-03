// Loads the caller's credit status for the current paid 30-day period and lets a screen refresh it after an
// AI action (the server is the source of truth: spending happens there, this only reads).
import { useCallback, useEffect, useState } from 'react';
import { getCreditStatus, type CreditStatus } from '../../services/aiCreditsService';

export function useAiCredits(enabled = true) {
  const [status, setStatus] = useState<CreditStatus | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) return null;
    try {
      const next = await getCreditStatus();
      setStatus(next);
      return next;
    } catch {
      return null; // not signed in or offline: the meter just stays hidden
    }
  }, [enabled]);

  useEffect(() => { void refresh(); }, [refresh]);

  return { status, refresh };
}
