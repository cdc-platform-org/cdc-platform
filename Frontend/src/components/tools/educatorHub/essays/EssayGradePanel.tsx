/**
 * Educator Hub — grade one student's essay against the generated assignment's
 * rubric (text or a photo of handwriting). The mark on the country scale is
 * computed by the server from the per-criterion points.
 */
import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, PenSquare, UploadCloud, XCircle } from 'lucide-react';
import type { TFunction } from 'i18next';
import MarkdownContent from '../../../shared/MarkdownContent';
import { gradeEssayWork, type GradedEssay, type GeneratedEssayAssignment, type EssayType, type EssayWork } from '../../../../services/educatorEssayService';
import type { EducatorLanguage } from '../../../../services/educatorHubService';
import { ExportBar, extractErrorMessage, inputClass, labelClass } from '../educatorHubShared';
import { useTranslation } from 'next-i18next';
import CreditCost from '../../../aiCredits/CreditCost';
import { useAiCredits } from '../../../aiCredits/useAiCredits';
import { splitCountdown } from '../../../aiCredits/aiCreditCosts';
import { isCreditsExhausted } from '../../../../services/aiCreditsService';

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const PHOTO_MAX = 10 * 1024 * 1024;

interface Props {
  t: TFunction<'educatorHub', undefined>;
  disabled: boolean;
  assignment: GeneratedEssayAssignment;
  context: { profileId: string; language: EducatorLanguage; type: EssayType; works: EssayWork[]; wordMin: number; wordMax: number };
  onAccessChange: () => void;
}

export default function EssayGradePanel({ t, disabled, assignment, context, onAccessChange }: Props) {
  const { t: tc } = useTranslation('aiCredits');
  const credits = useAiCredits();
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GradedEssay | null>(null);
  const words = (text.trim().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;

  const pickPhoto = (file: File | undefined) => {
    setError(null);
    if (!file) return setPhoto(null);
    if (!PHOTO_TYPES.includes(file.type)) return setError(t('errUploadType'));
    if (file.size > PHOTO_MAX) return setError(t('errUploadTooLarge'));
    setPhoto(file);
  };

  const grade = async () => {
    setBusy(true); setError(null);
    try {
      setResult(await gradeEssayWork({
        ...context, title: assignment.title, task: assignment.studentSheet,
        rubric: assignment.rubric.map(r => ({ label: r.label, maxPoints: r.maxPoints })),
        studentText: text.trim() || undefined,
      }, photo));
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

  const feedbackMd = result ? [
    `**${t('essayMark')}:** ${result.mark} (${result.totalPoints} / ${result.maxPoints})`,
    result.chosenWork ? `**${t('essayChosenWork')}:** ${result.chosenWork}` : '',
    ...result.criteria.map(c => `- **${c.label}** — ${c.points} / ${c.maxPoints}: ${c.comment}`),
    `\n**${t('essayStrengths')}**\n\n${result.strengths}`,
    `\n**${t('essayImprovements')}**\n\n${result.improvements}`,
    `\n**${t('essayFeedbackToStudent')}**\n\n${result.feedbackToStudent}`,
  ].filter(Boolean).join('\n') : '';

  return (
    <section className="mt-8 rounded-2xl border border-slate-200 dark:border-slate-800 p-5" data-testid="essay-grade-panel">
      <h3 className="flex items-center gap-2 text-base font-black mb-1"><PenSquare className="w-5 h-5 text-cyan-600" aria-hidden />{t('essayGradeHeading')}</h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">{t('essayGradeHint')}</p>
      <div className="no-print space-y-3">
        <div>
          <label className={labelClass} htmlFor="essay-student-text">{t('essayStudentText')}</label>
          <textarea id="essay-student-text" rows={8} maxLength={20000} className={inputClass} value={text} disabled={disabled || busy} onChange={e => setText(e.target.value)} />
          <p className="mt-1 text-[11px] text-slate-500">{t('essayWordCount', { count: words, min: context.wordMin, max: context.wordMax })}</p>
        </div>
        <label className="flex items-center gap-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-3 cursor-pointer">
          <UploadCloud className="w-5 h-5 text-slate-400" aria-hidden />
          <span className="text-xs text-slate-600 dark:text-slate-300">{photo ? photo.name : t('essayPhotoHint')}</span>
          <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={disabled || busy} onChange={e => pickPhoto(e.target.files?.[0])} />
        </label>
        <button type="button" onClick={grade} disabled={disabled || busy || (!text.trim() && !photo)} data-testid="essay-grade-button"
          className="inline-flex items-center gap-2 bg-gradient-to-r from-cyan-500 to-purple-600 text-white font-black text-sm px-6 py-3 rounded-xl border-none cursor-pointer disabled:opacity-50">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <PenSquare className="w-4 h-4" aria-hidden />}
          {busy ? t('essayGrading') : <>{t('essayGradeButton')}<CreditCost action="educator.essay-grade" metered={!!credits.status?.metered} /></>}
        </button>
        {error && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
      </div>

      {result && (
        <div id="print-essay-grade" className="mt-6" data-testid="essay-grade-result">
          <div className="flex flex-wrap items-center gap-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{t('essayMark')}</p>
              <p className="text-3xl font-black text-slate-900 dark:text-white">{result.mark}</p>
            </div>
            <div className="text-sm text-slate-600 dark:text-slate-300">
              <p>{result.totalPoints} / {result.maxPoints} · {result.percent}%</p>
              {result.wordCount != null && <p>{t('essayWordsCounted', { count: result.wordCount })}</p>}
              {result.chosenWork && <p>{t('essayChosenWork')}: {result.chosenWork}</p>}
            </div>
            <span className={`ml-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold ${result.passed ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300'}`}>
              {result.passed ? <CheckCircle2 className="w-4 h-4" aria-hidden /> : <XCircle className="w-4 h-4" aria-hidden />}{result.passed ? t('essayPassed') : t('essayNotPassed')}
            </span>
          </div>
          {result.flags.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {result.flags.map(flag => (
                <span key={flag} className="inline-flex items-center gap-1 rounded-lg bg-amber-100 dark:bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden />{t(`essayFlag_${flag}`, flag)}
                </span>
              ))}
            </div>
          )}
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-500"><th className="py-2 pr-3">{t('essayCriterionName')}</th><th className="py-2 pr-3">{t('essayCriterionPoints')}</th><th className="py-2">{t('essayComment')}</th></tr></thead>
              <tbody>
                {result.criteria.map(c => (
                  <tr key={c.label} className="border-t border-slate-200 dark:border-slate-800 align-top">
                    <td className="py-2 pr-3 font-bold">{c.label}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{c.points} / {c.maxPoints}</td>
                    <td className="py-2 text-slate-600 dark:text-slate-300">{c.comment}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 grid md:grid-cols-3 gap-4">
            {([['essayStrengths', result.strengths], ['essayImprovements', result.improvements], ['essayFeedbackToStudent', result.feedbackToStudent]] as const).map(([key, body]) => (
              <div key={key} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-xs font-black mb-1">{t(key)}</p>
                <MarkdownContent content={body} />
              </div>
            ))}
          </div>
          <div className="no-print"><ExportBar t={t} sections={[{ heading: assignment.title, body: feedbackMd }]} filenameBase="essay-grade" printAreaId="print-essay-grade" /></div>
        </div>
      )}
    </section>
  );
}
