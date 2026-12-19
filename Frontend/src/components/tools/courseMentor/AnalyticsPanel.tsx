/**
 * Personal Mentor — teacher's analytics dashboard: class totals, "where do the students struggle" (top weak topics),
 * per-student completion / quiz average / weak topics, and the latest wrong answers with the correct one next to them.
 * Data: teacherAnalytics.ts (Backend), read-only, no AI cost. The AI summary card (AiSummaryCard.tsx) is the only part that calls a model, on a button press.
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { BarChart3, Loader2, RefreshCw, XCircle, CheckCircle2 } from 'lucide-react';
import AiSummaryCard from './AiSummaryCard';
import ImprovementsPanel from './ImprovementsPanel';
import { CourseAnalytics, getCourseAnalytics, getClassSummary, apiErrorMessage } from '../../../services/courseMentorService';
import { MentorInline, MentorMarkdown } from './MentorMarkdown';

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-cdc-border bg-cdc-bg p-3">
      <p className="text-xs text-cdc-muted">{label}</p>
      <p className="text-xl font-extrabold text-cdc-ink">{value}</p>
    </div>
  );
}

const pct = (n: number | null) => (n === null ? '—' : `${n}%`);

export default function AnalyticsPanel({ courseId }: { courseId: string }) {
  const { t } = useTranslation('courseMentor');
  const [data, setData] = useState<CourseAnalytics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await getCourseAnalytics(courseId));
      setError(null);
    } catch (err) {
      setError(apiErrorMessage(err, t('errors.load')));
    } finally {
      setLoading(false);
    }
  }, [courseId, t]);

  useEffect(() => { void load(); }, [load]);

  return (
    <section className="rounded-2xl border border-cdc-border bg-cdc-surface p-4 md:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="inline-flex items-center gap-2 text-lg font-extrabold text-cdc-ink"><BarChart3 className="w-5 h-5 text-cdc-primary" aria-hidden />{t('analytics.title')}</h2>
        <button type="button" onClick={load} disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold text-cdc-ink bg-cdc-bg border border-cdc-border cursor-pointer disabled:opacity-60">
          {loading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <RefreshCw className="w-4 h-4" aria-hidden />}{t('reports.refresh')}
        </button>
      </div>
      {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
      {!data && !error && <Loader2 className="w-5 h-5 animate-spin text-cdc-muted" aria-label={t('loading')} />}
      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Stat label={t('analytics.avgCompletion')} value={pct(data.summary.avgCompletionPct)} />
            <Stat label={t('analytics.quizAvg')} value={data.summary.quizAvg === null ? '—' : `${data.summary.quizAvg}/100`} />
            <Stat label={t('analytics.quizAttempts')} value={String(data.summary.quizAttempts)} />
            <Stat label={t('analytics.weakStudents')} value={`${data.summary.studentsWithWeakSpots} / ${data.summary.students}`} />
          </div>

          <AiSummaryCard title={t('aiSummary.titleClass')} load={() => getClassSummary(courseId)} />

          <ImprovementsPanel courseId={courseId} onApplied={load} />

          <div>
            <h3 className="font-extrabold text-cdc-ink mb-2">{t('analytics.struggleTitle')}</h3>
            {data.topStruggling.length === 0 ? <p className="text-sm text-cdc-muted">{t('analytics.noStruggles')}</p> : (
              <ol className="space-y-2">
                {data.topStruggling.map((s, i) => (
                  <li key={s.topic} className="rounded-xl border border-cdc-border bg-cdc-bg p-3">
                    <div className="flex items-center gap-2">
                      <span className="w-6 text-sm font-extrabold text-cdc-muted">{i + 1}</span>
                      <span className="flex-1 min-w-0 font-semibold text-cdc-ink break-words"><MentorInline text={s.topic} /></span>
                      <span className="text-sm font-extrabold text-red-600">{s.wrongRate}%</span>
                    </div>
                    <div className="mt-2 h-1.5 rounded-full bg-cdc-border overflow-hidden"><div className="h-full bg-red-500" style={{ width: `${s.wrongRate}%` }} /></div>
                    <p className="mt-1 text-xs text-cdc-muted">{t('analytics.topicRow', { wrong: s.wrong, attempts: s.attempts, students: s.studentsAffected, weak: s.stillWeak })}</p>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {data.students.length > 0 && (
            <div className="overflow-x-auto -mx-4 md:mx-0">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-cdc-muted border-b border-cdc-border">
                    <th className="py-2 px-4 md:px-2 font-bold">{t('reports.student')}</th>
                    <th className="py-2 px-2 font-bold">{t('analytics.completion')}</th>
                    <th className="py-2 px-2 font-bold">{t('analytics.quiz')}</th>
                    <th className="py-2 px-2 font-bold">{t('analytics.weakTopics')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.students.map((s) => (
                    <tr key={s.enrollmentId} className="border-b border-cdc-border align-top">
                      <td className="py-2.5 px-4 md:px-2 font-semibold text-cdc-ink">{s.name}</td>
                      <td className="py-2.5 px-2">
                        <div className="w-24 h-1.5 rounded-full bg-cdc-border overflow-hidden mb-1"><div className="h-full bg-cdc-primary" style={{ width: `${s.completionPct}%` }} /></div>
                        {s.completionPct}%
                      </td>
                      <td className="py-2.5 px-2">{s.quizAvg === null ? '—' : s.quizAvg}<span className="text-xs text-cdc-muted"> ({s.quizAttempts})</span></td>
                      <td className="py-2.5 px-2">
                        {s.weakTopics.length === 0 ? <span className="text-cdc-muted">—</span> : (
                          <ul className="flex flex-wrap gap-1">
                            {s.weakTopics.map((w) => (
                              <li key={w.topic} className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${w.status === 'WEAK' ? 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300'}`}><MentorInline text={w.topic} /></li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data.wrongAnswers.length > 0 && (
            <div>
              <h3 className="font-extrabold text-cdc-ink mb-2">{t('analytics.wrongTitle')}</h3>
              <ul className="space-y-2">
                {data.wrongAnswers.map((w, i) => (
                  <li key={`${w.enrollmentId}-${w.gradedAt}-${i}`} className="rounded-xl border border-cdc-border p-3 text-sm space-y-1">
                    <p className="text-xs text-cdc-muted">{w.student} · <MentorInline text={w.lesson} /> · <MentorInline text={w.topic} />{w.remedial ? ` · ${t('learn.remedialBadge')}` : ''}</p>
                    <p className="font-semibold text-cdc-ink"><MentorInline text={w.question} /></p>
                    <p className="flex gap-1.5 text-red-700 dark:text-red-300"><XCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden /><span><strong>{t('analytics.studentAnswered')}:</strong> {w.studentAnswer ? <MentorInline text={w.studentAnswer} /> : '—'}</span></p>
                    <p className="flex gap-1.5 text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden /><span className="min-w-0 flex-1"><strong>{t('analytics.correctWas')}:</strong> {w.correctAnswer ? <MentorMarkdown text={w.correctAnswer} className="mt-0.5" /> : '—'}</span></p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
