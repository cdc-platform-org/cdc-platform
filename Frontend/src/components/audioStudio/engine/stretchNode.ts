/**
 * Creates a Signalsmith Stretch node with the start-up guard (initGuard.ts): the one place the studio asks the library for
 * a node, for the live preview, the export and the stem renders alike. Throws StretchUnavailableError when the engine does
 * not start within STRETCH_INIT_TIMEOUT_MS; callers then carry on without pitch / speed or show the error.
 * After one failure the answer is remembered for the rest of the page's life, so opening a second file does not make the
 * user wait the full timeout again (reloading the page tries again).
 */
import SignalsmithStretch, { type StretchNode } from 'signalsmith-stretch';
import { guardInit, StretchUnavailableError, STRETCH_INIT_TIMEOUT_MS } from './initGuard';

export { StretchUnavailableError } from './initGuard';

let knownBroken: StretchUnavailableError | null = null;

/** True once a node failed to start in this page (the UI explains why key and speed are switched off). */
export const stretchKnownBroken = (): boolean => knownBroken !== null;

export async function createStretchNode(ctx: BaseAudioContext, timeoutMs = STRETCH_INIT_TIMEOUT_MS): Promise<StretchNode> {
  if (knownBroken) throw knownBroken;
  try {
    return await guardInit(() => SignalsmithStretch(ctx), timeoutMs);
  } catch (err) {
    if (err instanceof StretchUnavailableError) knownBroken = err;
    throw err;
  }
}
