// Small helpers shared by the Book Engine tabs: maps an API error to the right message for the admin.
import type { EngineCopy } from './engineCopy';

export function engineErrorMessage(err: unknown, c: EngineCopy): string {
  const e = err as { response?: { status?: number; data?: { message?: string; code?: string } } };
  const status = e.response?.status;
  if (status === 402) return `${c.capReached} (${e.response?.data?.code ?? ''})`.trim();
  if (status === 502) return c.failedBilled;
  if (status === 409) return e.response?.data?.message ?? c.conflict;
  return e.response?.data?.message ?? c.failed;
}
