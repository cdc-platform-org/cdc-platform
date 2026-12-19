/**
 * Personal Mentor — teacher's class report: every student's progress
 * (completed lessons, how far behind the calendar, average score, last
 * activity) and, on click, a full report per student: each lesson's score
 * and the mentor's evaluation, every task with the student's answer,
 * score, feedback and uploaded file. Data: teacherReports.ts (Backend). The "pass" column shows each student's own pass
 * (BASIC / MENTOR, end date), or a note that the teacher's plan covers the whole class.
 * Weak-points loop: every earlier answer of a resubmitted task, and before vs after per topic (learn/reinforcement/MasteryBars).
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { MentorInline, MentorInlineList, MentorMarkdown } from './MentorMarkdown';
import AiSummaryCard from './AiSummaryCard';
import { Users, Loader2, RefreshCw, ChevronDown, Paperclip, X, AlertTriangle, Home, Unlock } from 'lucide-react';
import {
  ClassOverview, StudentReport, UnlockRequest, getClassOverview, getStudentReport, getStudentSummary, getTaskAttachmentUrl, unlockLessons, setOpenAheadDays, apiErrorMessage,
} from '../../../services/courseMentorService';
import MasteryBars from './learn/reinforcement/MasteryBars';
import { AttemptList } from './learn/reinforcement/TaskAttemptsToggle';

function scoreTone(score: number | null): string {
  if (score === null) return 'text-cdc-muted';
  return score >= 80 ? 'text-emerald-600' : score >= 60 ? 'text-amber-600' : 'text-red-600';
}

function StudentReportView({ courseId, enrollmentId, onClose }: { courseId: string; enrollmentId: string; onClose: () => void }) {
  const { t } = useTranslation('courseMentor');
  const [report, setReport] = useState<StudentReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openSession, setOpenSession] = useState<string | null>(null);

  useEffect(() => {
    getStudentReport(courseId, enrollmentId).then(setReport).catch((err) => setError(apiErrorMessage(err, t('errors.load'))));
  }, [courseId, enrollmentId, t]);

  const openFile = async (taskId: string) => {
    try {
      window.open(await getTaskAttachmentUrl(courseId, taskId), '_blank', 'noopener');
    } catch (err) {
      setError(apiErrorMessage(err, t('errors.generic')));
    }
  };

  return (
    <div className="rounded-2xl border border-cdc-primary/30 bg-cdc-bg p-4 md:p-5 mt-4">
      <div className="flex items-start gap-3 mb-3">
        <div className="flex-1 min-w-0">
          <h3 className="text-base font-extrabold text-cdc-ink">{report?.student.name ?? '...'}</h3>
          <p className="text-xs text-cdc-muted">{report?.student.email}</p>
        </div>
        <button type="button" onClick={onClose} aria-label={t('actions.cancel')} className="p-1.5 rounded-lg text-cdc-muted bg-transparent border-none cursor-pointer">
          <X className="w-5 h-5" aria-hidden />
        </button>
      </div>
      <div className="mb-3"><AiSummaryCard title={t('aiSummary.titleStudent')} load={() => getStudentSummary(courseId, enrollmentId)} /></div>
      {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
      {!report && !error && <Loader2 className="w-5 h-5 animate-spin text-cdc-muted" aria-label={t('loading')} />}
      {report && report.sessions.length === 0 && <p className="text-sm text-cdc-muted">{t('reports.noLessonsYet')}</p>}
      {report && (
        <ul className="space-y-2">
          {report.sessions.map((s) => {
            const open = openSession === s.id;
            return (
              <li key={s.id} className="rounded-xl border border-cdc-border bg-cdc-surface">
                <button type="button" onClick={() => setOpenSession(open ? null : s.id)} aria-expanded={open}
                  className="w-full flex items-center gap-3 p-3 text-left bg-transparent border-none cursor-pointer">
                  <span className="w-8 text-sm font-extrabold text-cdc-muted">{s.lesson.position}</span>
                  <span className="flex-1 min-w-0 text-sm font-semibold text-cdc-ink truncate"><MentorInline text={s.lesson.title} /></span>
                  <span className="text-xs text-cdc-muted">{s.status === 'COMPLETED' ? t('learn.statusDone') : t('learn.statusActive')}</span>
                  <span className={`w-12 text-right text-sm font-extrabold ${scoreTone(s.score)}`}>{s.score !== null ? Math.round(s.score) : '—'}</span>
                  <ChevronDown className={`w-4 h-4 text-cdc-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
                </button>
                {open && (
                  <div className="px-4 pb-4 space-y-3 text-sm text-cdc-ink">
                    <p className="text-xs text-cdc-muted">{t('reports.sessionMeta', { date: s.lesson.date, messages: s.messageCount })}</p>
                    {s.evaluation ? (
                      <div className="rounded-lg bg-cdc-bg border border-cdc-border p-3 space-y-1">
                        <p className="font-bold">{t('reports.evaluation')}</p>
                        <MentorMarkdown text={s.evaluation.summary} />
                        {s.evaluation.strengths?.length > 0 && <p><span className="font-bold">{t('learn.strengths')}:</span> <MentorInlineList items={s.evaluation.strengths} /></p>}
                        {s.evaluation.struggles?.length > 0 && <p><span className="font-bold">{t('learn.struggles')}:</span> <MentorInlineList items={s.evaluation.struggles} /></p>}
                        {s.evaluation.nextSteps?.length > 0 && <p><span className="font-bold">{t('learn.nextSteps')}:</span> <MentorInlineList items={s.evaluation.nextSteps} /></p>}
                      </div>
                    ) : (
                      <p className="text-xs text-cdc-muted">{t('reports.notFinished')}</p>
                    )}
                    {s.tasks.length > 0 && (
                      <div className="space-y-2">
                        <p className="font-bold">{t('reports.tasks')}</p>
                        {s.tasks.map((task) => (
                          <div key={task.id} className="rounded-lg border border-cdc-border p-3 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {task.isHomework && <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300"><Home className="w-3 h-3" aria-hidden />{t('learn.homework')}</span>}
                              <span className="text-[11px] font-bold text-cdc-primary-ink">{t(`practiceType.${task.type}`, task.type)}</span>
                              <span className="flex-1 text-sm font-semibold truncate"><MentorInline text={task.content.title} /></span>
                              <span className={`text-sm font-extrabold ${scoreTone(task.score)}`}>{task.score !== null ? `${Math.round(task.score)}/100` : task.submittedAt ? t('pass.awaitingTeacher') : t('reports.notSubmitted')}</span>
                            </div>
                            {task.answer && (
                              <details>
                                <summary className="cursor-pointer text-xs text-cdc-muted">{t('reports.studentAnswer')}</summary>
                                {task.type === 'QUIZ' && task.content.options?.[Number(task.answer)] !== undefined
                                  ? <p className="text-xs bg-cdc-bg rounded p-2 mt-1"><MentorInline text={task.content.options[Number(task.answer)]} /></p>
                                  : <pre className="whitespace-pre-wrap text-xs bg-cdc-bg rounded p-2 mt-1 max-h-60 overflow-auto">{task.answer}</pre>}
                              </details>
                            )}
                            {task.attachment && (
                              <button type="button" onClick={() => openFile(task.id)} className="inline-flex items-center gap-1 text-xs font-bold text-cdc-primary bg-transparent border-none cursor-pointer p-0">
                                <Paperclip className="w-3.5 h-3.5" aria-hidden />{t('reports.openFile')}
                              </button>
                            )}
                            {task.feedback && (
                              <details>
                                <summary className="cursor-pointer text-xs text-cdc-muted">{t('learn.feedback')}</summary>
                                <MentorMarkdown text={task.feedback} className="mt-1 [&>div]:text-xs" />
                              </details>
                            )}
                            {task.attempts && task.attempts.length > 1 && (
                              <details>
                                <summary className="cursor-pointer text-xs text-cdc-muted">{t('learn.reinforce.allAttempts', { count: task.attempts.length })}</summary>
                                <div className="mt-1"><AttemptList attempts={task.attempts} /></div>
                              </details>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {/* Weak-points loop: before vs after per topic (the same view the student has on the course page). */}
      {report?.mastery && report.mastery.topics.length > 0 && (
        <div className="rounded-xl border border-cdc-border bg-cdc-surface p-3 mt-3">
          <p className="font-extrabold text-sm text-cdc-ink mb-2">{t('learn.reinforce.teacherProgressTitle')}</p>
          <MasteryBars view={report.mastery} />
        </div>
      )}
    </div>
  );
}

