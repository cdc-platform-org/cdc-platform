// Loads the caller's credit status once, keeps a per-minute countdown, and lets a screen refresh it after an
// AI action (the server is the source of truth: spending happens there, this only reads).
import { useCallback, useEffect, useState } from 'react';
import { getCreditStatus, type CreditStatus } from '../../services/aiCreditsService';

export function useAiCredits(enabled = true) {
  const [status, setStatus] = useState<CreditStatus | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const refresh = useCallback(async () => {
    if (!enabled) return null;
    try {
      const next = await getCreditStatus();
      setStatus(next);
      setSecondsLeft(next.resetsInSeconds);
      return next;
    } catch {
      return null; // not signed in or offline: the meter just stays hidden
    }
  }, [enabled]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!status) return;
    const timer = setInterval(() => setSecondsLeft((s) => (s <= 1 ? (void refresh(), 0) : s - 1)), 1000);
    return () => clearInterval(timer);
  }, [status, refresh]);

  return { status, secondsLeft, refresh };
}
