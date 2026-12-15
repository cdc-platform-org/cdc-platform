// Free diagnostic, goal flow - which message the page shows for a failed API call (pure, so it can be tested without a browser).
// The Backend answers with a stable `code` (routes/skillDiagnostic.ts, services/skillDiagnostic/goalService.ts); the returned value is a key of
// the `skillTest` namespace, resolved by the caller with t().
interface ApiFailure {
  response?: { status?: number; data?: { code?: string } };
}

export function goalErrorKey(err: unknown): string {
  const response = (err as ApiFailure | null)?.response;
  if (!response) return 'goal.errors.network';
  const code = response.data?.code;
  if (code === 'IP_DAILY_LIMIT') return 'goal.errors.ipDaily';
  if (code === 'DAILY_CEILING' || code === 'AI_BUSY') return 'goal.errors.busy';
  if (code === 'AI_UNAVAILABLE') return 'goal.errors.unavailable';
  if (code === 'GOAL_NOT_SUITABLE') return 'goal.errors.notSuitable';
  if (code === 'BAD_SESSION') return 'goal.errors.expired';
  if (response.status === 429) return 'goal.errors.tooMany'; // the hourly per-address limiter answers 429 without a code
  if (response.status === 400) return 'goal.errors.invalid';
  return 'goal.errors.failed';
}