export default function StudentsPanel({ courseId }: { courseId: string }) {
  const { t } = useTranslation('courseMentor');
  const [data, setData] = useState<ClassOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await getClassOverview(courseId));
      setError(null);
    } catch (err) {
      setError(apiErrorMessage(err, t('errors.load')));
    } finally {
      setLoading(false);
    }
  }, [courseId, t]);

  useEffect(() => { load(); }, [load]);

  // Lift (or restore) the daily calendar lock for the whole group or one student.
  const unlock = async (key: string, req: UnlockRequest) => {
    if (req.mode === 'all' && !window.confirm(t('unlock.confirmAll'))) return;
    setUnlocking(key);
    try {
      await unlockLessons(courseId, req);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, t('errors.generic')));
    } finally {
      setUnlocking(null);
    }
  };
  // Automatic early opening for the whole group (0 = on the lesson day).
  const changeOpenAhead = async (days: number) => {
    setUnlocking('ahead');
    try {
      await setOpenAheadDays(courseId, days);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, t('errors.generic')));
    } finally {
      setUnlocking(null);
    }
  };
  const btn = 'inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold text-cdc-ink bg-cdc-bg border border-cdc-border cursor-pointer disabled:opacity-60';

  const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

  return (
    <section className="rounded-2xl border border-cdc-border bg-cdc-surface p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="inline-flex items-center gap-2 text-lg font-extrabold text-cdc-ink"><Users className="w-5 h-5 text-cdc-primary" aria-hidden />{t('reports.title')}</h2>
          {data && <p className="text-sm text-cdc-muted">{t('reports.subtitle', { count: data.students.length, due: data.dueLessons, total: data.totalLessons })}</p>}
          {data && <p className="text-xs text-cdc-muted mt-1">{data.classCovered ? t('pass.classCovered') : t('pass.studentsPay')}</p>}
        </div>
        <button type="button" onClick={load} disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold text-cdc-ink bg-cdc-bg border border-cdc-border cursor-pointer disabled:opacity-60">
          {loading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <RefreshCw className="w-4 h-4" aria-hidden />}{t('reports.refresh')}
        </button>
      </div>
      {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
      {data && data.students.length > 0 && (
        <div className="rounded-xl border border-cdc-border bg-cdc-bg p-3 mb-4 space-y-2">
          <p className="inline-flex items-center gap-2 text-sm font-extrabold text-cdc-ink"><Unlock className="w-4 h-4 text-cdc-primary" aria-hidden />{t('unlock.title')}</p>
          <p className="text-xs text-cdc-muted">{t('unlock.hint')}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn} disabled={!!unlocking} onClick={() => unlock('g-next', { scope: 'group', mode: 'next' })}>{unlocking === 'g-next' && <Loader2 className="w-3 h-3 animate-spin" aria-hidden />}{t('unlock.groupNext')}</button>
            <button type="button" className={btn} disabled={!!unlocking} onClick={() => unlock('g-all', { scope: 'group', mode: 'all' })}>{unlocking === 'g-all' && <Loader2 className="w-3 h-3 animate-spin" aria-hidden />}{t('unlock.groupAll')}</button>
            <button type="button" className={btn} disabled={!!unlocking} onClick={() => unlock('g-reset', { scope: 'group', mode: 'reset' })}>{t('unlock.reset')}</button>
          </div>
          <label className="flex flex-wrap items-center gap-2 text-xs font-bold text-cdc-ink">
            {t('unlock.openAheadLabel')}
            <select value={data.openAheadDays} disabled={!!unlocking} onChange={(e) => changeOpenAhead(Number(e.target.value))}
              className="rounded-lg border border-cdc-border bg-cdc-bg px-2 py-1.5 text-xs font-semibold text-cdc-ink">
              <option value={0}>{t('unlock.openAheadOff')}</option>
              {[1, 2, 3, 7].map((n) => <option key={n} value={n}>{t('unlock.openAheadOption', { n })}</option>)}
            </select>
          </label>
          <p className="text-xs text-cdc-muted">{t('unlock.openAheadHint')}</p>
          {data.groupUnlockedThrough > 0 && <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{t('unlock.groupOpenThrough', { n: data.groupUnlockedThrough })}</p>}
        </div>
      )}
      {data && data.students.length === 0 && <p className="text-sm text-cdc-muted py-4 text-center">{t('reports.noStudents')}</p>}
      {data && data.students.length > 0 && (
        <div className="overflow-x-auto -mx-4 md:mx-0">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="text-left text-xs text-cdc-muted border-b border-cdc-border">
                <th className="py-2 px-4 md:px-2 font-bold">{t('reports.student')}</th>
                <th className="py-2 px-2 font-bold">{t('reports.lessons')}</th>
                <th className="py-2 px-2 font-bold">{t('reports.average')}</th>
                <th className="py-2 px-2 font-bold">{t('reports.tasksDone')}</th>
                <th className="py-2 px-2 font-bold">{t('reports.lastActivity')}</th>
                {!data.classCovered && <th className="py-2 px-2 font-bold">{t('pass.column')}</th>}
                <th className="py-2 px-2 font-bold">{t('unlock.title')}</th>
              </tr>
            </thead>
            <tbody>
              {data.students.map((s) => (
                <tr key={s.enrollmentId} onClick={() => setSelected(selected === s.enrollmentId ? null : s.enrollmentId)}
                  className={`border-b border-cdc-border cursor-pointer hover:bg-cdc-bg ${selected === s.enrollmentId ? 'bg-cdc-primary-soft' : ''}`}>
                  <td className="py-2.5 px-4 md:px-2">
                    <p className="font-semibold text-cdc-ink">{s.name}</p>
                    <p className="text-xs text-cdc-muted">{s.email}</p>
                  </td>
                  <td className="py-2.5 px-2">
                    {s.lessonsCompleted} / {data.totalLessons}
                    {s.behindBy > 0 && (
                      <span className="ml-2 inline-flex items-center gap-1 text-xs font-bold text-amber-600"><AlertTriangle className="w-3.5 h-3.5" aria-hidden />{t('reports.behind', { count: s.behindBy })}</span>
                    )}
                  </td>
                  <td className={`py-2.5 px-2 font-extrabold ${scoreTone(s.averageScore)}`}>{s.averageScore ?? '—'}</td>
                  <td className="py-2.5 px-2">{s.tasksDone}</td>
                  <td className="py-2.5 px-2 text-xs text-cdc-muted">{fmt(s.lastActivity)}</td>
                  {!data.classCovered && (
                    <td className="py-2.5 px-2 text-xs">
                      {s.pass
                        ? <span className="font-bold text-cdc-ink">{t(`pass.tier.${s.pass.tier}`)} · {new Date(s.pass.expiresAt).toLocaleDateString()}</span>
                        : <span className="font-bold text-amber-600">{t('pass.none')}</span>}
                    </td>
                  )}
                  <td className="py-2.5 px-2" onClick={(e) => e.stopPropagation()}>
                    <div className="flex flex-wrap gap-1">
                      <button type="button" className={btn} disabled={!!unlocking} onClick={() => unlock(`${s.enrollmentId}-next`, { scope: 'student', enrollmentId: s.enrollmentId, mode: 'next' })}>{t('unlock.studentNext')}</button>
                      <button type="button" className={btn} disabled={!!unlocking} onClick={() => unlock(`${s.enrollmentId}-all`, { scope: 'student', enrollmentId: s.enrollmentId, mode: 'all' })}>{t('unlock.studentAll')}</button>
                      {s.unlockedThrough > 0 && <span className="w-full text-[11px] text-emerald-700 dark:text-emerald-300">{t('unlock.openThrough', { n: s.unlockedThrough })}</span>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {selected && <StudentReportView courseId={courseId} enrollmentId={selected} onClose={() => setSelected(null)} />}
    </section>
  );
}
