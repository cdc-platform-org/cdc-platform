// ============================================================
// Controller for Aia's voice + video avatar. Owns the whole lifecycle so UI
// code only calls speak() / stopSpeaking():
//   - lazily opens a Simli video session on the first speak() (the token comes
//     from our backend, which first checks the daily video limit; the Simli API
//     key never reaches the browser)
//   - streams Azure Speech PCM to the avatar in 6000-byte chunks
//   - heartbeats the backend while the stream is open: that is how the server
//     meters real active seconds, and how it can tell us to hang up mid-session
//   - hangs up after the idle window (75 s without Aia speaking) and keeps the
//     last frame on screen as a still image; the next speak() reconnects by
//     itself, so paid minutes only run while the avatar is actually in use
//   - tells the backend when the session ends (idle / mode change / unmount =
//     leaving the Speaking tab), so a closed session stops being billed at once
//   - three modes: 'video' (Simli), 'light' (voice only, no video session) and
//     'text' (no paid speech at all). When a daily limit is hit the hook falls
//     back by itself — video limit -> light, TTS/cost limit -> text — and
//     exposes `limit` so the UI can say why.
// Pure speech/PCM helpers live in pcmPlayer.ts; HTTP in liveAvatarService.ts.
// ============================================================
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SimliClient } from 'simli-client';
import {
  AvatarLang,
  AvatarSpeed,
  LimitInfo,
  VideoEndReason,
  createAvatarSession,
  endAvatarSession,
  endAvatarSessionOnUnload,
  heartbeatAvatarSession,
  limitInfoFrom,
  synthesizeAvatarSpeech,
} from '../../services/liveAvatarService';
import { PcmPlayer, createPcmPlayer, pcmDurationMs } from './pcmPlayer';

export type AvatarMode = 'video' | 'light' | 'text';
export type AvatarStatus = 'idle' | 'connecting' | 'live' | 'speaking' | 'sleeping' | 'light' | 'text';
export type AvatarError = 'video' | 'speech' | null;
/** Why the video went to sleep: shown to the user as a clear hint. */
export type SleepReason = 'idle' | 'limit' | 'user' | null;

// Simli takes PCM in small chunks; 6000 bytes = 187.5 ms of 16 kHz audio.
const CHUNK_BYTES = 6000;
// Hang up a little before the server's own idle limit so we stay in control
// of the "last frame stays on screen" snapshot.
const IDLE_MARGIN_SECONDS = 5;
const DEFAULT_IDLE_SECONDS = 75;
const DEFAULT_HEARTBEAT_SECONDS = 15;
const MODE_CHANGED = 'mode-changed';
// A tab hidden this long hangs up: a backgrounded phone browser freezes our timers and fires no pagehide,
// so the server would otherwise bill the whole token. Long enough not to cut a presenter who briefly alt-tabs.
const HIDDEN_DISCONNECT_SECONDS = 20;

