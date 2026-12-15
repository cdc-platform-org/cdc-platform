/**
 * Start-up guards for the audio engine. The AudioWorklets (and Signalsmith Stretch's WebAssembly inside one) can fail to
 * start in an old Safari or a locked-down browser WITHOUT ever rejecting: the promise just never settles, so loading would
 * stay "busy" for ever. `withDeadline` turns "never" into an error after a fixed wait, and throws away a result that arrives
 * after the deadline. Pure and dependency-free so it is unit-tested in Node.
 */

export const STRETCH_INIT_TIMEOUT_MS = 10_000;
export const WORKLET_INIT_TIMEOUT_MS = 10_000;

/** The pitch / speed engine did not start. The editor still works without it (no key or speed change). */
export class StretchUnavailableError extends Error {
  constructor(readonly reason: 'timeout' | 'failed') {
    super(reason === 'timeout' ? 'The stretch engine did not start in time.' : 'The stretch engine could not start.');
    this.name = 'StretchUnavailableError';
  }
}

/** The essential processing nodes (limiter, vocal remover) did not start: nothing can be played or exported. */
export class EngineStartError extends Error {
  constructor(readonly reason: 'timeout' | 'failed') {
    super(reason === 'timeout' ? 'The audio engine did not start in time.' : 'The audio engine could not start.');
    this.name = 'EngineStartError';
  }
}

/**
 * Runs `start()`; resolves with its result, or rejects with `onFail(...)` after `timeoutMs` (or when start() itself fails).
 * A result that arrives after the deadline is handed to `discardLate` so it can be cleaned up instead of leaking.
 */
export async function withDeadline<T>(
  start: () => Promise<T>,
  timeoutMs: number,
  onFail: (reason: 'timeout' | 'failed') => Error,
  discardLate?: (late: T) => void,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  let pending: Promise<T>;
  try {
    pending = start();
  } catch {
    throw onFail('failed');
  }
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { timedOut = true; reject(onFail('timeout')); }, timeoutMs);
  });
  try {
    return await Promise.race([pending, deadline]);
  } catch (err) {
    throw timedOut ? err : onFail('failed');
  } finally {
    clearTimeout(timer);
    if (timedOut) pending.then((late) => discardLate?.(late), () => undefined);
  }
}

/** Starts a stretch node under the deadline; a node that turns up late is disconnected. */
export function guardInit<T extends { disconnect?: () => void }>(start: () => Promise<T>, timeoutMs = STRETCH_INIT_TIMEOUT_MS): Promise<T> {
  return withDeadline(start, timeoutMs, (reason) => new StretchUnavailableError(reason), (late) => late.disconnect?.());
}
