// Video player with Aia quiz checkpoints. Quizzes are for LMS course lessons only: tool/product walkthroughs (TutorialVideoSection.tsx)
// use this same player WITHOUT checkpoints, so it plays straight through. Give it an MP4 and (for a lesson) a list of checkpoints. It pauses at each checkpoint, Aia asks (AiaCheckpointModal.tsx), a right answer is
// praised and a wrong one explained and queued; when the video ends the queued questions are asked again until all are right,
// then a summary. Seeking can never jump over a question that has not been asked. Rules: checkpointFlow.ts.
// Controls are our own (like courses/MinimalVideo.tsx) so fullscreen takes the overlay along and a paused question cannot be skipped.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Maximize, Music, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import AiaCheckpointModal from './AiaCheckpointModal';
import { NARRATION_VOICES, NarrationVoice, isNarrationVoice } from './narrationVoices';
import { VideoCheckpoint, dueCheckpoint, flowReducer, initialFlow, nextUnasked, sortCheckpoints } from './checkpointFlow';

export interface MasteryResult { total: number; firstTryCorrect: number; missed: number; reviewRounds: number }

interface Props {
  src: string;
  title: string;
  checkpoints?: VideoCheckpoint[];
  /** Background music kept out of the video file: played by a synced <audio> so it can be muted without muting the voice. */
  music?: { url: string; volume: number } | null;
  autoPlay?: boolean;
  /** Called once per watch-through when the summary is reached (e.g. to mark an LMS lesson complete). */
  onComplete?: (result: MasteryResult) => void;
  /** Languages this video exists in (site language codes) and the one playing: shows KA/EN/DE… pills inside the player. */
  languages?: string[];
  language?: string;
  /** The viewer picked another language; `fraction` is how far (0..1) they had watched, to resume the new video there. */
  onLanguageChange?: (code: string, fraction: number) => void;
  /** Start at this share (0..1) of the video, once its length is known (used after a language switch). */
  startFraction?: number;
  /** Narrator voice picker: `current` is the voice playing ('' = an older video in the original voice); `src`/`checkpoints` already follow it. */
  voice?: { current: string; preparing: string | null; failed: boolean; onChange: (voice: NarrationVoice) => void };
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export default function InteractiveVideoPlayer({ src, title, checkpoints = [], music = null, autoPlay = false, onComplete, languages = [], language, onLanguageChange, startFraction = 0, voice }: Props) {
  const { t } = useTranslation('videoTutorial');
  const list = useMemo(() => sortCheckpoints(checkpoints), [checkpoints]);
  const reducer = useMemo(() => flowReducer(list), [list]);
  const [flow, dispatch] = useReducer(reducer, initialFlow);
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [musicOn, setMusicOn] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);
  const completed = useRef(false);
  // A voice switch swaps the video file in place: the same lesson, so keep the position (as a share, since the voices differ by a few
  // seconds) and keep playing if it was playing. The quiz state is kept: the checkpoints are the same questions in the same order.
  const lastSrc = useRef(src);
  const resume = useRef<{ fraction: number; wasPlaying: boolean } | null>(null);
  if (lastSrc.current !== src) {
    resume.current = { fraction: duration > 0 ? position / duration : 0, wasPlaying: playing };
    lastSrc.current = src;
  }

  const asking = flow.phase !== 'playing';
  const resumed = useRef(false);
  const readDuration = (media: HTMLVideoElement) => {
    setDuration(Number.isFinite(media.duration) ? media.duration : 0);
    if (resume.current && Number.isFinite(media.duration) && media.duration > 0) {
      const { fraction, wasPlaying } = resume.current;
      resume.current = null;
      media.currentTime = media.duration * Math.min(0.995, fraction);
      media.muted = muted;
      if (wasPlaying) void media.play().catch(() => undefined);
    }
    // After a language switch the new video continues where the old one was (never for a video with questions: its quiz starts fresh).
    if (!resumed.current && startFraction > 0 && list.length === 0 && Number.isFinite(media.duration) && media.duration > 0) {
      resumed.current = true;
      media.currentTime = media.duration * Math.min(0.98, startFraction);
      void media.play().catch(() => undefined);
    }
  };
  // The page is server-rendered: the video can have loaded its metadata before React attached onLoadedMetadata.
  useEffect(() => { if (video.current && video.current.readyState >= 1) readDuration(video.current); }, []);
  // Music follows the video: plays only while the video plays (so it is silent during a question, a pause or the review), loops,
  // and the main mute button silences it too. The music button turns only the music off.
  useEffect(() => {
    const a = audio.current;
    if (!a || !music) return;
    a.volume = Math.min(1, Math.max(0, music.volume));
    a.muted = muted || !musicOn;
    if (playing && !asking && musicOn) void a.play().catch(() => undefined);
    else a.pause();
  }, [playing, asking, musicOn, muted, music]);

