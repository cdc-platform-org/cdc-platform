/**
 * AI-led course: Pitch Studio. The learner describes the startup once, then writes each part of the
 * pitch in the practice language and gets a score, feedback (in the chosen explanation language) and a
 * stronger version. Every evaluated draft is kept as a version.
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Loader2 } from 'lucide-react';
import {
  PITCH_SECTIONS, PitchDraft, PitchProfile, PitchSection, evaluatePitchDraft, getPitchProject, listPitchDrafts, savePitchProject,
} from '../../services/courseAgentService';
import { inputClass } from '../tools/courseMentor/CourseForm';

const PROFILE_FIELDS: Array<keyof PitchProfile> = ['idea', 'problem', 'solution', 'market', 'traction', 'businessModel', 'ask'];
const SCORE_KEYS = ['hook', 'clarity', 'evidence', 'specificity', 'language'] as const;

const errText = (err: unknown, fallback: string) => (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

export default function PitchStudio({ courseId, locale }: { courseId: string; locale: string }) {
  const { t } = useTranslation('courseAgent');
  const [name, setName] = useState('');
  const [oneLiner, setOneLiner] = useState('');
  const [profile, setProfile] = useState<PitchProfile>({});
  const [hasProject, setHasProject] = useState(false);
  const [saved, setSaved] = useState(false);
  const [section, setSection] = useState<PitchSection>('HOOK');
  const [text, setText] = useState('');
  const [result, setResult] = useState<PitchDraft | null>(null);
  const [drafts, setDrafts] = useState<PitchDraft[]>([]);
  const [busy, setBusy] = useState<'save' | 'eval' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDrafts = useCallback(() => listPitchDrafts(courseId).then(setDrafts).catch(() => undefined), [courseId]);

  useEffect(() => {
    getPitchProject(courseId)
      .then((p) => {
        if (!p) return;
        setHasProject(true);
        setName(p.startupName);
        setOneLiner(p.oneLiner ?? '');
        setProfile(p.profile ?? {});
      })
      .catch(() => undefined);
    loadDrafts();
  }, [courseId, loadDrafts]);

  const saveProfile = async () => {
    setBusy('save');
    setError(null);
    try {
      await savePitchProject(courseId, { startupName: name.trim(), oneLiner: oneLiner.trim() || undefined, profile });
      setHasProject(true);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(errText(err, t('studio.error')));
    } finally {
      setBusy(null);
    }
  };

  const evaluate = async () => {
    setBusy('eval');
    setError(null);
    try {
      const draft = await evaluatePitchDraft(courseId, { section, text, locale });
      setResult(draft);
      loadDrafts();
    } catch (err) {
      setError(errText(err, t('studio.error')));
    } finally {
      setBusy(null);
    }
  };

  const ev = result?.evaluation;
  const sectionDrafts = drafts.filter((d) => d.section === section);

  return (
    <div className="space-y-6">
      <p className="text-sm text-cdc-muted">{t('studio.intro')}</p>
      {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}

      <section className="rounded-2xl border border-cdc-border bg-cdc-surface p-4 space-y-3">
        <label className="block text-sm font-semibold">
          {t('studio.startupName')}
          <input className={inputClass} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block text-sm font-semibold">
          {t('studio.oneLiner')}
          <input className={inputClass} value={oneLiner} maxLength={300} onChange={(e) => setOneLiner(e.target.value)} />
        </label>
        <div className="grid gap-3 md:grid-cols-2">
          {PROFILE_FIELDS.map((f) => (
            <label key={f} className="block text-sm font-semibold">
              {t(`studio.${f}`)}
              <textarea className={inputClass} rows={3} maxLength={1500} value={profile[f] ?? ''} onChange={(e) => setProfile({ ...profile, [f]: e.target.value })} />
            </label>
          ))}
        </div>
        <button type="button" onClick={saveProfile} disabled={!name.trim() || busy === 'save'} className="inline-flex items-center gap-2 rounded-xl bg-cdc-primary px-5 py-2.5 text-sm font-bold text-white border-none cursor-pointer disabled:opacity-60">
          {busy === 'save' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {saved ? t('studio.saved') : t('studio.saveProfile')}
        </button>
      </section>

      <section className="rounded-2xl border border-cdc-border bg-cdc-surface p-4 space-y-3">
        {!hasProject && <p className="text-sm font-semibold text-cdc-muted">{t('studio.needProfile')}</p>}
        <label className="block text-sm font-semibold">
          {t('studio.sectionLabel')}
          <select className={inputClass} value={section} onChange={(e) => { setSection(e.target.value as PitchSection); setResult(null); }}>
            {PITCH_SECTIONS.map((s) => <option key={s} value={s}>{t(`studio.section.${s}`)}</option>)}
          </select>
        </label>
        <textarea className={inputClass} rows={7} maxLength={6000} value={text} placeholder={t('studio.draftPlaceholder') as string} onChange={(e) => setText(e.target.value)} />
        <button type="button" onClick={evaluate} disabled={!hasProject || text.trim().length < 20 || busy === 'eval'} className="inline-flex items-center gap-2 rounded-xl bg-cdc-primary px-5 py-2.5 text-sm font-bold text-white border-none cursor-pointer disabled:opacity-60">
          {busy === 'eval' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {busy === 'eval' ? t('studio.evaluating') : t('studio.evaluate')}
        </button>

        {ev && (
          <div className="mt-4 space-y-4 border-t border-cdc-border pt-4" aria-live="polite">
            <p className="text-lg font-extrabold">{t('studio.overall')}: {Math.round(ev.overall)}/100</p>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-5 text-xs">
              {SCORE_KEYS.map((k) => (
                <li key={k} className="rounded-lg bg-white/60 dark:bg-white/5 p-2 text-center">
                  <span className="block text-cdc-muted">{t(`studio.score.${k}`)}</span>
                  <span className="text-base font-bold">{Math.round(ev.scores[k])}</span>
                </li>
              ))}
            </ul>
            {ev.strengths.length > 0 && <div><h3 className="text-sm font-bold">{t('studio.strengths')}</h3><ul className="list-disc pl-5 text-sm">{ev.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul></div>}
            {ev.issues.length > 0 && <div><h3 className="text-sm font-bold">{t('studio.issues')}</h3><ul className="list-disc pl-5 text-sm">{ev.issues.map((s, i) => <li key={i}>{s}</li>)}</ul></div>}
            <div><h3 className="text-sm font-bold">{t('studio.improved')}</h3><p className="whitespace-pre-wrap rounded-lg border border-cdc-primary/30 bg-cdc-primary-soft/40 p-3 text-sm">{ev.improvedText}</p></div>
            {ev.languageNotes.length > 0 && <div><h3 className="text-sm font-bold">{t('studio.languageNotes')}</h3><ul className="list-disc pl-5 text-sm">{ev.languageNotes.map((s, i) => <li key={i}>{s}</li>)}</ul></div>}
          </div>
        )}
      </section>

      {sectionDrafts.length > 0 && (
        <section className="rounded-2xl border border-cdc-border bg-cdc-surface p-4">
          <h3 className="mb-2 text-sm font-bold">{t('studio.history')}: {t(`studio.section.${section}`)}</h3>
          <ul className="space-y-1 text-sm">
            {sectionDrafts.map((d) => (
              <li key={d.id}>
                <button type="button" onClick={() => { setResult(d); setText(d.text); }} className="w-full text-left bg-transparent border-none cursor-pointer text-cdc-ink hover:underline">
                  {t('studio.version', { n: d.version })} · {d.overallScore !== null ? Math.round(d.overallScore) : '–'}/100 · {new Date(d.createdAt).toLocaleDateString(locale)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
