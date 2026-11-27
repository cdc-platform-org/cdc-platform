// ============================================================
// Presentation demo for a jury / guests. Aia introduces herself in the
// explanation language (Georgian by default) — who she is, the four skills and
// what sets her apart — answers questions in natural Georgian, shows a short
// target-language example when asked (explained again in Georgian), and
// thanks the jury at the end. The introduction and the thanks are FIXED copy
// from the backend (no model call, no cost, never off-script); only free-form
// questions go to the model. If a guest simply starts talking, Aia introduces
// herself first. Everything is spoken through the same avatar as the practice.
// Quick language switch: Aia answers in the explanation language (Georgian by
// default); a chip - or simply asking in words - switches ONE answer to another
// language, followed by a short line back in the explanation language. Light,
// kind humour is on by default (it can be switched off for a serious room).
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
  /** The short line back in the explanation language after an answer in another language. */
  returnLine?: string | null;
}

const MAX_CLIP_SECONDS = 20;

export default function DemoPanel({ avatar, replyLanguages, ...props }: SkillProps & { avatar: AvatarController; replyLanguages: string[] }) {
  const { t, i18n } = useTranslation('languageTeacher');
  const { source, target, speechAvailable, onUsage, onLimit, refreshUsage } = props;
  const [turns, setTurns] = useState<DemoTurn[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [introDone, setIntroDone] = useState(false);
  const [closed, setClosed] = useState(false);
  // One-shot: applies to the next question only, then the conversation is back in the explanation language.
  const [oneShotLanguage, setOneShotLanguage] = useState<string | null>(null);
  const [humor, setHumor] = useState(true);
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
      const replyLanguage = oneShotLanguage ?? undefined;
      setOneShotLanguage(null); // the switch is spent: the next question is back in the explanation language
      if (!introDone) await playIntro(); // a guest who just starts talking first meets Aia's introduction
      const history = historyRef.current.slice(-6);
      push({ role: 'guest', text: q });
      const res = await askAiaDemo({ question: q, history, sourceLanguage: source, targetLanguage: target, replyLanguage, humor });
      onUsage(res.usage);
      const reply = res.data;
      const answerLanguage = reply.answerLanguage || source;
      push({ role: 'aia', text: reply.answer, example: reply.example, returnLine: reply.returnLine });
      // The answer in its language (Georgian by default), the example in the target language, its explanation back in
      // Georgian, and - after an answer in another language - one short line that returns to Georgian.
      await speakLines(avatar, [
        { text: reply.answer, lang: answerLanguage },
        { text: reply.example?.text, lang: target },
        { text: reply.example?.explanation, lang: source },
        { text: reply.returnLine, lang: source },
      ]);
      if (reply.wantsToClose) await playClosing();
    });

  const reset = () => {
    historyRef.current = [];
    setTurns([]);
    setIntroDone(false);
    setClosed(false);
    setError(false);
    setOneShotLanguage(null);
  };

  const suggestions = [t('demo.suggestWho'), t('demo.suggestExample', { language: languageName(target, i18n.language) }), t('demo.suggestCost'), t('demo.suggestJoke')];
  const switchable = replyLanguages.filter((code) => code !== source);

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

      {!closed && switchable.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('demo.answerIn')}>
          <span className="text-xs font-bold uppercase tracking-wide text-cdc-muted">{t('demo.answerIn')}</span>
          {switchable.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setOneShotLanguage((current) => (current === code ? null : code))}
              aria-pressed={oneShotLanguage === code}
              disabled={busy}
              className={`rounded-full border px-3 py-1 text-xs font-semibold disabled:opacity-60 ${oneShotLanguage === code ? 'border-purple-500 bg-purple-50 text-purple-800 dark:bg-purple-500/15 dark:text-purple-200' : 'border-cdc-border text-cdc-ink hover:bg-slate-50 dark:hover:bg-slate-800'}`}
            >
              {languageName(code, i18n.language)}
            </button>
          ))}
          {oneShotLanguage && <span className="text-xs text-cdc-muted">{t('demo.oneShotHint', { language: languageName(source, i18n.language) })}</span>}
        </div>
      )}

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
            {turn.returnLine && <p className="mt-1 max-w-[92%] text-xs text-cdc-muted">{turn.returnLine}</p>}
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
        <label className="flex items-center gap-2 text-xs font-semibold text-cdc-ink">
          <input type="checkbox" checked={humor} onChange={(e) => setHumor(e.target.checked)} />
          {t('demo.humor')}
        </label>
      )}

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