  const play = () => { void video.current?.play().catch(() => setPlaying(false)); };

  // The question is on screen: the video is paused. When playback is allowed again, resume it.
  useEffect(() => {
    const media = video.current;
    if (!media) return;
    if (asking) media.pause();
    // A question that came up at the very end: now that it is answered, the review round starts.
    else if (media.ended) dispatch({ type: 'ended' });
    else if (flow.asked.length > 0 && media.paused) play();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asking]);

  useEffect(() => {
    if (flow.phase === 'summary' && !completed.current) {
      completed.current = true;
      onComplete?.({ total: list.length, firstTryCorrect: flow.firstTryCorrect, missed: flow.missed.length, reviewRounds: flow.reviewRound });
    }
    if (flow.phase === 'playing' && flow.asked.length === 0) completed.current = false;
  }, [flow, list.length, onComplete]);

  const reach = (time: number) => {
    const due = dueCheckpoint(list, flow.asked, time);
    if (due < 0) return false;
    const media = video.current;
    // Skipped past it (or overshot): bring the learner back to the question's moment so nothing is missed.
    if (media && time - list[due].timestampSec > 1.2) media.currentTime = list[due].timestampSec;
    media?.pause();
    dispatch({ type: 'reach', index: due });
    return true;
  };

  const seekTo = (target: number) => {
    const media = video.current;
    if (!media) return;
    const open = nextUnasked(list, flow.asked);
    const limit = open >= 0 ? list[open].timestampSec : Infinity;
    // Backwards is free; forwards stops at the first question not asked yet.
    media.currentTime = Math.min(target, limit);
    setPosition(media.currentTime);
    if (target > limit) reach(limit);
  };

  const restart = useCallback(() => {
    dispatch({ type: 'restart' });
    const media = video.current;
    if (media) { media.currentTime = 0; void media.play().catch(() => setPlaying(false)); }
  }, []);

