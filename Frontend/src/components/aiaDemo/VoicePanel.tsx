// The left-hand side of the Aia stage demo, as one "now playing" card: vector cover art with the animated
// voice orb (a click toggles the microphone), a status pill with an equalizer, Aia's words as big
// streaming subtitles (like synced lyrics), the three stage scenes as a short list, and a search-bar
// style input with a big round microphone button. Nothing else - no admin banners, no cost bar
// (usage sits behind the small icon in the top bar). The art is in ./art, the orb in ./VoiceOrb.
// Above the input: the AI effort picker (Auto / fast / deep) and its one-time fallback pill (./EffortTierPicker).
import { FormEvent, MutableRefObject, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { ArrowUp, Loader2, MessageCircle, Mic, Palette, Play, Sparkles, Square, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { DemoLanguage, DemoLine, DemoScene } from '../../services/aiaDemoService';
import AiaCover from './art/AiaCover';
import EqBars from './art/EqBars';
import VoiceOrb from './VoiceOrb';
import EffortTierPicker, { EffortFallbackPill } from './EffortTierPicker';
import type { DemoNotice, OrbState } from './useAiaDemo';
import type { EffortTierState } from './useEffortTier';

interface Props {
  phase: OrbState;
  levelRef: MutableRefObject<number>;
  lines: DemoLine[];
  lineLanguage: DemoLanguage;
  notice: DemoNotice | null;
  effort: Pick<EffortTierState, 'tier' | 'statuses' | 'fallbackNotice' | 'select' | 'dismissFallback'>;
  onScene: (scene: DemoScene) => void;
  onSend: (text: string) => void;
  onMic: () => void;
  onInterrupt: () => void;
}

// The look of each scene row: an icon tile and its tint. The "design" scene is the headline demo, so it is the
// filled one (the Spotify "play" colour); the other two are quiet.
const SCENES: Array<{ scene: DemoScene; icon: LucideIcon; tile: string; row: string }> = [
  { scene: 'who', icon: Sparkles, tile: 'bg-gradient-to-br from-aia-cyan/30 to-aia-cyan/5 text-aia-cyan-soft', row: 'border-white/[0.07] bg-white/[0.04] hover:bg-white/[0.09]' },
  { scene: 'design', icon: Palette, tile: 'bg-gradient-to-br from-aia-violet to-aia-magenta text-white shadow-[0_6px_16px_-6px_rgba(217,70,239,0.8)]', row: 'border-aia-violet/40 bg-gradient-to-r from-aia-violet/25 via-aia-indigo/15 to-aia-magenta/15 hover:from-aia-violet/35 hover:to-aia-magenta/25' },
  { scene: 'free', icon: MessageCircle, tile: 'bg-gradient-to-br from-aia-indigo/45 to-aia-violet/10 text-aia-violet-soft', row: 'border-white/[0.07] bg-white/[0.04] hover:bg-white/[0.09]' },
];

// Status dot / equalizer colour per orb state.
const TONE: Record<OrbState, string> = { ready: 'text-aia-faint', listening: 'text-aia-cyan', thinking: 'text-aia-violet-soft', speaking: 'text-aia-magenta' };

// Reveals a line word by word (about one word per 45 ms); with "reduce motion" the whole line at once.
function useStreamed(text: string): string {
  const [shown, setShown] = useState('');
  useEffect(() => {
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || !text) {
      setShown(text);
      return;
    }
    const tokens = text.split(/(\s+)/);
    let count = 0;
    setShown('');
    const timer = setInterval(() => {
      count += 2;
      setShown(tokens.slice(0, count).join(''));
      if (count >= tokens.length) clearInterval(timer);
    }, 45);
    return () => clearInterval(timer);
  }, [text]);
  return shown;
}

export default function VoicePanel({ phase, levelRef, lines, lineLanguage, notice, effort, onScene, onSend, onMic, onInterrupt }: Props) {
  const { t } = useTranslation('aiaDemo');
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  // The text field is disabled while Aia is thinking; after the "free dialogue" scene it gets the cursor back.
  const focusWhenReady = useRef(false);
  useEffect(() => {
    if (phase === 'ready' && focusWhenReady.current) {
      focusWhenReady.current = false;
      inputRef.current?.focus();
    }
  }, [phase]);

  const busy = phase === 'thinking';
  const lastAia = [...lines].reverse().find((l) => l.role === 'aia');
  const lastGuest = [...lines].reverse().find((l) => l.role === 'guest');
  const streamed = useStreamed(lastAia?.text ?? '');
  const lyricsRef = useRef<HTMLDivElement | null>(null);
  // Follow the words as they appear (long answers scroll inside the subtitle area, not the page).
  useEffect(() => {
    const el = lyricsRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [streamed]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || phase !== 'ready') return;
    onSend(text);
    setText('');
  };

  return (
    <section
      data-testid="voice-panel"
      aria-label={t('subtitles.aia')}
      className="relative isolate overflow-hidden rounded-[28px] border border-white/[0.09] bg-gradient-to-b from-[#1A1448] via-aia-panel to-aia-panel shadow-[0_40px_90px_-40px_rgba(139,92,246,0.55)]"
    >
      {/* At most 340px high, not a share of the card: the art ends above the subtitles however long they get. On a
          narrow card the 6:5 shape of the picture decides the height, so it is never cropped (or wider than the card). */}
      <AiaCover className="pointer-events-none absolute inset-x-0 top-0 -z-10 aspect-[6/5] max-h-[340px] w-full" />

      <div className="flex flex-col items-center px-4 pb-5 pt-5 text-center sm:px-6">
        <div className="inline-flex items-center gap-2.5 rounded-full border border-white/[0.1] bg-aia-night/50 px-3.5 py-1.5 backdrop-blur-md">
          <EqBars active={phase !== 'ready'} className={`transition-colors ${TONE[phase]}`} />
          <span data-testid="orb-status" aria-live="polite" className="text-xs font-semibold tracking-wide text-aia-ink">
            {t(`state.${phase}`)}
          </span>
        </div>

        <VoiceOrb state={phase} levelRef={levelRef} label={`${t('subtitles.aia')}: ${t(`state.${phase}`)}`} hint={t('voice.orbHint')} onClick={onMic} disabled={busy} />

        {/* Like synced lyrics: a few lines high, follows the words as they appear, so the card never outgrows the
            screen however long Aia's answer is (the inner `m-auto` centres short text and top-aligns long text). */}
        <div
          ref={lyricsRef}
          data-testid="subtitles"
          className="mb-4 flex max-h-[8.75rem] min-h-[88px] w-full flex-col overflow-y-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          // a soft fade at both edges, so a line cut by the scroll looks intended
          style={{ maskImage: 'linear-gradient(to bottom, transparent 0, #000 14px, #000 calc(100% - 14px), transparent 100%)', WebkitMaskImage: 'linear-gradient(to bottom, transparent 0, #000 14px, #000 calc(100% - 14px), transparent 100%)' }}
        >
          <div className="m-auto flex flex-col items-center gap-2 py-0.5">
            {!lastAia && !lastGuest && <p className="text-sm text-aia-mute">{t('subtitles.empty')}</p>}
            {lastGuest && (
              <p data-testid="subtitle-guest" className="break-words text-xs leading-relaxed text-aia-faint">
                <span className="font-semibold text-aia-mute">{t('subtitles.you')}: </span>
                {lastGuest.text}
              </p>
            )}
            {lastAia && (
              <>
                <p data-testid="subtitle-aia" lang={lineLanguage} aria-hidden="true" className="break-words text-[16px] font-semibold leading-snug tracking-tight text-white sm:text-[17.5px]">
                  {streamed}
                </p>
                <p className="sr-only" aria-live="polite">{lastAia.text}</p>
              </>
            )}
          </div>
        </div>

        {notice && (
          <p role="status" data-testid="notice" data-notice={notice} className="mb-4 w-full rounded-xl border border-amber-300/25 bg-amber-300/[0.07] px-3 py-2 text-xs leading-relaxed text-amber-200">
            {t(`notices.${notice}`)}
          </p>
        )}

        <div role="group" aria-label={t('scenes.label')} className="mb-4 flex w-full flex-col gap-2">
          {SCENES.map(({ scene, icon: Icon, tile, row }) => (
            <button
              key={scene}
              type="button"
              disabled={phase !== 'ready'}
              onClick={() => {
                onScene(scene);
                if (scene === 'free') focusWhenReady.current = true;
              }}
              data-testid={`scene-${scene}`}
              className={`group flex w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-aia-cyan/70 disabled:cursor-not-allowed disabled:opacity-50 ${row}`}
            >
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tile}`}>
                <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 break-words text-[13px] font-medium leading-snug text-aia-ink">{t(`scenes.${scene}`)}</span>
              <span aria-hidden="true" className="flex h-7 w-7 shrink-0 translate-x-1 items-center justify-center rounded-full bg-white text-aia-night opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100">
                <Play className="h-3 w-3 fill-current" />
              </span>
            </button>
          ))}
        </div>

        {effort.fallbackNotice && <EffortFallbackPill resetAt={effort.fallbackNotice.resetAt} onDismiss={effort.dismissFallback} />}
        <EffortTierPicker tier={effort.tier} statuses={effort.statuses} onSelect={effort.select} />

        <form onSubmit={submit} className="flex w-full items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.07] p-1.5 transition focus-within:border-aia-cyan/50 focus-within:bg-white/[0.1]">
          <button
            type="button"
            onClick={onMic}
            disabled={busy}
            aria-pressed={phase === 'listening'}
            aria-label={phase === 'listening' ? t('voice.stop') : t('voice.speak')}
            data-testid="mic-button"
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition hover:scale-[1.06] focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 disabled:opacity-60 disabled:hover:scale-100 ${
              phase === 'listening'
                ? 'animate-pulse bg-gradient-to-br from-aia-magenta to-aia-violet text-white ring-4 ring-aia-cyan/30'
                : 'bg-gradient-to-br from-aia-cyan to-aia-violet text-aia-night shadow-[0_8px_22px_-6px_rgba(34,211,238,0.65)]'
            }`}
          >
            {busy ? <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" /> : phase === 'listening' ? <Square className="h-4 w-4 fill-current" aria-hidden="true" /> : <Mic className="h-[18px] w-[18px]" aria-hidden="true" />}
          </button>
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, 600))}
            placeholder={t('voice.placeholder')}
            aria-label={t('voice.placeholder')}
            disabled={busy}
            autoComplete="off"
            data-testid="chat-input"
            className="min-w-0 flex-1 bg-transparent px-1.5 text-[13px] text-white placeholder:text-aia-faint focus:outline-none"
          />
          {phase === 'speaking' ? (
            <button type="button" onClick={onInterrupt} aria-label={t('voice.interrupt')} title={t('voice.interrupt')} data-testid="interrupt-button" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/20 text-aia-ink transition hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-aia-cyan/70">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <button type="submit" disabled={!text.trim() || phase !== 'ready'} aria-label={t('voice.send')} data-testid="send-button" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-aia-night transition hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-aia-cyan/80 disabled:opacity-35 disabled:hover:scale-100">
              <ArrowUp className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          )}
        </form>
        <p className={`mt-3 h-4 text-[11px] font-medium text-aia-cyan-soft transition-opacity ${phase === 'listening' ? 'opacity-100' : 'opacity-0'}`} aria-hidden={phase !== 'listening'}>
          {t('voice.micOn')}
        </p>
      </div>
    </section>
  );
}
