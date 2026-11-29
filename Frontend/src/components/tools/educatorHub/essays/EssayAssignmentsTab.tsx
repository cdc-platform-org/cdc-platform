/**
 * Educator Hub — "Writing assignments" tab. Teacher builds a country-aware
 * essay task (single topic, choice of 2–5 works, comparison of 2 works,
 * argumentative, text analysis), gets a printable student sheet + teacher guide
 * + rubric, then grades students' work against that rubric.
 * Pieces: EssayAssignmentForm (inputs), EssayGradePanel (grading).
 * API: services/educatorEssayService.ts. Profiles: Backend config/curriculumProfiles.
 */
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import { Loader2, NotebookPen } from 'lucide-react';
import type { TFunction } from 'i18next';
import RichTextEditor from '../../../shared/RichTextEditor';
import MarkdownContent from '../../../shared/MarkdownContent';
import {
  getCurriculumProfiles, generateEssayAssignment, defaultCriteria, defaultProfileId,
  type CurriculumProfile, type EssayType, type GeneratedEssayAssignment,
} from '../../../../services/educatorEssayService';
import { educatorLanguageFor } from '../../../../services/educatorHubService';
import { ExportBar, extractErrorMessage } from '../educatorHubShared';
import { useTranslation } from 'next-i18next';
import CreditCost from '../../../aiCredits/CreditCost';
import CreditMeter from '../../../aiCredits/CreditMeter';
import { useAiCredits } from '../../../aiCredits/useAiCredits';
import { splitCountdown } from '../../../aiCredits/aiCreditCosts';
import { isCreditsExhausted } from '../../../../services/aiCreditsService';
import EssayAssignmentForm, { WORK_LIMITS, type EssayFormState } from './EssayAssignmentForm';
import EssayGradePanel from './EssayGradePanel';

function formFor(profile: CurriculumProfile, type: EssayType = 'CHOICE'): EssayFormState {
  const band = profile.gradeBands[profile.gradeBands.length - 1];
  return {
    profileId: profile.id, gradeBandId: band.id, grade: '', subject: profile.subject, type,
    works: Array.from({ length: WORK_LIMITS[type].min }, () => ({ title: '', author: '' })),
    topic: '', wordMin: band.words.min, wordMax: band.words.max, criteria: defaultCriteria(profile), teacherNotes: '',
  };
}

