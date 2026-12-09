/**
 * Phrase drill: hear the phrase (speechSynthesis), say it (SpeechRecognition) and get a score in the browser (pronunciation.ts).
 * Without a microphone / recognition the learner types what they would say - the same scoring. No AI call, no cost.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Mic, Square, Volume2 } from 'lucide-react';
import { Accent, listen, speak, speechSupport, stopSpeaking } from './speech';
import { PhraseScore, scorePhrase } from './pronunciation';

interface Props { phrases: string[]; accent: Accent }

export default function DrillPanel({ phrases, accent }: Props) {
  const { t } = useTranslation('englishVoice');
  const support = speechSupport();
  const [results, setResults] = useState<Record<number, PhraseScore & { heard: string }>>({});
  const [active, setActive] = useState<number | null>(null);
  const [interim, setInterim] = useState('');
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [micError, setMicError] = useState<string | null>(null);
  const stopRef = useRef<(() => void) | null>(null);

  useEffect(() => () => { stopRef.current?.(); stopSpeaking(); }, []);

  const record = (i: number, heard: string) => setResults((r) => ({ ...r, [i]: { ...scorePhrase(phrases[i], heard), heard } }));

  function say(i: number) {
    setMicError(null);
    stopSpeaking();
    setInterim('');
    const stop = listen(accent, {
      onInterim: setInterim,
      onFinal: (text) => record(i, text),
      onEnd: (error) => { setActive(null); setInterim(''); if (error) setMicError(t(error === 'not-allowed' ? 'micDenied' : 'micError')); },
    });
    if (!stop) { setMicError(t('micError')); return; }
    stopRef.current = stop;
    setActive(i);
  }

  const scores = Object.values(results).map((r) => r.score);
  const average = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;

  return (
    <div className="space-y-3">
      <p className="text-sm text-cdc-muted">{t('drill.intro')}</p>
      {!support.recognition && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{t('noMic')}</p>}
      {micError && <p role="alert" className="text-xs font-bold text-red-600">{micError}</p>}
      <ol className="space-y-3">
        {phrases.map((phrase, i) => {
          const r = results[i];
          return (
            <li key={i} className="rounded-xl border border-cdc-border bg-white p-3">
              <p className="text-base font-bold text-cdc-ink" lang="en">
                {(r ? r.marks : phrase.split(/\s+/).map((word) => ({ word, ok: null as boolean | null }))).map((m, k) => (
                  <span key={k} className={m.ok === null ? '' : m.ok ? 'text-green-700' : 'text-red-600 underline decoration-dotted'}>{m.word} </span>
                ))}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => void speak(phrase, accent)} disabled={!support.synthesis} className="vip-btn-secondary inline-flex cursor-pointer items-center gap-1 text-xs disabled:opacity-50">
                  <Volume2 className="h-4 w-4" aria-hidden /> {t('drill.listen')}
                </button>
                {support.recognition && (
                  active === i ? (
                    <button type="button" onClick={() => stopRef.current?.()} className="vip-btn-primary inline-flex cursor-pointer items-center gap-1 text-xs">
                      <Square className="h-4 w-4" aria-hidden /> {t('drill.stop')}
                    </button>
                  ) : (
                    <button type="button" onClick={() => say(i)} disabled={active !== null} className="vip-btn-primary inline-flex cursor-pointer items-center gap-1 text-xs disabled:opacity-50">
                      <Mic className="h-4 w-4" aria-hidden /> {t('drill.say')}
                    </button>
                  )
                )}
                {r && <span className="text-sm font-extrabold text-cdc-ink" role="status">{r.score}%</span>}
              </div>
              {active === i && <p className="mt-1 text-xs italic text-cdc-muted" aria-live="polite">{interim || t('drill.listening')}</p>}
              {r && <p className="mt-1 text-xs text-cdc-muted">{t('drill.heard')}: <span lang="en">{r.heard}</span></p>}
              {!support.recognition && (
                <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if ((typed[i] ?? '').trim()) record(i, typed[i]); }}>
                  <input value={typed[i] ?? ''} maxLength={200} onChange={(e) => setTyped((s) => ({ ...s, [i]: e.target.value }))} placeholder={t('drill.typePlaceholder')} lang="en" className="min-w-0 flex-1 rounded-lg border border-cdc-border p-2 text-sm" />
                  <button type="submit" className="vip-btn-secondary cursor-pointer text-xs">{t('drill.check')}</button>
                </form>
              )}
            </li>
          );
        })}
      </ol>
      {average !== null && <p className="text-sm font-extrabold text-cdc-ink" role="status">{t('drill.average', { n: average })}</p>}
    </div>
  );
}
