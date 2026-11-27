// The left-hand side of the Aia stage demo: the animated voice orb, Aia's words as clean
// subtitles, the microphone and the text field, and the three stage buttons. Nothing
// else - no admin banners, no daily-cost bar (usage sits behind the small info icon).
import { FormEvent, MutableRefObject, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Building2, Loader2, MessagesSquare, Mic, Palette, RotateCcw, Send, Square, X } from 'lucide-react';
import type { UsageSnapshot } from '../../services/liveAvatarService';
import type { DemoLine, DemoScene } from '../../services/aiaDemoService';
import UsageInfo from './UsageInfo';
import VoiceOrb from './VoiceOrb';
import type { DemoNotice, OrbState } from './useAiaDemo';

interface Props {
  phase: OrbState;
  levelRef: MutableRefObject<number>;
  lines: DemoLine[];
  notice: DemoNotice | null;
  usage: UsageSnapshot | null;
  fallbackUsed: boolean;
  onScene: (scene: DemoScene) => void;
  onSend: (text: string) => void;
  onMic: () => void;
  onInterrupt: () => void;
  onReset: () => void;
  onUsageOpen: () => void;
}

const SCENES: Array<{ scene: DemoScene; icon: typeof Building2 }> = [
  { scene: 'who', icon: Building2 },
  { scene: 'design', icon: Palette },
  { scene: 'free', icon: MessagesSquare },
];

export default function VoicePanel({ phase, levelRef, lines, notice, usage, fallbackUsed, onScene, onSend, onMic, onInterrupt, onReset, onUsageOpen }: Props) {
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

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || phase !== 'ready') return;
    onSend(text);
    setText('');
  };

  return (
    <div data-testid="voice-panel" className="relative flex flex-col gap-4 rounded-3xl border border-white/10 bg-gradient-to-b from-indigo-950 via-slate-900 to-slate-950 p-4 sm:p-6">
      <div className="flex items-center justify-end gap-1">
        <button type="button" onClick={onReset} aria-label={t('voice.reset')} title={t('voice.reset')} data-testid="reset-demo" className="rounded-full p-2 text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400">
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
        </button>
        <UsageInfo usage={usage} fallbackUsed={fallbackUsed} onOpen={onUsageOpen} />
      </div>

      <VoiceOrb state={phase} levelRef={levelRef} label={`${t('subtitles.aia')}: ${t(`state.${phase}`)}`} />
      <p data-testid="orb-status" aria-live="polite" className="-mt-1 text-center text-sm font-bold tracking-wide text-cyan-200">
        {t(`state.${phase}`)}
      </p>

      <div data-testid="subtitles" aria-live="polite" className="min-h-[7.5rem] max-h-56 overflow-y-auto rounded-2xl bg-black/25 px-4 py-3">
        {!lastAia && !lastGuest && <p className="text-center text-sm text-slate-400">{t('subtitles.empty')}</p>}
        {lastGuest && (
          <p data-testid="subtitle-guest" className="mb-2 break-words text-xs leading-relaxed text-slate-400">
            <span className="font-semibold text-slate-300">{t('subtitles.you')}: </span>
            {lastGuest.text}
          </p>
        )}
        {lastAia && (
          <p data-testid="subtitle-aia" className="break-words text-base font-medium leading-relaxed text-white sm:text-lg">
            {lastAia.text}
          </p>
        )}
      </div>

      {notice && (
        <p role="status" data-testid="notice" data-notice={notice} className="text-center text-xs text-amber-300">
          {t(`notices.${notice}`)}
        </p>
      )}

      <form onSubmit={submit} className="flex items-center gap-2">
        <button
          type="button"
          onClick={onMic}
          disabled={busy}
          aria-pressed={phase === 'listening'}
          aria-label={phase === 'listening' ? t('voice.stop') : t('voice.speak')}
          data-testid="mic-button"
          className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-slate-950 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-60 ${phase === 'listening' ? 'bg-emerald-300' : 'bg-cyan-300 hover:bg-cyan-200'}`}
        >
          {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : phase === 'listening' ? <Square className="h-5 w-5" aria-hidden="true" /> : <Mic className="h-5 w-5" aria-hidden="true" />}
        </button>
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, 600))}
          placeholder={t('voice.placeholder')}
          aria-label={t('voice.placeholder')}
          disabled={busy}
          data-testid="chat-input"
          className="h-12 min-w-0 flex-1 rounded-full border border-white/15 bg-slate-900/80 px-4 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
        />
        {phase === 'speaking' ? (
          <button type="button" onClick={onInterrupt} aria-label={t('voice.interrupt')} title={t('voice.interrupt')} data-testid="interrupt-button" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/20 text-slate-100 hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        ) : (
          <button type="submit" disabled={!text.trim() || phase !== 'ready'} aria-label={t('voice.send')} data-testid="send-button" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-indigo-500 text-white hover:bg-indigo-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-50">
            <Send className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </form>

      <div role="group" aria-label={t('scenes.label')} className="flex flex-col gap-2">
        {SCENES.map(({ scene, icon: Icon }) => (
          <button
            key={scene}
            type="button"
            disabled={phase !== 'ready'}
            onClick={() => {
              onScene(scene);
              if (scene === 'free') focusWhenReady.current = true;
            }}
            data-testid={`scene-${scene}`}
            className="flex items-center gap-3 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-3 text-left text-sm font-semibold text-slate-100 transition-colors hover:border-cyan-400/60 hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 disabled:opacity-50"
          >
            <Icon className="h-5 w-5 shrink-0 text-cyan-300" aria-hidden="true" />
            <span className="min-w-0 break-words">{t(`scenes.${scene}`)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
