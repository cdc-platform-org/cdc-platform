/**
 * @fileoverview Runs the send queue in the background so an admin's "Publish" request never waits for e-mails.
 *
 * One drain loop per process: kickDispatch() starts it if it is idle, or asks the running one to go round once
 * more (so rows queued while it was finishing are not missed). Several processes (or a cron call) may drain at the
 * same time; the atomic claim in queue.ts keeps that safe. `track` remembers the in-flight work so a test (or a
 * graceful shutdown) can `await drainUpdateNotifications()`.
 */
import { processDue } from './queue';

let loop: Promise<void> | null = null;
let runAgain = false;
const inFlight = new Set<Promise<unknown>>();

export function kickDispatch(): Promise<void> {
  if (loop) {
    runAgain = true;
    return loop;
  }
  loop = (async () => {
    do {
      runAgain = false;
      await processDue();
    } while (runAgain);
  })()
    .catch((error) => console.error('[updateNotifications] dispatch loop failed:', error))
    .finally(() => {
      loop = null;
    });
  return loop;
}

/** Fire-and-forget with bookkeeping: errors are logged, never thrown into the request that triggered the work. */
export function track(work: Promise<unknown>): void {
  const guarded = work
    .catch((error) => console.error('[updateNotifications] background job failed:', error))
    .finally(() => inFlight.delete(guarded));
  inFlight.add(guarded);
}

/** Resolves when all work started so far (fan-out and sending) has finished. */
export async function drainUpdateNotifications(): Promise<void> {
  while (inFlight.size > 0) await Promise.all([...inFlight]);
  if (loop) await loop;
}
