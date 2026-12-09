/**
 * "Practise by voice with the AI mentor" dialog: setup (accent + "my startup context") -> a phrase drill or a roleplay.
 * The server picks the suggested mode (every 3rd lesson = roleplay) and the role; the learner may switch. Voice is the browser's own
 * free Web Speech API (en-US / en-GB) with a typing fallback; scoring of the drill happens in the browser.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { useAuth } from '../../context/AuthContext';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { CARD_CLASS } from '../dashboard/home/dashboardShared';
import { VoiceSource, VoiceStart, startVoicePractice, voiceErrorCode } from '../../services/englishVoiceService';
import DrillPanel from './DrillPanel';
import RoleplayPanel from './RoleplayPanel';
import StartupContextBlock from './StartupContextBlock';
import { Accent, stopSpeaking } from './speech';
import { StartupContext, compactStartup, loadStartup, saveStartup } from './startupContext';

const ACCENT_KEY = 'cdc.englishVoice.accent';

export default function EnglishVoicePractice({ source, onClose }: { source: VoiceSource; onClose: () => void }) {
  const { t, i18n } = useTranslation('englishVoice');
  useEscapeToClose(true, onClose);
  const { user } = useAuth();
  // Loaded with ssr:false (VoicePracticeButton), so localStorage is available on first render.
  const [accent, setAccent] = useState<Accent>(() => { try { return localStorage.getItem(ACCENT_KEY) === 'en-GB' ? 'en-GB' : 'en-US'; } catch { return 'en-US'; } });
  const [startup, setStartup] = useState<StartupContext>(() => loadStartup(user?.id ?? 'anon'));
  const [start, setStart] = useState<VoiceStart | null>(null);
  const [tab, setTab] = useState<'DRILL' | 'ROLEPLAY'>('DRILL');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => stopSpeaking(), []);

  const changeStartup = (next: StartupContext) => { setStartup(next); saveStartup(user?.id ?? 'anon', next); };
  const changeAccent = (a: Accent) => { setAccent(a); try { localStorage.setItem(ACCENT_KEY, a); } catch { /* not remembered */ } };
  const compact = compactStartup(startup);
  const hasDrill = !!start && start.phrases.length > 0;

  async function begin() {
    setBusy(true);
    setError(null);
    try {
      const res = await startVoicePractice(source, compact || undefined);
      setStart(res);
      setTab(res.mode === 'DRILL' && res.phrases.length === 0 ? 'ROLEPLAY' : res.mode);
    } catch (err) {
      setError(t(`errors.${voiceErrorCode(err) ?? 'generic'}`, { defaultValue: t('errors.generic') }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3" role="presentation" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="ev-title" className={`${CARD_CLASS} max-h-[92vh] w-full max-w-2xl overflow-y-auto p-5`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="ev-title" className="text-lg font-extrabold text-cdc-ink">{t('title')}</h2>
            {start && <p className="text-xs text-cdc-muted">{t('lesson', { n: start.lessonNumber, title: start.lessonTitle })}</p>}
          </div>
          <button type="button" onClick={onClose} className="vip-btn-secondary cursor-pointer text-sm">{t('close')}</button>
        </div>

        <div className="mt-4 space-y-4">
          <label className="flex items-center gap-2 text-xs font-semibold text-cdc-ink">
            {t('accent')}
            <select value={accent} onChange={(e) => changeAccent(e.target.value as Accent)} className="rounded-lg border border-cdc-border p-1 text-sm">
              <option value="en-US">{t('accentUS')}</option>
              <option value="en-GB">{t('accentGB')}</option>
            </select>
          </label>

          {!start ? (
            <>
              <StartupContextBlock value={startup} onChange={changeStartup} />
              {error && <p role="alert" className="text-sm font-bold text-red-600">{error}</p>}
              <button type="button" onClick={() => void begin()} disabled={busy} className="vip-btn-primary cursor-pointer disabled:opacity-60">{busy ? t('preparing') : t('begin')}</button>
            </>
          ) : (
            <>
              {start.courseBrief && <p role="status" className="rounded-lg bg-cdc-primary-soft p-2 text-xs font-semibold text-cdc-primary-ink">{t('courseBrief')}</p>}
              <div role="tablist" className="flex gap-2">
                {(['DRILL', 'ROLEPLAY'] as const).filter((m) => m !== 'DRILL' || hasDrill).map((m) => (
                  <button key={m} type="button" role="tab" aria-selected={tab === m} onClick={() => setTab(m)} className={`cursor-pointer rounded-full px-4 py-1.5 text-sm font-bold ${tab === m ? 'bg-cdc-primary text-white' : 'bg-cdc-bg text-cdc-muted'}`}>
                    {t(`tabs.${m}`)}{start.mode === m ? ` · ${t('suggested')}` : ''}
                  </button>
                ))}
              </div>
              {/* Both panels stay mounted (hidden): switching tabs must not throw away a running roleplay or the drill scores. */}
              {hasDrill && <div hidden={tab !== 'DRILL'}><DrillPanel phrases={start.phrases} accent={accent} /></div>}
              <div hidden={tab !== 'ROLEPLAY'}>
                <RoleplayPanel source={source} role={start.role} accent={accent} locale={i18n.language} startup={compact} maxReplicas={start.maxReplicas} />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
