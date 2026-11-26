// ============================================================
// Controller for the Simli live video avatar. Owns the whole lifecycle so UI
// code only calls speak() / stopSpeaking():
//   - lazily opens a Simli session on the first speak() (token comes from our
//     backend; the Simli API key never reaches the browser)
//   - streams Azure Speech PCM to the avatar in 6000-byte chunks
//   - hangs up after the idle window and keeps the last frame on screen as a
//     still image; the next speak() reconnects by itself (paid minutes only
//     run while the avatar is actually in use)
//   - "light mode" (voice only, no video session) is both a user choice and the
//     automatic fallback when the video session cannot start
// Pure speech/PCM helpers live in pcmPlayer.ts; HTTP in liveAvatarService.ts.
// ============================================================
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SimliClient } from 'simli-client';
import { AvatarLang, createAvatarSession, synthesizeAvatarSpeech } from '../../services/liveAvatarService';
import { PcmPlayer, createPcmPlayer, pcmDurationMs } from './pcmPlayer';

export type AvatarMode = 'video' | 'light';
export type AvatarStatus = 'idle' | 'connecting' | 'live' | 'speaking' | 'sleeping' | 'light';
export type AvatarError = 'video' | 'speech' | null;

// Simli takes PCM in small chunks; 6000 bytes = 187.5 ms of 16 kHz audio.
const CHUNK_BYTES = 6000;
// Hang up a little before the server's own idle limit so we stay in control
// of the "last frame stays on screen" snapshot.
const IDLE_MARGIN_SECONDS = 5;
const DEFAULT_IDLE_SECONDS = 60;

export function useLiveAvatar(mode: AvatarMode) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const clientRef = useRef<SimliClient | null>(null);
  const connectingRef = useRef<Promise<SimliClient> | null>(null);
  const playerRef = useRef<PcmPlayer | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyUntilRef = useRef(0);
  const idleSecondsRef = useRef(DEFAULT_IDLE_SECONDS);
  const unmountedRef = useRef(false);

  const [status, setStatus] = useState<AvatarStatus>(mode === 'light' ? 'light' : 'idle');
  const [error, setError] = useState<AvatarError>(null);
  const [fellBack, setFellBack] = useState(false);
  const [posterUrl, setPosterUrl] = useState<string | null>(null);

  const effectiveMode: AvatarMode = mode === 'light' || fellBack ? 'light' : 'video';

  const getPlayer = () => (playerRef.current ??= createPcmPlayer());

  const clearIdleTimer = () => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = null;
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

  const disconnect = useCallback(async () => {
    clearIdleTimer();
    const client = clientRef.current;
    if (!client) return;
    snapshotFrame();
    clientRef.current = null;
    await client.stop().catch(() => undefined);
    if (!unmountedRef.current) setStatus('sleeping');
  }, []);

  const connect = useCallback((): Promise<SimliClient> => {
    if (clientRef.current) return Promise.resolve(clientRef.current);
    if (connectingRef.current) return connectingRef.current;

    const attempt = (async () => {
      setStatus('connecting');
      const session = await createAvatarSession();
      idleSecondsRef.current = session.maxIdleSeconds;

      const video = videoRef.current;
      const audio = audioRef.current;
      if (!video || !audio) throw new Error('avatar elements are not mounted');

      // Browser-only SDK: loaded on demand so it never runs during SSR.
      const { SimliClient: Client, LogLevel } = await import('simli-client');
      const client = new Client(session.sessionToken, video, audio, null, LogLevel.ERROR);

      client.on('speaking', () => setStatus('speaking'));
      client.on('silent', () => setStatus((s) => (s === 'speaking' ? 'live' : s)));
      // The server ended the session (idle limit, max length, rate limit).
      const onServerEnd = () => {
        if (clientRef.current !== client) return;
        clientRef.current = null;
        clearIdleTimer();
        if (!unmountedRef.current) setStatus('sleeping');
      };
      client.on('stop', onServerEnd);
      client.on('error', onServerEnd);

      await client.start();
      if (unmountedRef.current) {
        await client.stop().catch(() => undefined);
        throw new Error('unmounted');
      }
      clientRef.current = client;
      setPosterUrl(null);
      setStatus('live');
      return client;
    })();

    connectingRef.current = attempt;
    const clear = () => {
      if (connectingRef.current === attempt) connectingRef.current = null;
    };
    attempt.then(clear, clear);
    return attempt;
  }, []);

  const scheduleIdleDisconnect = (durationMs: number) => {
    const now = Date.now();
    busyUntilRef.current = Math.max(now, busyUntilRef.current) + durationMs;
    clearIdleTimer();
    const idleMs = Math.max(5, idleSecondsRef.current - IDLE_MARGIN_SECONDS) * 1000;
    idleTimerRef.current = setTimeout(() => void disconnect(), busyUntilRef.current - now + idleMs);
  };

  const speakLight = async (pcm: Uint8Array) => {
    setStatus('light');
    await getPlayer().play(pcm);
  };

  const speak = useCallback(
    async (text: string, lang: AvatarLang) => {
      setError(null);

      let pcm: Uint8Array;
      try {
        pcm = await synthesizeAvatarSpeech(text, lang);
      } catch {
        setError('speech');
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
      } catch {
        // Video session could not start (not configured, no minutes left,
        // network): fall back to voice only so the lesson never stops.
        if (unmountedRef.current) return;
        clientRef.current = null;
        setError('video');
        setFellBack(true);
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

  // Switching to light mode while a session is open: hang up right away.
  useEffect(() => {
    if (mode === 'light') {
      void disconnect();
      setStatus('light');
    } else {
      setFellBack(false);
      setError(null);
      setStatus(clientRef.current ? 'live' : posterUrl ? 'sleeping' : 'idle');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      clearIdleTimer();
      const client = clientRef.current;
      clientRef.current = null;
      void client?.stop().catch(() => undefined);
      playerRef.current?.dispose();
      playerRef.current = null;
    };
  }, []);

  return { videoRef, audioRef, status, effectiveMode, error, posterUrl, speak, stopSpeaking };
}
