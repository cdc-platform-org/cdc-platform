/** Mastery colour rule shared by the command-centre tabs: >= 80% green, below amber, no data neutral. */
import { MASTERY_TARGET } from './useMentorCommandData';

export function masteryTone(score: number | null): { text: string; badge: string; level: 'none' | 'ok' | 'remediation' } {
  if (score === null) return { text: 'text-cdc-muted', badge: 'bg-cdc-bg text-cdc-muted', level: 'none' };
  if (score >= MASTERY_TARGET) return { text: 'text-emerald-600', badge: 'bg-emerald-100 text-emerald-800', level: 'ok' };
  return { text: 'text-amber-600', badge: 'bg-amber-100 text-amber-800', level: 'remediation' };
}
