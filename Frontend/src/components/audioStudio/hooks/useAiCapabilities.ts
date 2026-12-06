/**
 * What the server-side AI helpers (stem separation, lyrics timing) offer right now, and what they cost the signed-in user.
 * Asked lazily: the panels that need it call ensure() when they appear, so a visit that never opens them makes no request.
 * `unreachable` (no answer, not signed in) and a helper that is not switched on simply hide the AI buttons; the studio itself
 * never depends on any of this. The calls are services/audioStudioService.ts.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getCapabilities, type StudioCapabilities } from '../../../services/audioStudioService';

export interface CapabilitiesState {
  status: 'idle' | 'loading' | 'ready' | 'unreachable';
  caps: StudioCapabilities | null;
}

/** A second panel asking within this time reuses the answer. */
const FRESH_MS = 30_000;
/** How soon a stem service that was found down is looked at again. */
const WORKER_RECHECK_MS = 20_000;

export function useAiCapabilities() {
  const [state, setState] = useState<CapabilitiesState>({ status: 'idle', caps: null });
  const loadedAt = useRef(0);
  const inFlight = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setState((previous) => (previous.caps ? previous : { status: 'loading', caps: null }));
    try {
      const caps = await getCapabilities();
      loadedAt.current = Date.now();
      if (alive.current) setState({ status: 'ready', caps });
    } catch {
      if (alive.current) setState((previous) => ({ status: 'unreachable', caps: previous.caps }));
    } finally {
      inFlight.current = false;
    }
  }, []);

  const ensure = useCallback(() => {
    if (Date.now() - loadedAt.current > FRESH_MS) void refresh();
  }, [refresh]);

  // A worker that was found down (it may just have been waking from zero) is asked about again now and then. The answer comes from
  // the server's memory of real jobs and never wakes the GPU, so this costs nothing.
  const down = state.caps?.stems.reason === 'WORKER_DOWN';
  useEffect(() => {
    if (!down) return undefined;
    const id = setTimeout(() => void refresh(), WORKER_RECHECK_MS);
    return () => clearTimeout(id);
  }, [down, state, refresh]);

  return { ...state, ensure, refresh };
}

export type AiCapabilities = ReturnType<typeof useAiCapabilities>;
