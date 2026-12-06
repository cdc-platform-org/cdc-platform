/**
 * State of the Karaoke mode: the lyrics (pasted, loaded from an .lrc file, or timed by tapping along), the screen's clock, and
 * the MP4 export. The song itself (playing, key, speed, chords) is the stem mixer's; this hook only reads from it.
 * The pure parts are in lyrics/ and karaoke/; the screen is karaoke/KaraokePanel.tsx.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { transcribeLyrics, studioErrorOf } from '../../../services/audioStudioService';
import { exportFileName, saveBytes } from '../engine/download';
import { chordLabelsAt } from '../karaoke/chordLabel';
import { VideoUnsupportedError, exportKaraokeVideo, type VideoShape } from '../karaoke/videoExport';
import { buildLyricsAudio } from '../lyrics/aiAudio';
import { applyTranscript, asLyricsError, type AiLyricsError } from '../lyrics/aiLyrics';
import { parseLrc, toLrc } from '../lyrics/lrc';
import { EMPTY_LYRICS, shift, splitLines, toPlainText, wordCount, type Lyrics } from '../lyrics/model';
import { applyLineTaps, applyWordTaps } from '../lyrics/tapSync';
import type { StemStudio } from './useStemStudio';

export type TapMode = 'off' | 'line' | 'word';
export type KaraokeErrorCode = 'NO_TEXT' | 'NO_LYRICS' | 'LRC_EMPTY' | 'LRC_UNREADABLE' | 'LRC_TOO_BIG';
export type VideoErrorCode = 'NO_LYRICS' | 'UNSUPPORTED_VIDEO' | 'UNSUPPORTED_AUDIO' | 'FAILED';

/** People tap a little after the sound: the tap is moved this much earlier. The shift buttons correct the rest by ear. */
export const TAP_COMPENSATION_SEC = 0.1;
const MAX_LRC_BYTES = 1024 * 1024;

export interface VideoRun {
  running: boolean;
  fraction: number;
  error: VideoErrorCode | null;
  fileName: string | null;
}

const IDLE_VIDEO: VideoRun = { running: false, fraction: 0, error: null, fileName: null };

/** Automatic timing by the server's speech service ("Auto-sync with AI"). */
export interface AiSyncRun {
  running: boolean;
  error: AiLyricsError | null;
  /** How the last run went: the pasted text was timed (`aligned`) or the lyrics were written from the recording (`transcribed`). */
  outcome: { mode: 'aligned' | 'transcribed'; matched: number; total: number } | null;
}

const IDLE_AI: AiSyncRun = { running: false, error: null, outcome: null };

