// ============================================================
// Speaking practice: a live dialogue with Aia in the target language. The
// learner types or speaks (microphone -> speech-to-text), Aia answers, corrects
// the phrase and gives a pronunciation tip. "I did not understand" makes Aia
// explain her last line briefly in the learner's own language and come back to
// practice. Aia's lines are spoken through the avatar (video / voice / text).
// ============================================================
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import { HelpCircle, Loader2, Play, Send, Turtle } from 'lucide-react';
import { DialogueTurn, SpeakingOpening, SubmitResult, sendDialogue, startAttempt, submitAttempt } from '../../services/aiaTeacherService';
import { limitInfoFrom } from '../../services/liveAvatarService';
import { toolPrimaryButton, toolSecondaryButton } from '../tools/ToolShell';
import MicButton from './MicButton';
import { AvatarController, speakLines } from './speakLines';
import { SkillProps } from './types';

interface Turn {
  role: 'aia' | 'learner';
  text: string;
  romanization?: string | null;
  explanation?: string | null;
  correction?: DialogueTurn['correction'];
  tip?: string | null;
}

const MAX_CLIP_SECONDS = 30;

export default function SpeakingPractice({ avatar, ...props }: SkillProps & { avatar: AvatarController }) {
  const { t } = useTranslation('languageTeacher');
  const { source, target, level, speechAvailable, onUsage, onLimit, onProgressChanged, refreshUsage } = props;
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [scenario, setScenario] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [result, setResult] = useState<SubmitResult | null>(null);

  const fail = (err: unknown) => {
    const info = limitInfoFrom(err);
    if (info) onLimit(info);
    else setError(true);
  };

  const begin = async () => {
    setBusy(true);
    setError(false);
    setResult(null);
    try {
      const res = await startAttempt<SpeakingOpening>({ skill: 'speaking', sourceLanguage: source, targetLanguage: target, level });
      setAttemptId(res.data.attemptId);
      setScenario(res.data.content.scenario);
      setTurns([{ role: 'aia', text: res.data.content.opening, romanization: res.data.content.romanization }]);
      onUsage(res.usage);
      void speakLines(avatar, [{ text: res.data.content.opening, lang: target }]);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const send = async (opts: { text?: string; needsHelp?: boolean; viaSpeech?: boolean }) => {
    if (!attemptId || busy) return;
    const text = opts.text?.trim();
    setBusy(true);
    setError(false);
    if (text) setTurns((prev) => [...prev, { role: 'learner', text }]);
    setMessage('');
    try {
      const res = await sendDialogue(attemptId, { message: text, needsHelp: opts.needsHelp ?? false, viaSpeech: opts.viaSpeech ?? false });
      const d = res.data;
      setTurns((prev) => [...prev, { role: 'aia', text: d.reply, romanization: d.romanization, explanation: d.explanation, correction: d.correction, tip: d.pronunciationTip }]);
      onUsage(res.usage);
      // Explanation in the learner's language first, then the practice line in the target language.
      void speakLines(avatar, [{ text: d.explanation, lang: source }, { text: d.reply, lang: target }]);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    if (!attemptId) return;
    setBusy(true);
    setError(false);
    try {
      const res = await submitAttempt(attemptId, {});
      setResult(res.data);
      onUsage(res.usage);
      onProgressChanged();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const lastAia = [...turns].reverse().find((x) => x.role === 'aia');
  const hasLearnerTurn = turns.some((x) => x.role === 'learner');

  if (!attemptId) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-cdc-muted">{t('speaking.intro')}</p>
        <button type="button" onClick={begin} disabled={busy} className={`${toolPrimaryButton} self-start`}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {busy ? t('preparing') : t('speaking.start')}
        </button>
        {error && <p className="text-sm text-red-600" role="alert">{t('errors.generic')}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {scenario && <p className="text-sm italic text-cdc-muted">{scenario}</p>}

      <div className="flex max-h-96 flex-col gap-3 overflow-y-auto" aria-live="polite">
        {turns.map((turn, i) => (
          <div key={i} className={`flex flex-col ${turn.role === 'learner' ? 'items-end' : 'items-start'}`}>
            <div className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm ${turn.role === 'learner' ? 'bg-gradient-to-br from-cyan-500 to-purple-600 text-white' : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200'}`}>
              {turn.explanation && <p className="mb-1.5 rounded-lg bg-white/70 px-2 py-1 text-xs text-slate-700 dark:bg-slate-900/40 dark:text-slate-300">{turn.explanation}</p>}
              <p>{turn.text}</p>
              {turn.romanization && <p className="text-xs opacity-70">{turn.romanization}</p>}
            </div>
            {turn.correction && (
              <p className="mt-1 max-w-[88%] text-xs text-amber-700 dark:text-amber-400">
                {t('speaking.better')}: <strong>{turn.correction.corrected}</strong>
                {turn.correction.note ? ` — ${turn.correction.note}` : ''}
              </p>
            )}
            {turn.tip && <p className="mt-0.5 max-w-[88%] text-xs text-cdc-muted">{t('speaking.pronunciationTip')}: {turn.tip}</p>}
          </div>
        ))}
      </div>

      {error && <p className="text-sm text-red-600" role="alert">{t('errors.generic')}</p>}

      {!result ? (
        <>
          <div className="flex flex-wrap items-start gap-2">
            <input
              value={message}
              onChange={(e) => setMessage(e.target.value.slice(0, 500))}
              onKeyDown={(e) => e.key === 'Enter' && message.trim() && void send({ text: message })}
              placeholder={t('speaking.placeholder')}
              disabled={busy}
              aria-label={t('speaking.placeholder')}
              className="min-w-[10rem] flex-1 rounded-full border border-cdc-border bg-cdc-surface px-4 py-2 text-sm"
            />
            <button type="button" onClick={() => void send({ text: message })} disabled={busy || !message.trim()} className={toolPrimaryButton} aria-label={t('speaking.send')}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
              {t('speaking.send')}
            </button>
            {speechAvailable && <MicButton lang={target} maxSeconds={MAX_CLIP_SECONDS} disabled={busy} onTranscript={(text) => void send({ text, viaSpeech: true })} onLimit={onLimit} onBilled={refreshUsage} />}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void send({ needsHelp: true })} disabled={busy} className={toolSecondaryButton}>
              <HelpCircle className="h-4 w-4" aria-hidden="true" />
              {t('speaking.didntUnderstand')}
            </button>
            {lastAia && (
              <>
                <button type="button" onClick={() => void speakLines(avatar, [{ text: lastAia.text, lang: target }])} className={toolSecondaryButton}>
                  <Play className="h-4 w-4" aria-hidden="true" />
                  {t('speaking.replay')}
                </button>
                <button type="button" onClick={() => void speakLines(avatar, [{ text: lastAia.text, lang: target, speed: 'slow' }])} className={toolSecondaryButton}>
                  <Turtle className="h-4 w-4" aria-hidden="true" />
                  {t('speaking.replaySlow')}
                </button>
              </>
            )}
            <button type="button" onClick={finish} disabled={busy || !hasLearnerTurn} className={toolSecondaryButton}>
              {t('speaking.finish')}
            </button>
          </div>
        </>
      ) : (
        <section className="flex flex-col gap-2 rounded-xl border border-cdc-border bg-cdc-surface p-4" aria-label={t('speaking.result')}>
          <p className="text-sm font-bold text-cdc-ink">{t('score', { score: result.score })}</p>
          {result.mistakes.length > 0 ? (
            <ul className="flex flex-col gap-1 text-sm text-cdc-ink">
              {result.mistakes.map((m, i) => (
                <li key={i}>
                  <span className="text-red-600 line-through">{m.original}</span> → <span className="font-semibold text-emerald-700">{m.correction}</span>
                  {m.explanation && <span className="text-cdc-muted"> — {m.explanation}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-cdc-muted">{t('speaking.noMistakes')}</p>
          )}
          <button type="button" onClick={() => { setAttemptId(null); setResult(null); setTurns([]); }} className={`${toolPrimaryButton} self-start`}>
            {t('speaking.another')}
          </button>
        </section>
      )}
    </div>
  );
}
