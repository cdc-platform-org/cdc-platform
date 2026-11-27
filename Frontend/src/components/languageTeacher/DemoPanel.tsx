// ============================================================
// Presentation demo for a jury / guests. Aia introduces herself in the
// explanation language (Georgian by default) — who she is, the four skills and
// what sets her apart — answers questions in natural Georgian, shows a short
// target-language example when asked (explained again in Georgian), and
// thanks the jury at the end. The introduction and the thanks are FIXED copy
// from the backend (no model call, no cost, never off-script); only free-form
// questions go to the model. If a guest simply starts talking, Aia introduces
// herself first. Everything is spoken through the same avatar as the practice.
// ============================================================
import { useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Heart, Loader2, Send, Sparkles } from 'lucide-react';
import { DemoReply, askAiaDemo, getDemoScript } from '../../services/aiaTeacherService';
import { limitInfoFrom } from '../../services/liveAvatarService';
import { toolPrimaryButton, toolSecondaryButton } from '../tools/ToolShell';
import MicButton from './MicButton';
import { AvatarController, speakLines } from './speakLines';
import { SkillProps, languageName } from './types';

interface DemoTurn {
  role: 'aia' | 'guest';
  text: string;
  example?: DemoReply['example'];
}

const MAX_CLIP_SECONDS = 20;

export default function DemoPanel({ avatar, ...props }: SkillProps & { avatar: AvatarController }) {
  const { t, i18n } = useTranslation('languageTeacher');
  const { source, target, speechAvailable, onUsage, onLimit, refreshUsage } = props;
  const [turns, setTurns] = useState<DemoTurn[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [introDone, setIntroDone] = useState(false);
  const [closed, setClosed] = useState(false);
  // What the server gets as context: the last few lines, kept outside React state so a
  // flow that adds several lines in a row (intro, then the answer) always sees all of them.
  const historyRef = useRef<{ role: 'aia' | 'guest'; text: string }[]>([]);
  const scriptRef = useRef<{ lang: string; intro: string; closing: string } | null>(null);

  const push = (turn: DemoTurn) => {
    historyRef.current.push({ role: turn.role, text: turn.text });
    setTurns((prev) => [...prev, turn]);
  };

  const loadScript = async () => {
    if (scriptRef.current?.lang !== source) scriptRef.current = { lang: source, ...(await getDemoScript(source)) };
    return scriptRef.current;
  };

  const playIntro = async () => {
    const script = await loadScript();
    push({ role: 'aia', text: script.intro });
    setIntroDone(true);
    await speakLines(avatar, [{ text: script.intro, lang: source }]);
  };

  const playClosing = async () => {
    const script = await loadScript();
    push({ role: 'aia', text: script.closing });
    setClosed(true);
    await speakLines(avatar, [{ text: script.closing, lang: source }]);
  };

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      await work();
    } catch (err) {
      const info = limitInfoFrom(err);
      if (info) onLimit(info);
      else setError(true);
    } finally {
      setBusy(false);
    }
  };

  const ask = (question: string) =>
    run(async () => {
      const q = question.trim();
      if (!q || closed) return;
      setInput('');
      if (!introDone) await playIntro(); // a guest who just starts talking first meets Aia's introduction
      const history = historyRef.current.slice(-6);
      push({ role: 'guest', text: q });
      const res = await askAiaDemo({ question: q, history, sourceLanguage: source, targetLanguage: target });
      onUsage(res.usage);
      const reply = res.data;
      push({ role: 'aia', text: reply.answer, example: reply.example });
      // Answer in Georgian, then the example in the target language, then its explanation in Georgian again.
      await speakLines(avatar, [
        { text: reply.answer, lang: source },
        { text: reply.example?.text, lang: target },
        { text: reply.example?.explanation, lang: source },
      ]);
      if (reply.wantsToClose) await playClosing();
    });

  const reset = () => {
    historyRef.current = [];
    setTurns([]);
    setIntroDone(false);
    setClosed(false);
    setError(false);
  };

  const suggestions = [t('demo.suggestWho'), t('demo.suggestExample', { language: languageName(target, i18n.language) }), t('demo.suggestCost')];

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-cdc-muted">{t('demo.intro')}</p>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void run(playIntro)} disabled={busy || closed} className={toolPrimaryButton}>
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          {t('demo.introduce')}
        </button>
        <button type="button" onClick={() => void run(playClosing)} disabled={busy || closed} className={toolSecondaryButton}>
          <Heart className="h-4 w-4" aria-hidden="true" />
          {t('demo.thank')}
        </button>
        {(turns.length > 0 || closed) && (
          <button type="button" onClick={reset} disabled={busy} className={toolSecondaryButton}>
            {t('demo.newDemo')}
          </button>
        )}
      </div>

      {!closed && (
        <div className="flex flex-wrap gap-2" aria-label={t('demo.suggestions')}>
          {suggestions.map((s) => (
            <button key={s} type="button" onClick={() => void ask(s)} disabled={busy} className="rounded-full border border-cdc-border px-3 py-1 text-xs font-semibold text-cdc-ink hover:bg-slate-50 disabled:opacity-60 dark:hover:bg-slate-800">
              {s}
            </button>
          ))}
        </div>
      )}

      <div className="flex max-h-96 flex-col gap-3 overflow-y-auto" aria-live="polite">
        {turns.map((turn, i) => (
          <div key={i} className={`flex flex-col ${turn.role === 'guest' ? 'items-end' : 'items-start'}`}>
            <div className={`max-w-[92%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm ${turn.role === 'guest' ? 'bg-gradient-to-br from-cyan-500 to-purple-600 text-white' : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200'}`}>
              {turn.text}
            </div>
            {turn.example && (
              <div className="mt-1 max-w-[92%] rounded-xl border border-cdc-border bg-cdc-surface px-3 py-2 text-sm">
                <p className="text-xs font-bold uppercase tracking-wide text-cdc-muted">{t('demo.example', { language: languageName(target, i18n.language) })}</p>
                <p className="font-semibold text-cdc-ink">{turn.example.text}</p>
                {turn.example.romanization && <p className="text-xs text-cdc-muted">{turn.example.romanization}</p>}
                <p className="mt-1 text-cdc-ink">{turn.example.explanation}</p>
              </div>
            )}
          </div>
        ))}
      </div>

      {error && <p className="text-sm text-red-600" role="alert">{t('errors.generic')}</p>}

      {!closed && (
        <div className="flex flex-wrap items-start gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value.slice(0, 400))}
            onKeyDown={(e) => e.key === 'Enter' && input.trim() && void ask(input)}
            placeholder={t('demo.placeholder')}
            aria-label={t('demo.placeholder')}
            disabled={busy}
            className="min-w-[10rem] flex-1 rounded-full border border-cdc-border bg-cdc-surface px-4 py-2 text-sm"
          />
          <button type="button" onClick={() => void ask(input)} disabled={busy || !input.trim()} className={toolPrimaryButton} aria-label={t('demo.ask')}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
            {t('demo.ask')}
          </button>
          {speechAvailable && <MicButton lang={source} maxSeconds={MAX_CLIP_SECONDS} disabled={busy} onTranscript={(text) => void ask(text)} onLimit={onLimit} onBilled={refreshUsage} />}
        </div>
      )}
    </div>
  );
}
