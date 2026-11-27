// ============================================================
// Aia language teacher: pick the language Aia explains in (default: the site's
// UI language, changeable any time) and the language to learn (the list comes
// from the backend registry, so a new language needs no change here), then
// practise one of four skills. Only ONE skill component is mounted at a time:
// leaving Speaking unmounts the avatar, which hangs up its video session.
// Daily usage + limits (enforced by the API) are shown at the top; a limit
// answer from any tab lands here as a notice.
// ============================================================
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { BookOpen, Headphones, Mic, PenLine, Sparkles, X } from 'lucide-react';
import { SkillId, TeacherConfig, getTeacherConfig, getTeacherUsage } from '../../services/aiaTeacherService';
import { LimitInfo, UsageSnapshot } from '../../services/liveAvatarService';
import ListeningTab from './ListeningTab';
import ProgressPanel from './ProgressPanel';
import ReadingTab from './ReadingTab';
import SpeakingTab from './SpeakingTab';
import UsageBar from './UsageBar';
import WritingTab from './WritingTab';
import { toolPrimaryButton } from '../tools/ToolShell';
import { SkillProps, languageName } from './types';

const SKILL_ICONS: Record<SkillId, typeof Mic> = { speaking: Mic, listening: Headphones, reading: BookOpen, writing: PenLine };
const selectClass = 'rounded-xl border border-cdc-border bg-cdc-surface px-3 py-2 text-sm font-normal';

export default function LanguageTeacherPanel() {
  const { t, i18n } = useTranslation(['languageTeacher', 'liveAvatar']);
  const router = useRouter();
  const [config, setConfig] = useState<TeacherConfig | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [usage, setUsage] = useState<UsageSnapshot | null>(null);
  const [source, setSource] = useState('ka');
  const [target, setTarget] = useState('en');
  const [level, setLevel] = useState('A2');
  const [skill, setSkill] = useState<SkillId>('speaking');
  const [limitNotice, setLimitNotice] = useState<LimitInfo | null>(null);
  const [progressKey, setProgressKey] = useState(0);
  // Bumped by "Presentation mode" (button or ?mode=presentation): opens Speaking -> demo, ready for the intro button.
  const [presentationSignal, setPresentationSignal] = useState(0);
  // The demo starts in Georgian unless the learner already picked an explanation language themselves.
  const sourceChosen = useRef(false);

  useEffect(() => {
    getTeacherConfig()
      .then((c) => {
        setConfig(c);
        setUsage(c.usage);
        const ui = i18n.language;
        const initialSource = c.sourceLanguages.some((l) => l.code === ui) ? ui : 'ka';
        setSource(initialSource);
        setTarget(c.targetLanguages.find((l) => l.code !== initialSource)?.code ?? c.targetLanguages[0]?.code ?? 'en');
      })
      .catch(() => setLoadFailed(true));
    // Runs once: the language lists are static for the session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openPresentation = useCallback(() => {
    setSkill('speaking');
    setLimitNotice(null);
    setPresentationSignal((n) => n + 1);
  }, []);
  // Deep link for a presentation: /dashboard/language-teacher?mode=presentation
  const deepLinked = useRef(false);
  useEffect(() => {
    if (config && router.isReady && router.query.mode === 'presentation' && !deepLinked.current) {
      deepLinked.current = true;
      openPresentation();
    }
  }, [config, router.isReady, router.query.mode, openPresentation]);

  const refreshUsage = useCallback(() => {
    getTeacherUsage().then(setUsage).catch(() => undefined);
  }, []);
  const handleLimit = useCallback(
    (info: LimitInfo) => {
      setLimitNotice(info);
      refreshUsage();
    },
    [refreshUsage]
  );
  const handleProgress = useCallback(() => setProgressKey((k) => k + 1), []);

  if (loadFailed) return <p className="text-sm text-red-600" role="alert">{t('errors.generic')}</p>;
  if (!config) return <p className="text-sm text-cdc-muted">{t('preparing')}</p>;

  const skillProps: SkillProps = {
    source,
    target,
    level,
    speechAvailable: config.speechAvailable,
    onUsage: setUsage,
    onLimit: handleLimit,
    onProgressChanged: handleProgress,
    refreshUsage,
  };
  const ui = i18n.language;

  return (
    <div className="flex flex-col gap-5">
      {!config.aiAvailable && <p className="text-sm text-amber-700" role="alert">{t('errors.notConfigured')}</p>}

      <div className="flex justify-end">
        <button type="button" onClick={openPresentation} className={toolPrimaryButton}>
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          {t('presentation.button')}
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-cdc-ink">
          {t('sourceLabel')}
          <select
            value={source}
            onChange={(e) => {
              sourceChosen.current = true;
              setSource(e.target.value);
            }}
            className={selectClass}
          >
            {config.sourceLanguages.map((l) => (
              <option key={l.code} value={l.code}>{languageName(l.code, ui)}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-cdc-ink">
          {t('targetLabel')}
          <select value={target} onChange={(e) => setTarget(e.target.value)} className={selectClass}>
            {config.targetLanguages.map((l) => (
              <option key={l.code} value={l.code}>{languageName(l.code, ui)}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-cdc-ink">
          {t('levelLabel')}
          <select value={level} onChange={(e) => setLevel(e.target.value)} className={selectClass}>
            {config.levels.map((l) => (
              <option key={l} value={l}>{l}</option>
            ))}
          </select>
        </label>
      </div>

      <UsageBar usage={usage} />

      {limitNotice && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200" role="alert">
          <p>{t(`liveAvatar:limit.${limitNotice.code}`)}</p>
          <button type="button" onClick={() => setLimitNotice(null)} aria-label={t('close')}>
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('skillsLabel')}>
        {config.skills.map((id) => {
          const Icon = SKILL_ICONS[id];
          const active = skill === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`aia-tab-${id}`}
              aria-selected={active}
              aria-controls="aia-skill-panel"
              onClick={() => {
                setSkill(id);
                setLimitNotice(null);
              }}
              className={`inline-flex items-center gap-2 rounded-xl border-2 px-4 py-2 text-sm font-bold transition-colors ${active ? 'border-purple-500 bg-purple-50 text-purple-800 dark:bg-purple-500/15 dark:text-purple-200' : 'border-cdc-border text-cdc-ink hover:border-purple-300'}`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {t(`skills.${id}`)}
            </button>
          );
        })}
      </div>

      <div id="aia-skill-panel" role="tabpanel" aria-labelledby={`aia-tab-${skill}`} className="rounded-2xl border border-cdc-border bg-white p-4 dark:bg-slate-900 sm:p-6">
        {/* key: a new target language restarts the exercise; the explanation language can change without one. */}
        {skill === 'speaking' && (
          <SpeakingTab
            key={`speaking-${target}`}
            {...skillProps}
            videoAvailable={config.videoAvailable}
            replyLanguages={config.targetLanguages.map((l) => l.code)}
            presentationSignal={presentationSignal}
            onDemoOpen={() => {
              if (!sourceChosen.current && source !== 'ka') setSource('ka');
            }}
          />
        )}
        {skill === 'listening' && <ListeningTab key={`listening-${target}`} {...skillProps} />}
        {skill === 'reading' && <ReadingTab key={`reading-${target}`} {...skillProps} />}
        {skill === 'writing' && <WritingTab key={`writing-${target}`} {...skillProps} />}
      </div>

      <ProgressPanel source={source} target={target} refreshKey={progressKey} />
    </div>
  );
}
