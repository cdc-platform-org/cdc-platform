// The left-hand side of the Aia stage demo, as one calm "zen" column: a status pill, the animated
// voice orb (a click toggles the microphone), Aia's words as streaming subtitles, the three stage
// buttons, and a floating input capsule (microphone, text, send). Nothing else - no admin banners,
// no cost bar (usage sits behind the small icon in the top bar).
import { FormEvent, MutableRefObject, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { ArrowRight, Loader2, Mic, Square, X } from 'lucide-react';
import type { DemoLanguage, DemoLine, DemoScene } from '../../services/aiaDemoService';
import VoiceOrb from './VoiceOrb';
import type { DemoNotice, OrbState } from './useAiaDemo';

interface Props {
  phase: OrbState;
  levelRef: MutableRefObject<number>;
  lines: DemoLine[];
  lineLanguage: DemoLanguage;
  notice: DemoNotice | null;
  onScene: (scene: DemoScene) => void;
  onSend: (text: string) => void;
  onMic: () => void;
  onInterrupt: () => void;
}

const SCENES: Array<{ scene: DemoScene; icon: string }> = [
  { scene: 'who', icon: '✨' },
  { scene: 'design', icon: '🎨' },
  { scene: 'free', icon: '💬' },
];

const DOT: Record<OrbState, string> = { ready: 'bg-teal-400', listening: 'bg-emerald-300', thinking: 'bg-indigo-400', speaking: 'bg-violet-400' };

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

export default function VoicePanel({ phase, levelRef, lines, lineLanguage, notice, onScene, onSend, onMic, onInterrupt }: Props) {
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

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || phase !== 'ready') return;
    onSend(text);
    setText('');
  };

  return (
    <div data-testid="voice-panel" className="flex flex-col items-center text-center">
      <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3.5 py-1.5">
        <span className={`h-1.5 w-1.5 rounded-full transition-colors ${DOT[phase]} ${phase === 'listening' ? 'animate-pulse' : ''}`} />
        <span data-testid="orb-status" aria-live="polite" className="text-xs font-medium tracking-wide text-slate-300">
          {t(`state.${phase}`)}
        </span>
      </div>

      <VoiceOrb state={phase} levelRef={levelRef} label={`${t('subtitles.aia')}: ${t(`state.${phase}`)}`} hint={t('voice.orbHint')} onClick={onMic} disabled={busy} />

      <div data-testid="subtitles" className="mb-6 mt-4 flex min-h-[96px] w-full max-w-md flex-col items-center justify-center gap-2 px-2">
        {!lastAia && !lastGuest && <p className="text-sm text-slate-500">{t('subtitles.empty')}</p>}
        {lastGuest && (
          <p data-testid="subtitle-guest" className="break-words text-xs leading-relaxed text-slate-500">
            <span className="font-semibold text-slate-400">{t('subtitles.you')}: </span>
            {lastGuest.text}
          </p>
        )}
        {lastAia && (
          <>
            <p data-testid="subtitle-aia" lang={lineLanguage} aria-hidden="true" className="break-words text-[15px] leading-relaxed text-slate-100 sm:text-base">
              {streamed}
            </p>
            <p className="sr-only" aria-live="polite">{lastAia.text}</p>
          </>
        )}
      </div>

      {notice && (
        <p role="status" data-testid="notice" data-notice={notice} className="mb-4 max-w-md text-xs text-amber-300/90">
          {t(`notices.${notice}`)}
        </p>
      )}

      <div role="group" aria-label={t('scenes.label')} className="mb-6 flex w-full max-w-md flex-wrap items-center justify-center gap-2">
        {SCENES.map(({ scene, icon }, i) => (
          <button
            key={scene}
            type="button"
            disabled={phase !== 'ready'}
            onClick={() => {
              onScene(scene);
              if (scene === 'free') focusWhenReady.current = true;
            }}
            data-testid={`scene-${scene}`}
            className={`rounded-full border px-3.5 py-2 text-xs font-medium transition hover:bg-white/[0.1] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60 disabled:opacity-50 ${
              i === 1 ? 'border-teal-400/40 bg-white/[0.07] text-white' : 'border-white/[0.08] bg-white/[0.03] text-slate-300'
            }`}
          >
            <span aria-hidden="true">{icon} </span>
            {t(`scenes.${scene}`)}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="flex w-full max-w-md items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] p-1.5 backdrop-blur-xl transition focus-within:border-teal-400/40">
        <button
          type="button"
          onClick={onMic}
          disabled={busy}
          aria-pressed={phase === 'listening'}
          aria-label={phase === 'listening' ? t('voice.stop') : t('voice.speak')}
          data-testid="mic-button"
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60 disabled:opacity-60 ${phase === 'listening' ? 'bg-teal-500 text-[#090C12]' : 'bg-white/[0.04] text-slate-300 hover:bg-white/[0.09]'}`}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : phase === 'listening' ? <Square className="h-4 w-4" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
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
          className="min-w-0 flex-1 bg-transparent px-1.5 text-[13px] text-white placeholder:text-slate-500 focus:outline-none"
        />
        {phase === 'speaking' ? (
          <button type="button" onClick={onInterrupt} aria-label={t('voice.interrupt')} title={t('voice.interrupt')} data-testid="interrupt-button" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 text-slate-200 transition hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : (
          <button type="submit" disabled={!text.trim() || phase !== 'ready'} aria-label={t('voice.send')} data-testid="send-button" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-500 text-[#090C12] transition hover:bg-teal-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-40">
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </form>
      <p className={`mt-3 h-4 text-[11px] font-medium text-teal-300/80 transition-opacity ${phase === 'listening' ? 'opacity-100' : 'opacity-0'}`} aria-hidden={phase !== 'listening'}>
        {t('voice.micOn')}
      </p>
    </div>
  );
}
