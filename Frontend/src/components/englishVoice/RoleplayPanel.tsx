/**
 * Roleplay with the AI English mentor (investor / client / partner / contact): the agent speaks (speechSynthesis), the learner answers by
 * voice (SpeechRecognition, filled into the box to check before sending) or by typing. At most 12 replicas - 6 answers; the 6th answer
 * returns the written feedback. The server (services/englishVoice/practice.ts) enforces the limits and the budget; this only shows them.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Mic, Square, Volume2 } from 'lucide-react';
import { RoleplayFeedback, RoleplayLine, VoiceRole, VoiceSource, roleplayTurn, voiceErrorCode } from '../../services/englishVoiceService';
import { Accent, listen, speak, speechSupport, stopSpeaking } from './speech';

interface Props { source: VoiceSource; role: VoiceRole; accent: Accent; locale: string; startup: string; maxReplicas: number }

export default function RoleplayPanel({ source, role, accent, locale, startup, maxReplicas }: Props) {
  const { t } = useTranslation('englishVoice');
  const support = speechSupport();
  const [history, setHistory] = useState<RoleplayLine[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<RoleplayFeedback | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const started = history.length > 0;
  const answersLeft = maxReplicas / 2 - history.filter((l) => l.role === 'learner').length;

  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; stopRef.current?.(); stopSpeaking(); };
  }, []);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'nearest' }); }, [history.length, feedback]);

  async function turn(text: string | null) {
    setBusy(true);
    setError(null);
    const base = history;
    try {
      const res = await roleplayTurn(source, base, text, locale, startup || undefined);
      if (!aliveRef.current) return; // the dialog was closed while the answer was on its way: no state, no voice
      const next: RoleplayLine[] = [...base, ...(text === null ? [] : [{ role: 'learner' as const, text }]), { role: 'agent', text: res.reply }];
      setHistory(next);
      setDraft('');
      if (res.done && res.feedback) setFeedback(res.feedback);
      void speak(res.reply, accent);
    } catch (err) {
      if (!aliveRef.current) return;
      const code = voiceErrorCode(err);
      setError(t(`errors.${code ?? 'generic'}`, { defaultValue: t('errors.generic') }));
    } finally {
      setBusy(false);
    }
  }

  function toggleMic() {
    if (listening) { stopRef.current?.(); return; }
    setError(null);
    stopSpeaking();
    const stop = listen(accent, {
      onInterim: setDraft,
      onFinal: setDraft,
      onEnd: (e) => { setListening(false); if (e) setError(t(e === 'not-allowed' ? 'micDenied' : 'micError')); },
    });
    if (!stop) { setError(t('micError')); return; }
    stopRef.current = stop;
    setListening(true);
  }

  function restart() { stopSpeaking(); setHistory([]); setFeedback(null); setDraft(''); setError(null); }

  return (
    <div className="space-y-3">
      <p className="text-sm text-cdc-muted">{t('roleplay.intro', { role: t(`roles.${role}`) })}</p>
      {!support.recognition && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{t('noMic')}</p>}
      {!started ? (
        <button type="button" onClick={() => void turn(null)} disabled={busy} className="vip-btn-primary cursor-pointer disabled:opacity-60">
          {busy ? t('roleplay.starting') : t('roleplay.begin', { role: t(`roles.${role}`) })}
        </button>
      ) : (
        <ul className="max-h-72 space-y-2 overflow-y-auto rounded-xl border border-cdc-border bg-white p-3" aria-live="polite">
          {history.map((line, i) => (
            <li key={i} className={line.role === 'agent' ? 'text-sm text-cdc-ink' : 'rounded-lg bg-cdc-primary-soft p-2 text-sm text-cdc-primary-ink'}>
              <span className="mr-1 text-[11px] font-extrabold uppercase text-cdc-muted">{line.role === 'agent' ? t(`roles.${role}`) : t('roleplay.you')}</span>
              <span lang="en">{line.text}</span>
              {line.role === 'agent' && support.synthesis && (
                <button type="button" onClick={() => void speak(line.text, accent)} aria-label={t('roleplay.replay')} className="ml-1 cursor-pointer align-middle text-cdc-muted">
                  <Volume2 className="inline h-4 w-4" aria-hidden />
                </button>
              )}
            </li>
          ))}
          <div ref={endRef} />
        </ul>
      )}
      {error && <p role="alert" className="text-sm font-bold text-red-600">{error}</p>}
      {started && !feedback && (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim() && !busy) void turn(draft.trim()); }}>
          <p className="text-xs font-semibold text-cdc-muted">{t('roleplay.answersLeft', { n: answersLeft })}</p>
          <textarea value={draft} maxLength={600} rows={2} onChange={(e) => setDraft(e.target.value)} placeholder={t('roleplay.placeholder')} aria-label={t('roleplay.placeholder')} lang="en" disabled={busy} className="w-full rounded-lg border border-cdc-border p-2 text-sm" />
          <div className="flex flex-wrap gap-2">
            {support.recognition && (
              <button type="button" onClick={toggleMic} disabled={busy} className="vip-btn-secondary inline-flex cursor-pointer items-center gap-1 text-sm disabled:opacity-50">
                {listening ? <Square className="h-4 w-4" aria-hidden /> : <Mic className="h-4 w-4" aria-hidden />}
                {listening ? t('drill.stop') : t('roleplay.speak')}
              </button>
            )}
            <button type="submit" disabled={busy || !draft.trim()} className="vip-btn-primary cursor-pointer text-sm disabled:opacity-60">{busy ? t('roleplay.thinking') : t('roleplay.send')}</button>
          </div>
        </form>
      )}
      {feedback && (
        <section className="space-y-2 rounded-xl border border-cdc-border bg-white p-4" aria-labelledby="ev-feedback">
          <h3 id="ev-feedback" className="text-base font-extrabold text-cdc-ink">{t('feedback.title')} · {feedback.score}/100</h3>
          {(['grammar', 'vocabulary', 'arguments'] as const).map((k) => feedback[k].length > 0 && (
            <div key={k}>
              <p className="text-xs font-extrabold uppercase text-cdc-muted">{t(`feedback.${k}`)}</p>
              <ul className="list-disc pl-5 text-sm text-cdc-ink">{feedback[k].map((x, i) => <li key={i}>{x}</li>)}</ul>
            </div>
          ))}
          {!!feedback.improved?.length && (
            <div>
              <p className="text-xs font-extrabold uppercase text-cdc-muted">{t('feedback.improved')}</p>
              <ul className="space-y-2 text-sm text-cdc-ink">
                {feedback.improved.map((x, i) => (
                  <li key={i} lang="en" className="rounded-lg bg-cdc-bg p-2"><span className="text-cdc-muted">{x.said}</span><br /><span className="font-semibold">→ {x.better}</span></li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-sm font-semibold text-cdc-ink">{feedback.overall}</p>
          <button type="button" onClick={restart} className="vip-btn-secondary cursor-pointer text-sm">{t('feedback.again')}</button>
        </section>
      )}
    </div>
  );
}