export function useKaraoke(stems: StemStudio) {
  // `stems` is a new object on every render; callbacks read it through a ref so they stay stable.
  const stemsRef = useRef(stems);
  stemsRef.current = stems;

  const [text, setText] = useState('');
  const [lyrics, setLyricsState] = useState<Lyrics>(EMPTY_LYRICS);
  const [offset, setOffset] = useState(0);
  const [tapMode, setTapMode] = useState<TapMode>('off');
  const [tapCount, setTapCount] = useState(0);
  const [error, setError] = useState<KaraokeErrorCode | null>(null);
  const [showChords, setShowChords] = useState(true);
  const [video, setVideo] = useState<VideoRun>(IDLE_VIDEO);
  const [ai, setAi] = useState<AiSyncRun>(IDLE_AI);
  const aiAbortRef = useRef<AbortController | null>(null);
  /** The last paid-for recognition (song + language), kept so fixing the pasted text and trying again costs nothing. */
  const transcriptRef = useRef<{ key: string; words: Awaited<ReturnType<typeof transcribeLyrics>>['words'] } | null>(null);
  const tapsRef = useRef<number[]>([]);
  const textRef = useRef(text);
  textRef.current = text;
  const abortRef = useRef<AbortController | null>(null);

  /** Seconds on the ORIGINAL song: the mixer's position on its stretched timeline times the speed it was stretched by. */
  const songTime = useCallback(() => stemsRef.current.getPosition() * stemsRef.current.applied.speed, []);

  const setLyrics = useCallback((next: Lyrics) => {
    setLyricsState(next);
    setOffset(0);
    setError(null);
  }, []);

  // ---- lyrics text and .lrc files ----
  const importLrc = useCallback(async (file: File) => {
    setError(null);
    if (file.size > MAX_LRC_BYTES) { setError('LRC_TOO_BIG'); return; }
    let source: string;
    try { source = await file.text(); } catch { setError('LRC_UNREADABLE'); return; }
    const parsed = parseLrc(source);
    if (parsed.lines.length === 0) { setError('LRC_EMPTY'); return; }
    setLyrics(parsed);
    setText(toPlainText(parsed));
  }, [setLyrics]);

  const exportLrc = useCallback((wordLevel: boolean) => {
    if (lyrics.lines.length === 0) { setError('NO_LYRICS'); return; }
    const name = stemsRef.current.songName;
    const data = new TextEncoder().encode(toLrc(lyrics, { wordLevel, title: name }));
    saveBytes(data.buffer as ArrayBuffer, exportFileName(name, 'lrc', 'karaoke'), 'text/plain;charset=utf-8');
  }, [lyrics]);

  const clearLyrics = useCallback(() => {
    tapsRef.current = [];
    setTapMode('off');
    setTapCount(0);
    setLyrics(EMPTY_LYRICS);
    setText('');
  }, [setLyrics]);

  /** Moves every line earlier (negative) or later (positive): the fine-tune after tapping. */
  const nudge = useCallback((seconds: number) => {
    setLyricsState((current) => shift(current, seconds));
    setOffset((total) => Math.round((total + seconds) * 100) / 100);
  }, []);

  // ---- tap-to-sync ----
  const tapsNeeded = useCallback((mode: TapMode) => {
    const rows = splitLines(textRef.current);
    return mode === 'word' ? rows.reduce((sum, row) => sum + row.length, 0) : rows.length;
  }, []);

  /** Pauses through the studio's own toggle so the play button follows (the mixer alone would leave it showing "Pause"). */
  const pauseSong = useCallback(() => {
    if (stemsRef.current.playing) stemsRef.current.togglePlay();
  }, []);

  const finishTapping = useCallback(() => {
    const mode = tapMode;
    const taps = tapsRef.current;
    pauseSong();
    if (mode !== 'off' && taps.length > 0) setLyrics(mode === 'word' ? applyWordTaps(textRef.current, taps) : applyLineTaps(textRef.current, taps));
    tapsRef.current = [];
    setTapCount(0);
    setTapMode('off');
  }, [tapMode, setLyrics, pauseSong]);

  const startTapping = useCallback((mode: 'line' | 'word') => {
    if (tapsNeeded(mode) === 0) { setError('NO_TEXT'); return; }
    setError(null);
    tapsRef.current = [];
    setTapCount(0);
    setTapMode(mode);
    const current = stemsRef.current;
    current.seek(0);
    if (!current.playing) current.togglePlay();
  }, [tapsNeeded]);

  const tap = useCallback(() => {
    if (tapMode === 'off') return;
    tapsRef.current.push(Math.max(0, songTime() - TAP_COMPENSATION_SEC));
    setTapCount(tapsRef.current.length);
    if (tapsRef.current.length >= tapsNeeded(tapMode)) finishTapping();
  }, [tapMode, songTime, tapsNeeded, finishTapping]);

  const undoTap = useCallback(() => {
    tapsRef.current.pop();
    setTapCount(tapsRef.current.length);
  }, []);

  const cancelTapping = useCallback(() => {
    pauseSong();
    tapsRef.current = [];
    setTapCount(0);
    setTapMode('off');
  }, [pauseSong]);

  // ---- video ----
  const exportVideo = useCallback(async (shape: VideoShape) => {
    if (lyrics.lines.length === 0) { setVideo({ ...IDLE_VIDEO, error: 'NO_LYRICS' }); return; }
    if (abortRef.current) return;
    const abort = new AbortController();
    abortRef.current = abort;
    const current = stemsRef.current;
    if (current.playing) current.togglePlay();
    setVideo({ ...IDLE_VIDEO, running: true });
    try {
      const audio = await current.renderMixBuffer();
      if (!audio) throw new Error('No song is loaded.');
      const chords = current.chords;
      const semitones = current.applied.semitones;
      const result = await exportKaraokeVideo({
        lyrics, audio, shape, speed: current.applied.speed, title: current.songName,
        chordsAt: showChords && chords ? (t) => chordLabelsAt(chords, t, semitones) : null,
        signal: abort.signal,
        onProgress: (fraction) => setVideo((previous) => (previous.running ? { ...previous, fraction } : previous)),
      });
      const fileName = exportFileName(current.songName, result.extension, shape === 'portrait' ? 'karaoke-9x16' : 'karaoke');
      saveBytes(result.data, fileName, result.mime);
      setVideo({ ...IDLE_VIDEO, fileName });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') setVideo(IDLE_VIDEO);
      else if (err instanceof VideoUnsupportedError) setVideo({ ...IDLE_VIDEO, error: err.part === 'video' ? 'UNSUPPORTED_VIDEO' : 'UNSUPPORTED_AUDIO' });
      else setVideo({ ...IDLE_VIDEO, error: 'FAILED' });
    } finally {
      abortRef.current = null;
    }
  }, [lyrics, showChords]);

  const cancelVideo = useCallback(() => abortRef.current?.abort(), []);
  const dismissVideo = useCallback(() => setVideo(IDLE_VIDEO), []);

  useEffect(() => () => { abortRef.current?.abort(); aiAbortRef.current?.abort(); }, []);

  // ---- automatic timing by the speech service ----
  /**
   * Sends the song's vocals (16 kHz mono) and times the lyrics with what comes back: the pasted text if there is any, else the
   * recognised words. The credits are the server's business (it returns them when the service fails). Never throws.
   */
  const autoSync = useCallback(async (locale: string | null, maxMinutes: number) => {
    if (aiAbortRef.current) return;
    const abort = new AbortController();
    aiAbortRef.current = abort;
    setAi({ running: true, error: null, outcome: null });
    const fail = (error: AiLyricsError) => setAi({ running: false, error, outcome: null });
    try {
      // The ORIGINAL vocals (not the key- or speed-changed buffers): the word times must be on the song's own timeline.
      const current = stemsRef.current;
      const audio = await buildLyricsAudio(await current.getOriginalBuffers(current.available.includes('leadVocals') ? ['leadVocals'] : undefined));
      if (!audio) { fail('NO_AUDIO'); return; }
      if (audio.seconds > maxMinutes * 60) { fail('TOO_LONG'); return; }
      // The same song and language again (after fixing the pasted text when the words did not match): the answer that was
      // already paid for is used, nothing is sent or charged a second time.
      const cacheKey = `${current.songName}|${audio.seconds.toFixed(2)}|${locale ?? 'auto'}`;
      let transcript = transcriptRef.current?.key === cacheKey ? transcriptRef.current : null;
      if (!transcript) {
        const fresh = await transcribeLyrics(audio.wav, locale, abort.signal);
        transcript = { key: cacheKey, words: fresh.words };
        transcriptRef.current = transcript;
      }
      const result = applyTranscript(textRef.current, transcript.words, audio.seconds);
      if (!result.ok) { fail(result.error); return; }
      tapsRef.current = [];
      setLyrics(result.lyrics);
      setText(result.text);
      setAi({ running: false, error: null, outcome: { mode: result.mode, matched: result.matched, total: result.total } });
    } catch (err) {
      if (abort.signal.aborted) return;
      fail(err instanceof Error && err.name === 'AbortError' ? 'FAILED' : asLyricsError((await studioErrorOf(err)).code));
    } finally {
      if (aiAbortRef.current === abort) aiAbortRef.current = null;
    }
  }, [setLyrics]);

  const dismissAi = useCallback(() => setAi(IDLE_AI), []);

  const chordsFor = useCallback((t: number) => {
    const current = stemsRef.current;
    return chordLabelsAt(current.chords, t, current.applied.semitones);
  }, []);

  const rows = splitLines(text);
  return {
    text, setText, lyrics, offset, error, showChords, setShowChords, video, ai, autoSync, dismissAi,
    tapMode, tapCount, tapsTotal: tapMode === 'word' ? rows.reduce((sum, row) => sum + row.length, 0) : rows.length,
    synced: lyrics.lines.length > 0,
    /** The lyrics on screen no longer match the text box (it was edited after syncing). */
    textChanged: lyrics.lines.length > 0 && toPlainText(lyrics).split(/\s+/u).join(' ') !== text.trim().split(/\s+/u).join(' '),
    words: wordCount(lyrics),
    songTime, chordsFor, importLrc, exportLrc, clearLyrics, nudge, startTapping, tap, undoTap, finishTapping, cancelTapping, exportVideo, cancelVideo, dismissVideo,
  };
}

export type Karaoke = ReturnType<typeof useKaraoke>;