export default function EssayAssignmentsTab({ t, hasAccess, onAccessChange }: { t: TFunction<'educatorHub', undefined>; hasAccess: boolean; onAccessChange: () => void }) {
  const { t: tc } = useTranslation('aiCredits');
  const credits = useAiCredits();
  const router = useRouter();
  const language = educatorLanguageFor(router.locale);
  const [profiles, setProfiles] = useState<CurriculumProfile[]>([]);
  const [form, setForm] = useState<EssayFormState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GeneratedEssayAssignment | null>(null);
  // Snapshot of the form the result was generated from (grading uses it, not later edits).
  const [resultContext, setResultContext] = useState<EssayFormState | null>(null);

  useEffect(() => {
    getCurriculumProfiles().then(list => {
      setProfiles(list);
      const initial = list.find(p => p.id === defaultProfileId(router.locale)) ?? list[0];
      if (initial) setForm(formFor(initial));
    }).catch(() => setError(t('genericError')));
  }, [router.locale, t]);

  const profile = useMemo(() => profiles.find(p => p.id === form?.profileId), [profiles, form?.profileId]);

  if (!form) return <p className="py-10 text-sm text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{error ?? t('essayLoadingProfiles')}</p>;

  const patch = (p: Partial<EssayFormState>) => setForm(prev => (prev ? { ...prev, ...p } : prev));
  const changeType = (type: EssayType) => {
    const { min, max } = WORK_LIMITS[type];
    const works = form.works.slice(0, max);
    while (works.length < min) works.push({ title: '', author: '' });
    patch({ type, works });
  };

  // Client-side check mirrors the server rules, so the teacher sees what is
  // missing instead of a generic "invalid request".
  const problem = (() => {
    const filled = form.works.filter(w => w.title.trim());
    if (form.type === 'CHOICE' && filled.length < 2) return t('essayNeedChoiceWorks');
    if (form.type === 'COMPARATIVE' && filled.length !== 2) return t('essayNeedTwoWorks');
    if ((form.type === 'SINGLE' || form.type === 'ARGUMENTATIVE') && !form.topic.trim()) return t('essayNeedTopic');
    if (form.type === 'TEXT_ANALYSIS' && !form.topic.trim() && !filled.length) return t('essayNeedWorkOrTopic');
    if (!form.grade.trim() || !form.subject.trim()) return t('essayNeedGrade');
    if (form.wordMax < form.wordMin) return t('essayWordRangeInvalid');
    if (form.criteria.some(c => !c.label.trim() || !(c.points >= 1))) return t('essayRubricInvalid');
    return null;
  })();

  const generate = async () => {
    if (problem) return setError(problem);
    setBusy(true); setError(null);
    const works = form.works.filter(w => w.title.trim()).map(w => ({ title: w.title.trim(), ...(w.author?.trim() ? { author: w.author.trim() } : {}) }));
    try {
      const generated = await generateEssayAssignment({
        profileId: form.profileId, gradeBandId: form.gradeBandId, grade: form.grade.trim(), subject: form.subject.trim(), type: form.type, works,
        topic: form.topic.trim() || undefined, wordMin: form.wordMin, wordMax: form.wordMax,
        criteria: form.criteria.map(c => ({ label: c.label.trim(), points: Math.round(c.points), ...(c.descriptor?.trim() ? { descriptor: c.descriptor.trim() } : {}) })),
        teacherNotes: form.teacherNotes.trim() || undefined, language,
      });
      setResult(generated);
      setResultContext({ ...form, works });
      onAccessChange();
      void credits.refresh();
    } catch (err) {
      if (isCreditsExhausted(err)) {
        setError(tc('exhausted', splitCountdown((err as { response?: { data?: { resetsInSeconds?: number } } }).response?.data?.resetsInSeconds ?? credits.secondsLeft)));
        void credits.refresh();
        return;
      }
      const { message, code } = extractErrorMessage(err, t('genericError'), t);
      if (code && ['TOOL_LOCKED', 'TRIAL_LIMIT_REACHED', 'TRIAL_EXPIRED', 'QUOTA_EXCEEDED'].includes(code)) onAccessChange();
      setError(code === 'TRIAL_LIMIT_REACHED' ? t('errTrialLimit') : code === 'QUOTA_EXCEEDED' ? t('errQuota') : message);
    } finally {
      setBusy(false);
    }
  };

  const rubricMd = result ? result.rubric.map(r => `### ${r.label} (${r.maxPoints})\n${r.levels.map(l => `- **${l.points}** — ${l.descriptor}`).join('\n')}`).join('\n\n') : '';

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-6" data-testid="essay-tab">
      {credits.status?.metered && <div className="mb-5 no-print"><CreditMeter status={credits.status} secondsLeft={credits.secondsLeft} /></div>}
      <EssayAssignmentForm t={t} profiles={profiles} profile={profile} form={form} disabled={!hasAccess || busy} onChange={patch}
        onProfileChange={id => { const next = profiles.find(p => p.id === id); if (next) setForm(formFor(next, form.type)); }} onTypeChange={changeType} />
      <div className="mt-6 no-print">
        <button type="button" disabled={!hasAccess || busy} onClick={generate} data-testid="essay-generate"
          className="inline-flex items-center gap-2 bg-gradient-to-r from-cyan-500 to-purple-600 text-white font-black text-sm px-6 py-3 rounded-xl border-none cursor-pointer disabled:opacity-50">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <NotebookPen className="w-4 h-4" aria-hidden />}
          {busy ? t('essayGenerating') : <>{t('essayGenerateButton')}<CreditCost action="educator.essay-generate" metered={!!credits.status?.metered} /></>}
        </button>
        {busy && <p className="mt-2 text-xs text-slate-500">{t('essayGeneratingHint')}</p>}
        {error && <p role="alert" className="mt-3 text-xs text-rose-600 dark:text-rose-400">{error}</p>}
      </div>

      {result && resultContext ? (
        <>
          <div id="print-essay" className="mt-8 space-y-6">
            <h3 className="text-lg font-black">{result.title}</h3>
            <div>
              <p className="text-sm font-black mb-2">{t('essayStudentSheet')}</p>
              <RichTextEditor value={result.studentSheet} onChange={v => setResult({ ...result, studentSheet: v })} rows={14} />
            </div>
            <div>
              <p className="text-sm font-black mb-2">{t('essayTeacherGuide')}</p>
              <RichTextEditor value={result.teacherGuide} onChange={v => setResult({ ...result, teacherGuide: v })} rows={12} />
            </div>
            <div>
              <p className="text-sm font-black mb-2">{t('essayRubricHeading', { total: result.totalPoints })}</p>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4"><MarkdownContent content={rubricMd} /></div>
            </div>
          </div>
          <div className="no-print">
            <ExportBar t={t} sections={[{ heading: result.title, body: result.studentSheet }, { heading: t('essayTeacherGuide'), body: result.teacherGuide }, { heading: t('essayRubricHeading', { total: result.totalPoints }), body: rubricMd }]} filenameBase="essay-assignment" printAreaId="print-essay" />
          </div>
          <EssayGradePanel t={t} disabled={!hasAccess} assignment={result} onAccessChange={onAccessChange}
            context={{ profileId: resultContext.profileId, language, type: resultContext.type, works: resultContext.works, wordMin: resultContext.wordMin, wordMax: resultContext.wordMax }} />
        </>
      ) : (
        <p className="mt-6 text-sm text-slate-400 dark:text-slate-500 italic no-print">{t('essayEmptyState')}</p>
      )}
    </div>
  );
}