export function useLiveAvatar(mode: AvatarMode) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const clientRef = useRef<SimliClient | null>(null);
  const connectingRef = useRef<Promise<SimliClient> | null>(null);
  const playerRef = useRef<PcmPlayer | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heartbeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const busyUntilRef = useRef(0);
  const idleSecondsRef = useRef(DEFAULT_IDLE_SECONDS);
  const unmountedRef = useRef(false);

  const [status, setStatus] = useState<AvatarStatus>(mode === 'light' ? 'light' : mode === 'text' ? 'text' : 'idle');
  const [error, setError] = useState<AvatarError>(null);
  // Set by a daily limit (or a failed video start); cleared when the user picks a mode again.
  const [forcedMode, setForcedMode] = useState<'light' | 'text' | null>(null);
  const [limit, setLimit] = useState<LimitInfo | null>(null);
  const [sleepReason, setSleepReason] = useState<SleepReason>(null);
  const [posterUrl, setPosterUrl] = useState<string | null>(null);

  const effectiveMode: AvatarMode = mode === 'text' || forcedMode === 'text' ? 'text' : mode === 'light' || forcedMode === 'light' ? 'light' : 'video';

  // Read inside async code (connect) that outlives the render it started in: the user may switch the mode while it runs.
  const effectiveModeRef = useRef(effectiveMode);
  effectiveModeRef.current = effectiveMode;

  const getPlayer = () => (playerRef.current ??= createPcmPlayer());

  const clearIdleTimer = () => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = null;
  };
  const stopHeartbeat = () => {
    if (heartbeatRef.current) clearInterval(heartbeatRef.current);
    heartbeatRef.current = null;
  };

  // Tells the backend the stream is over so metering stops. Fire and forget:
  // if it never arrives the server settles the session as stale on its own.
  const closeServerSession = (reason: VideoEndReason) => {
    stopHeartbeat();
    const id = sessionIdRef.current;
    sessionIdRef.current = null;
    if (id) void endAvatarSession(id, reason).catch(() => undefined);
  };

  // Copies the current video frame so the avatar does not go black when the
  // session ends.
  const snapshotFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext('2d')?.drawImage(video, 0, 0);
      setPosterUrl(canvas.toDataURL('image/jpeg', 0.85));
    } catch {
      // Cross-origin or detached frame: keep whatever the <video> shows.
    }
  };

  const disconnect = useCallback(async (reason: VideoEndReason = 'user') => {
    clearIdleTimer();
    const client = clientRef.current;
    if (!client) return;
    snapshotFrame();
    clientRef.current = null;
    closeServerSession(reason);
    await client.stop().catch(() => undefined);
    if (!unmountedRef.current) {
      setSleepReason(reason === 'idle' ? 'idle' : reason === 'limit' ? 'limit' : 'user');
      setStatus('sleeping');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The backend says the budget is gone (daily minutes or cost cap): hang up,
  // remember why, and carry on without video.
  const applyLimit = useCallback(
    (info: LimitInfo) => {
      setLimit(info);
      setForcedMode(info.code === 'VIDEO_LIMIT' ? 'light' : 'text');
      void disconnect('limit');
    },
    [disconnect]
  );

  const startHeartbeat = (sessionId: string, everySeconds: number) => {
    stopHeartbeat();
    heartbeatRef.current = setInterval(() => {
      heartbeatAvatarSession(sessionId)
        .then((beat) => {
          if (unmountedRef.current || sessionIdRef.current !== sessionId || !beat.stop) return;
          if (beat.stop === 'ended') void disconnect('error');
          else applyLimit({ code: beat.stop, suggest: beat.stop === 'VIDEO_LIMIT' ? 'light' : 'text', message: '' });
        })
        .catch(() => undefined); // a missed beat is retried on the next tick
    }, Math.max(5, everySeconds) * 1000);
  };

  const connect = useCallback((): Promise<SimliClient> => {
    if (clientRef.current) return Promise.resolve(clientRef.current);
    if (connectingRef.current) return connectingRef.current;

    const attempt = (async () => {
      setStatus('connecting');
      const session = await createAvatarSession();
      idleSecondsRef.current = session.maxIdleSeconds;
      sessionIdRef.current = session.sessionId;

      try {
        const video = videoRef.current;
        const audio = audioRef.current;
        if (!video || !audio) throw new Error('avatar elements are not mounted');

        // Browser-only SDK: loaded on demand so it never runs during SSR.
        const { SimliClient: Client, LogLevel } = await import('simli-client');
        const client = new Client(session.sessionToken, video, audio, null, LogLevel.ERROR);

        client.on('speaking', () => setStatus('speaking'));
        client.on('silent', () => setStatus((s) => (s === 'speaking' ? 'live' : s)));
        // The provider ended the stream (idle limit, max length, rate limit).
        const onServerEnd = () => {
          if (clientRef.current !== client) return;
          clientRef.current = null;
          clearIdleTimer();
          closeServerSession('idle');
          if (!unmountedRef.current) {
            setSleepReason('idle');
            setStatus('sleeping');
          }
        };
        client.on('stop', onServerEnd);
        client.on('error', onServerEnd);

        await client.start();
        if (unmountedRef.current) {
          await client.stop().catch(() => undefined);
          throw new Error('unmounted');
        }
        // The user switched to voice/text (or a limit forced it) while the stream was connecting: hang up at once.
        if (effectiveModeRef.current !== 'video') {
          await client.stop().catch(() => undefined);
          throw new Error(MODE_CHANGED);
        }
        clientRef.current = client;
        setPosterUrl(null);
        setSleepReason(null);
        setStatus('live');
        startHeartbeat(session.sessionId, session.heartbeatSeconds || DEFAULT_HEARTBEAT_SECONDS);
        return client;
      } catch (err) {
        closeServerSession('error'); // the reserved minutes must not stay blocked for a stream that never started
        throw err;
      }
    })();

    connectingRef.current = attempt;
    const clear = () => {
      if (connectingRef.current === attempt) connectingRef.current = null;
    };
    attempt.then(clear, clear);
    return attempt;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scheduleIdleDisconnect = (durationMs: number) => {
    const now = Date.now();
    busyUntilRef.current = Math.max(now, busyUntilRef.current) + durationMs;
    clearIdleTimer();
    const idleMs = Math.max(5, idleSecondsRef.current - IDLE_MARGIN_SECONDS) * 1000;
    idleTimerRef.current = setTimeout(() => void disconnect('idle'), busyUntilRef.current - now + idleMs);
  };

  const speakLight = async (pcm: Uint8Array) => {
    setStatus('light');
    await getPlayer().play(pcm);
  };

  const speak = useCallback(
    async (text: string, lang: AvatarLang, speed: AvatarSpeed = 'normal') => {
      if (effectiveMode === 'text') return;
      setError(null);
      setLimit((current) => (current?.code === 'VIDEO_BUSY' ? null : current)); // the temporary notice ends with the next try

      let pcm: Uint8Array;
      try {
        pcm = await synthesizeAvatarSpeech(text, lang, speed);
      } catch (err) {
        const info = limitInfoFrom(err);
        if (info) {
          // Daily voice budget or cost cap reached: no paid speech left today.
          setLimit(info);
          setForcedMode('text');
          setStatus('text');
        } else {
          setError('speech');
        }
        return;
      }
      if (unmountedRef.current) return;

      if (effectiveMode === 'light') {
        await speakLight(pcm);
        return;
      }

      try {
        const client = await connect();
        for (let offset = 0; offset < pcm.byteLength; offset += CHUNK_BYTES) {
          client.sendAudioData(pcm.subarray(offset, Math.min(offset + CHUNK_BYTES, pcm.byteLength)));
        }
        scheduleIdleDisconnect(pcmDurationMs(pcm));
      } catch (err) {
        // Video session could not start: voice only, so the lesson never stops.
        if (unmountedRef.current) return;
        // The learner already chose another mode while connecting: the stream was closed, nothing to fall back from.
        if (err instanceof Error && err.message === MODE_CHANGED) {
          if (effectiveModeRef.current === 'light') await speakLight(pcm);
          return;
        }
        clientRef.current = null;
        const info = limitInfoFrom(err);
        if (info) {
          setLimit(info);
          // VIDEO_BUSY is temporary (an earlier video token is still running out): only THIS clip goes voice-only,
          // the next speak() tries video again. Real limits switch the mode until the user picks one.
          if (info.code !== 'VIDEO_BUSY') setForcedMode(info.code === 'VIDEO_LIMIT' ? 'light' : 'text');
        } else {
          setError('video');
          setForcedMode('light');
        }
        // This clip is already paid for: play it once without video.
        await speakLight(pcm);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [effectiveMode, connect]
  );

  const stopSpeaking = useCallback(() => {
    playerRef.current?.stop();
    busyUntilRef.current = Date.now();
    try {
      clientRef.current?.ClearBuffer();
    } catch {
      // connection already closed
    }
    setStatus((s) => (s === 'speaking' ? 'live' : s));
  }, []);

  // The user picked a mode: a chosen mode replaces any automatic fallback. Going
  // to light/text while a session is open hangs up right away.
  useEffect(() => {
    setForcedMode(null);
    setLimit(null);
    if (mode === 'light' || mode === 'text') {
      void disconnect('user');
      setStatus(mode);
    } else {
      setError(null);
      setStatus(clientRef.current ? 'live' : posterUrl ? 'sleeping' : 'idle');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Fallback modes (limit hit / video failed) show their own status.
  useEffect(() => {
    if (forcedMode) setStatus(forcedMode);
  }, [forcedMode]);

  useEffect(() => {
    unmountedRef.current = false;
    // Closing the tab / navigating away never runs React cleanup: report the end through a request that survives it.
    const onPageHide = () => {
      const id = sessionIdRef.current;
      if (!id) return;
      sessionIdRef.current = null;
      endAvatarSessionOnUnload(id, 'tab_change');
    };
    let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
    const onVisibility = () => {
      if (document.hidden) {
        if (!hiddenTimer && clientRef.current) {
          hiddenTimer = setTimeout(() => {
            hiddenTimer = null;
            if (document.hidden) void disconnect('tab_change');
          }, HIDDEN_DISCONNECT_SECONDS * 1000);
        }
      } else if (hiddenTimer) {
        clearTimeout(hiddenTimer);
        hiddenTimer = null;
      }
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      if (hiddenTimer) clearTimeout(hiddenTimer);
      // Unmount = the user left the Speaking tab (or the page): close the video session now.
      unmountedRef.current = true;
      clearIdleTimer();
      const client = clientRef.current;
      clientRef.current = null;
      closeServerSession('tab_change');
      void client?.stop().catch(() => undefined);
      playerRef.current?.dispose();
      playerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { videoRef, audioRef, status, effectiveMode, error, limit, sleepReason, posterUrl, speak, stopSpeaking, disconnect };
}