  return (
    <div ref={root} className="relative aspect-video w-full overflow-hidden rounded-xl bg-black text-white">
      <video
        ref={video} src={src} aria-label={title} playsInline autoPlay={autoPlay} preload="metadata" controls={failed} className="h-full w-full"
        onClick={() => { if (!asking && video.current) (video.current.paused ? play() : video.current.pause()); }}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => { setPosition(e.currentTarget.currentTime); if (flow.phase === 'playing') reach(e.currentTarget.currentTime); }}
        onSeeking={(e) => { if (flow.phase === 'playing') reach(e.currentTarget.currentTime); }}
        onEnded={() => { const a = audio.current; if (a) { a.pause(); a.currentTime = 0; } dispatch({ type: 'ended' }); }}
        onLoadedMetadata={(e) => readDuration(e.currentTarget)} onDurationChange={(e) => readDuration(e.currentTarget)}
        onError={() => setFailed(true)}
      />
      {languages.length > 1 && onLanguageChange && (
        <div role="group" aria-label={t('sectionLanguage')} className="absolute right-2 top-2 z-10 flex flex-wrap justify-end gap-1 rounded-full bg-black/55 p-1 backdrop-blur" data-testid="player-language-pills">
          {languages.map((code) => (
            <button key={code} type="button" disabled={asking} aria-pressed={code === language}
              onClick={() => { if (code !== language) onLanguageChange(code, duration > 0 ? position / duration : 0); }}
              className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase focus-visible:outline focus-visible:outline-white disabled:opacity-50 ${code === language ? 'bg-cyan-400 text-slate-950' : 'text-slate-100 hover:bg-white/20'}`}>
              {code}
            </button>
          ))}
        </div>
      )}
      {music && <audio ref={audio} src={music.url} loop preload="auto" aria-hidden />}
      {!failed && (
        <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-3 bg-gradient-to-t from-black/90 to-black/40 p-3 sm:flex-nowrap">
          <button type="button" disabled={asking} onClick={() => (video.current?.paused ? play() : video.current?.pause())} aria-label={t(playing ? 'pause' : 'play')} className="rounded p-1 focus-visible:outline focus-visible:outline-white disabled:opacity-40">
            {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
          </button>
          <div className="relative min-w-0 flex-1">
            <input type="range" min={0} max={duration || 1} step={0.1} value={position} disabled={!duration || asking} onChange={(e) => seekTo(Number(e.target.value))} aria-label={t('seek')} className="w-full accent-cyan-400" />
            {duration > 0 && list.map((c, i) => (
              <span key={i} aria-hidden className={`pointer-events-none absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-slate-900 ${flow.asked.includes(i) ? 'bg-emerald-400' : 'bg-amber-300'}`} style={{ left: `${Math.min(100, (c.timestampSec / duration) * 100)}%` }} />
            ))}
          </div>
          {voice && (
            <label className="flex items-center gap-1 text-[10px]">
              <span className="sr-only sm:not-sr-only">{t('voiceLabel')}</span>
              <select value={isNarrationVoice(voice.current) ? voice.current : ''} disabled={asking} aria-label={t('voiceLabel')} data-testid="player-voice-select"
                onChange={(e) => { if (isNarrationVoice(e.target.value)) voice.onChange(e.target.value); }}
                className="max-w-[9rem] rounded bg-white/15 px-1 py-0.5 text-[10px] text-white focus-visible:outline focus-visible:outline-white disabled:opacity-50">
                {!isNarrationVoice(voice.current) && <option value="" className="text-slate-900">—</option>}
                {NARRATION_VOICES.map((v) => <option key={v} value={v} className="text-slate-900">{t(`voice${v}`)}</option>)}
              </select>
            </label>
          )}
          <span className="text-[10px] tabular-nums">{clock(position)} / {clock(duration)}</span>
          {flow.missed.length > 0 && flow.phase === 'playing' && <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] text-amber-200">{t('reviewQueue', { count: flow.missed.length })}</span>}
          <button type="button" onClick={() => { if (video.current) video.current.muted = !muted; setMuted(!muted); }} aria-label={t(muted ? 'unmute' : 'mute')} className="p-1">
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          {music && (
            <button type="button" onClick={() => setMusicOn((on) => !on)} aria-pressed={musicOn} aria-label={t(musicOn ? 'musicMute' : 'musicUnmute')} title={t(musicOn ? 'musicMute' : 'musicUnmute')}
              className={`relative flex items-center gap-1 rounded-full px-2 py-1 text-[10px] ${musicOn ? 'bg-cyan-400/20 text-cyan-100' : 'bg-white/10 text-slate-300'}`}>
              <span className="relative"><Music className="h-4 w-4" />{!musicOn && <span aria-hidden className="absolute left-1/2 top-1/2 h-0.5 w-5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded bg-rose-400" />}</span>
              <span className="hidden sm:inline">{t(musicOn ? 'musicOn' : 'musicOff')}</span>
            </button>
          )}
          <button type="button" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void root.current?.requestFullscreen?.().catch(() => undefined); }} aria-label={t('fullscreen')} className="p-1">
            <Maximize className="h-4 w-4" />
          </button>
        </div>
      )}
      {!failed && (
        <AiaCheckpointModal
          state={flow} list={list} onAnswer={(option) => dispatch({ type: 'answer', option })}
          onContinue={() => dispatch({ type: 'continue' })} onRestart={restart}
        />
      )}
      {voice && (voice.preparing || voice.failed) && (
        <p role="status" data-testid="player-voice-status" className={`absolute left-2 top-2 z-10 rounded-full px-3 py-1 text-[11px] font-semibold backdrop-blur ${voice.failed ? 'bg-rose-500/80 text-white' : 'bg-black/60 text-cyan-100'}`}>
          {voice.failed ? t('voiceFailed') : t('voicePreparing')}
        </p>
      )}
      {failed && <p role="status" className="absolute inset-0 flex items-center justify-center bg-black/80 p-5 text-center text-sm">{t('videoUnavailable')}</p>}
    </div>
  );
}
