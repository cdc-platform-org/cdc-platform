/**
 * The AI stem separation job, from the user's side: send the song, follow the job, fetch the six stems and hand them to the stem
 * mixer as if the user had picked them. Credits are taken by the server when the job starts and returned by it when the job
 * fails (the answer says so: `refunded`). Once a job is paid for, every later failure (lost connection, a stem that did not
 * download, a browser that could not open them) can be resumed without paying again. Lives in StudioWorkspace, so the job keeps
 * going while the user looks at another mode.
 * Calls: services/audioStudioService.ts. Pure parts: stems/aiStems.ts.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { downloadStem, finishStemJob, getStemJob, startStemJob, studioErrorOf, type AiStemName, type StemJobState } from '../../../services/audioStudioService';
import { AI_STEM_TRACK, asStemError, percent, stemFileName, usableStems, type AiStemError } from '../stems/aiStems';
import { songNameOf } from '../stems/stemNames';
import { songSeconds } from '../stems/songLength';
import type { TrackKey } from '../stems/types';
import type { AiCapabilities } from './useAiCapabilities';
import type { StemStudio } from './useStemStudio';

export type AiStemsPhase = 'idle' | 'sending' | 'working' | 'fetching';

export interface AiStemsFailure {
  code: AiStemError;
  /** The server gave the credits back (the job failed after it was paid for). */
  refunded: boolean;
  /** The job is paid for and may still deliver: trying again costs nothing. */
  canResume: boolean;
}

const POLL_MS = 2500;
/** A song takes a minute or two on the GPU; this is for a worker that never answers. */
const GIVE_UP_MS = 25 * 60 * 1000;
const MAX_POLL_FAILURES = 6;

/** Thrown inside the job to stop it with a message; never leaves this file. */
class Stop extends Error {
  constructor(readonly code: AiStemError, readonly refunded = false) { super(code); }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

const isAbort = (err: unknown) => (err instanceof DOMException && err.name === 'AbortError') || (err as { code?: string })?.code === 'ERR_CANCELED';

/** A job that has been paid for: where to find it, and what has been fetched of it so far. */
interface Job {
  token: string;
  songName: string;
  /** Known once the worker reports the job done. */
  names: AiStemName[] | null;
  files: Map<AiStemName, File>;
}

const SAVED_JOB_KEY = 'cdc-audio-studio-ai-stems-job';

function saveJob(job: Job | null): void {
  try {
    if (job) window.sessionStorage.setItem(SAVED_JOB_KEY, JSON.stringify({ token: job.token, songName: job.songName }));
    else window.sessionStorage.removeItem(SAVED_JOB_KEY);
  } catch {
    // storage blocked (private mode): the job simply is not kept across a reload
  }
}

function loadJob(): Job | null {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(SAVED_JOB_KEY) ?? 'null') as { token?: unknown; songName?: unknown } | null;
    if (!saved || typeof saved.token !== 'string' || saved.token.length === 0 || saved.token.length > 2048) return null;
    return { token: saved.token, songName: typeof saved.songName === 'string' ? saved.songName.slice(0, 120) : 'song', names: null, files: new Map() };
  } catch {
    return null;
  }
}

export function useAiStems(stems: StemStudio, capabilities: AiCapabilities) {
  const stemsRef = useRef(stems);
  stemsRef.current = stems;
  const capabilitiesRef = useRef(capabilities);
  capabilitiesRef.current = capabilities;

  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<AiStemsPhase>('idle');
  const [percentDone, setPercentDone] = useState(0);
  const [fetched, setFetched] = useState({ done: 0, total: 0 });
  const [failure, setFailure] = useState<AiStemsFailure | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const jobRef = useRef<Job | null>(null);
  const running = useRef(false);

  /** The paid job, kept in this tab's sessionStorage too: a reload or a closed panel can pick the job up again instead of losing it. */
  const setJob = useCallback((job: Job | null) => {
    jobRef.current = job;
    saveJob(job);
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  // A job paid for before a reload: offer to pick it up (nothing is charged again). The server forgets it after a while: then it says so.
  useEffect(() => {
    const saved = loadJob();
    if (!saved || jobRef.current) return;
    jobRef.current = saved;
    setFailure({ code: 'NETWORK', refunded: false, canResume: true });
  }, []);

  /** Waits for the worker to finish the job. */
  const wait = useCallback(async (job: Job, signal: AbortSignal) => {
    setPhase('working');
    const startedAt = Date.now();
    let misses = 0;
    for (;;) {
      await sleep(POLL_MS, signal);
      if (Date.now() - startedAt > GIVE_UP_MS) throw new Stop('TIMEOUT');
      let state: StemJobState;
      try {
        state = await getStemJob(job.token, signal);
        misses = 0;
      } catch (err) {
        if (isAbort(err)) throw err;
        const reason = await studioErrorOf(err);
        if (reason.code === 'JOB_NOT_FOUND' || reason.code === 'JOB_EXPIRED') { setJob(null); throw new Stop('JOB_EXPIRED'); }
        misses += 1;
        if (misses >= MAX_POLL_FAILURES) throw new Stop('NETWORK');
        continue;
      }
      if (state.status === 'failed') {
        setJob(null);
        void capabilitiesRef.current.refresh();
        throw new Stop(asStemError(state.error ?? 'FAILED'), state.refunded);
      }
      if (state.status === 'done') {
        const names = usableStems(state.stems);
        if (names.length === 0) { setJob(null); throw new Stop('FAILED'); }
        job.names = names;
        return;
      }
      const progress = state.progress;
      setPercentDone((shown) => percent(progress, shown));
    }
  }, [setJob]);

  /** Fetches the stems still missing, opens them in the mixer, then tells the server it can forget them. */
  const fetchAndOpen = useCallback(async (job: Job, signal: AbortSignal) => {
    const names = job.names ?? [];
    setPhase('fetching');
    setFetched({ done: job.files.size, total: names.length });
    for (const name of names) {
      if (job.files.has(name)) continue;
      let blob: Blob | null = null;
      for (let attempt = 0; attempt < 3 && !blob; attempt += 1) {
        try {
          blob = await downloadStem(job.token, name, signal);
        } catch (err) {
          if (isAbort(err)) throw err;
          const reason = await studioErrorOf(err);
          if (reason.code === 'JOB_EXPIRED' || reason.code === 'JOB_NOT_FOUND') { setJob(null); throw new Stop('JOB_EXPIRED'); }
          if (attempt < 2) await sleep(1500, signal);
        }
      }
      if (!blob) throw new Stop('DOWNLOAD_FAILED');
      job.files.set(name, new File([blob], stemFileName(job.songName, name), { type: 'audio/flac' }));
      setFetched({ done: job.files.size, total: names.length });
    }
    const assignments = names.map((name) => ({ key: AI_STEM_TRACK[name] as TrackKey, file: job.files.get(name) as File }));
    const opened = await stemsRef.current.load(assignments);
    if (signal.aborted) return;
    if (!opened) throw new Stop('LOAD_FAILED');
    setJob(null);
    void finishStemJob(job.token);
    setFile(null);
    setConsent(false);
  }, [setJob]);

  /** Runs `body` as the one job at a time, turning whatever stops it into a message. */
  const run = useCallback(async (body: (signal: AbortSignal) => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    const abort = new AbortController();
    abortRef.current = abort;
    setFailure(null);
    try {
      await body(abort.signal);
    } catch (err) {
      if (!isAbort(err)) {
        const stop = err instanceof Stop ? err : new Stop('FAILED');
        setFailure({ code: stop.code, refunded: stop.refunded, canResume: jobRef.current !== null });
      }
    } finally {
      setPhase('idle');
      running.current = false;
      if (abortRef.current === abort) abortRef.current = null;
    }
  }, []);

  const start = useCallback(() => {
    const song = file;
    const caps = capabilitiesRef.current.caps;
    if (!song || !consent || running.current || !caps?.stems.available) return Promise.resolve();
    return run(async (signal) => {
      setPercentDone(0);
      setFetched({ done: 0, total: 0 });
      setJob(null);
      if (song.size > caps.stems.maxUploadMb * 1024 * 1024) throw new Stop('TOO_BIG');
      // Too long is told before anything is paid: the server cannot read a song's length, and a job the worker refuses later
      // can only be refunded when somebody asks about it.
      setPhase('sending');
      const length = await songSeconds(song);
      if (signal.aborted) return;
      if (length !== null && length > caps.stems.maxMinutes * 60 + 1.5) throw new Stop('TOO_LONG');
      let token: string;
      try {
        token = (await startStemJob(song, signal)).token;
      } catch (err) {
        if (isAbort(err)) throw err;
        throw new Stop(asStemError((await studioErrorOf(err)).code));
      } finally {
        void capabilitiesRef.current.refresh(); // the balance changed, or the worker went down
      }
      const job: Job = { token, songName: songNameOf(song.name), names: null, files: new Map() };
      setJob(job);
      await wait(job, signal);
      await fetchAndOpen(job, signal);
    });
  }, [file, consent, run, wait, fetchAndOpen, setJob]);

  /** After a lost connection, a stem that did not download or a browser that could not open them: the job is paid for. */
  const resume = useCallback(() => {
    const job = jobRef.current;
    if (!job) return Promise.resolve();
    return run(async (signal) => {
      if (!job.names) await wait(job, signal);
      await fetchAndOpen(job, signal);
    });
  }, [run, wait, fetchAndOpen]);

  const choose = useCallback((next: File | null) => {
    setFile(next);
    // A job that is already paid for stays: picking a song must not be a way round "Try again" into a second payment. It ends
    // (and is forgotten) when it delivers, fails or expires.
    if (jobRef.current) return;
    setFailure(null);
  }, []);

  return {
    file, choose, consent, setConsent, phase, percentDone, fetched, failure,
    busy: phase !== 'idle',
    start, resume,
  };
}

export type AiStems = ReturnType<typeof useAiStems>;
