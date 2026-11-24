import { useCallback, useEffect, useMemo, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import type { GetServerSideProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import {
  ArrowLeft, Award, CalendarCheck, Check, ClipboardCopy, Clock, FileDown, GraduationCap, Lock, MonitorPlay,
  Plus, Trash2, Unlock, Users, Video, X,
} from 'lucide-react';
import ProtectedRoute from '@/src/components/auth/ProtectedRoute';
import SiteHeader from '@/src/components/layout/SiteHeader';
import ToolUsageRules from '@/src/components/tools/ToolUsageRules';
import {
  getAssignedTraining,
  getAssignedTrainingGuide,
  updateAssignedTrainingGuideDay,
  uploadTrainerVideo,
  deleteTrainerVideo,
  getTrainingParticipantDetails,
  completeParticipant,
  completeAllParticipants,
  addGuideDay,
  deleteGuideDay,
  getTrainingExams,
  createTrainingExam,
  getTrainingExam,
  updateTrainingExam,
  deleteTrainingExam,
  getTrainingAttendance,
  markAttendance,
  MyAssignedLiveTraining,
  TrainerParticipantDetail,
  TrainerGuide,
  TrainerGuideDayInput,
  TrainerExamSession,
  TrainerExamDetail,
  TrainerAttendance,
} from '@/src/services/trainerWorkspaceService';

// ============================================================
// Trainer workspace for one training: everything needed to run a cohort
// from the first session to the final exam — classroom and call links,
// participants with attendance / exam score / completion + certificate,
// the attendance grid, Daily Guide days, the AI-generated final exam and
// the trainer video. All of it is authorization-scoped on the server
// (Backend routes/trainerWorkspace.ts + trainerClassroomTools.ts).
// Copy: public/locales/<lang>/trainer.json → "detail" (9 languages).
// ============================================================

type Tab = 'participants' | 'attendance' | 'guides' | 'exam' | 'video';
const TABS: Tab[] = ['participants', 'attendance', 'guides', 'exam', 'video'];
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

const input = 'w-full min-w-0 rounded-xl border border-cdc-border bg-cdc-bg px-3 py-2 text-sm text-cdc-ink';
const primaryBtn = 'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-cdc-primary px-4 py-2 text-sm font-bold text-white disabled:opacity-60';
const ghostBtn = 'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-cdc-border px-4 py-2 text-sm font-bold text-cdc-ink hover:bg-cdc-primary-soft disabled:opacity-60';
const card = 'rounded-card border border-cdc-border bg-cdc-surface p-4 sm:p-5';
const okBadge = 'border-emerald-300/70 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300';

function errorMessage(error: unknown, fallback: string) {
  return (error as { response?: { data?: { message?: string } } })?.response?.data?.message ?? fallback;
}

function todayInTbilisi() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tbilisi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function Loading({ failed }: { failed: string | null }) {
  const { t } = useTranslation('trainer');
  return failed ? <p role="alert" className="mt-6 text-sm text-red-600">{failed}</p> : <p role="status" className="mt-6 text-sm text-cdc-muted">{t('loading')}</p>;
}

// ---------------- Participants ----------------
function ParticipantsTab({ trainingId, onChanged }: { trainingId: string; onChanged: () => void }) {
  const { t } = useTranslation('trainer');
  const [rows, setRows] = useState<TrainerParticipantDetail[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setRows(await getTrainingParticipantDetails(trainingId)); } catch { setFailed(t('error')); }
  }, [trainingId, t]);
  useEffect(() => { void load(); }, [load]);

  const complete = async (enrollmentId: string) => {
    setBusy(enrollmentId); setFailed(null); setNotice(null);
    try {
      const result = await completeParticipant(trainingId, enrollmentId);
      setNotice(result.certificateCode ? t('detail.completedWithCertificate') : t('detail.completedNoCertificate'));
      setConfirming(null);
      await load(); onChanged();
    } catch (error) { setFailed(errorMessage(error, t('error'))); } finally { setBusy(null); }
  };

  const completeAll = async () => {
    setBusy('all'); setFailed(null); setNotice(null);
    try {
      const result = await completeAllParticipants(trainingId);
      setNotice(t('detail.completedAll', { count: result.completedCount, certificates: result.certificateCount }));
      setConfirming(null);
      await load(); onChanged();
    } catch (error) { setFailed(errorMessage(error, t('error'))); } finally { setBusy(null); }
  };

  if (!rows) return <Loading failed={failed} />;
  const activeCount = rows.filter((r) => r.status === 'ACTIVE').length;

  return (
    <section className="mt-6 space-y-3">
      <p className="text-sm text-cdc-muted">{t('detail.participantsHelp')}</p>
      {activeCount > 0 && (
        confirming === 'all' ? (
          <div className={`${card} flex flex-wrap items-center gap-3`}>
            <p className="min-w-0 flex-1 text-sm text-cdc-ink">{t('detail.completeAllConfirm', { count: activeCount })}</p>
            <button type="button" onClick={() => void completeAll()} disabled={busy === 'all'} className={primaryBtn}><Award className="h-4 w-4" aria-hidden />{t('detail.yesComplete')}</button>
            <button type="button" onClick={() => setConfirming(null)} className={ghostBtn}>{t('detail.cancel')}</button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirming('all')} className={ghostBtn}><GraduationCap className="h-4 w-4" aria-hidden />{t('detail.completeAll', { count: activeCount })}</button>
        )
      )}
      {notice && <p role="status" className="flex items-center gap-2 rounded-xl border border-emerald-300/60 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"><Check className="h-4 w-4 shrink-0" aria-hidden />{notice}</p>}
      {failed && <p role="alert" className="text-sm text-red-600">{failed}</p>}
      {rows.length === 0 ? <p className="text-sm text-cdc-muted">{t('detail.noParticipants')}</p> : rows.map((row) => (
        <article key={row.id} className={card}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-cdc-ink">{row.user.name}</p>
              <p className="truncate text-xs text-cdc-muted">{row.user.email}</p>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-cdc-muted">
                <span className="inline-flex items-center gap-1"><CalendarCheck className="h-3.5 w-3.5" aria-hidden />{t('detail.daysPresent', { count: row.daysPresent })}</span>
                <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" aria-hidden />{t('detail.minutes', { count: row.minutesPresent })}</span>
                <span className="inline-flex items-center gap-1"><GraduationCap className="h-3.5 w-3.5" aria-hidden />{row.bestExamScore == null ? t('detail.noExamYet') : t('detail.examScore', { score: Math.round(row.bestExamScore) })}</span>
              </div>
            </div>
            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold ${row.status === 'COMPLETED' ? okBadge : row.status === 'CANCELLED' ? 'border-cdc-border text-cdc-muted' : 'border-cdc-border bg-cdc-bg text-cdc-ink'}`}>
              {t(`detail.enrollment.${row.status}`, { defaultValue: row.status })}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {row.status === 'ACTIVE' && (confirming === row.id ? (
              <>
                <button type="button" onClick={() => void complete(row.id)} disabled={busy === row.id} className={primaryBtn}><Award className="h-4 w-4" aria-hidden />{t('detail.yesComplete')}</button>
                <button type="button" onClick={() => setConfirming(null)} className={ghostBtn}>{t('detail.cancel')}</button>
              </>
            ) : (
              <button type="button" onClick={() => setConfirming(row.id)} className={ghostBtn}><GraduationCap className="h-4 w-4" aria-hidden />{t('detail.markCompleted')}</button>
            ))}
            {row.certificateCode && (
              <a href={`${API_BASE_URL}/courses/certificates/download/${row.certificateCode}`} target="_blank" rel="noopener noreferrer" className={ghostBtn}>
                <FileDown className="h-4 w-4" aria-hidden />{t('detail.certificate')}
              </a>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}

// ---------------- Attendance ----------------
function AttendanceTab({ trainingId }: { trainingId: string }) {
  const { t, i18n } = useTranslation('trainer');
  const [data, setData] = useState<TrainerAttendance | null>(null);
  const [extraDate, setExtraDate] = useState(todayInTbilisi());
  const [failed, setFailed] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setData(await getTrainingAttendance(trainingId)); } catch { setFailed(t('error')); }
  }, [trainingId, t]);
  useEffect(() => { void load(); }, [load]);

  // The last 14 session days plus the date the trainer picked.
  const dates = useMemo(() => [...new Set([...(data?.dates ?? []), extraDate])].sort().slice(-14), [data, extraDate]);

  const toggle = async (userId: string, date: string, present: boolean) => {
    setFailed(null);
    try {
      const cell = await markAttendance(trainingId, userId, date, present);
      setData((current) => current && {
        ...current,
        dates: current.dates.includes(date) ? current.dates : [...current.dates, date].sort(),
        students: current.students.map((s) => s.userId === userId ? { ...s, days: { ...s.days, [date]: cell } } : s),
      });
    } catch (error) { setFailed(errorMessage(error, t('error'))); }
  };

  if (!data) return <Loading failed={failed} />;
  const label = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' });

  return (
    <section className="mt-6 space-y-3">
      <p className="text-sm text-cdc-muted">{t('detail.attendanceHelp')}</p>
      <label className="flex max-w-xs flex-col gap-1 text-xs font-bold text-cdc-muted">
        {t('detail.attendanceDate')}
        <input type="date" value={extraDate} onChange={(e) => e.target.value && setExtraDate(e.target.value)} className={input} />
      </label>
      {failed && <p role="alert" className="text-sm text-red-600">{failed}</p>}
      {data.students.length === 0 ? <p className="text-sm text-cdc-muted">{t('detail.noParticipants')}</p> : (
        <div className="max-w-full overflow-x-auto rounded-card border border-cdc-border">
          <table className="min-w-full text-left text-xs">
            <thead className="bg-cdc-bg text-cdc-muted">
              <tr>
                <th scope="col" className="sticky left-0 bg-cdc-bg px-3 py-2 font-bold">{t('detail.student')}</th>
                {dates.map((date) => <th key={date} scope="col" className="px-2 py-2 text-center font-bold">{label(date)}</th>)}
                <th scope="col" className="px-3 py-2 font-bold">{t('detail.total')}</th>
              </tr>
            </thead>
            <tbody>
              {data.students.map((s) => (
                <tr key={s.userId} className="border-t border-cdc-border bg-cdc-surface">
                  <th scope="row" className="sticky left-0 max-w-[10rem] truncate bg-cdc-surface px-3 py-2 font-semibold text-cdc-ink">{s.name}</th>
                  {dates.map((date) => {
                    const cell = s.days[date];
                    const present = !!cell?.present;
                    return (
                      <td key={date} className="px-1 py-1 text-center">
                        <button
                          type="button"
                          onClick={() => void toggle(s.userId, date, !present)}
                          aria-label={`${s.name}, ${label(date)}: ${present ? t('detail.present') : t('detail.absent')}`}
                          title={cell && present && !cell.manual ? t('detail.minutes', { count: cell.minutes }) : undefined}
                          className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border ${present ? 'border-emerald-400/60 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'border-cdc-border text-cdc-muted'}`}
                        >
                          {present ? <Check className="h-4 w-4" aria-hidden /> : <X className="h-4 w-4" aria-hidden />}
                        </button>
                      </td>
                    );
                  })}
                  <td className="whitespace-nowrap px-3 py-2 text-cdc-muted">{t('detail.daysPresent', { count: Object.values(s.days).filter((d) => d.present).length })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------------- Guides ----------------
function GuidesTab({ trainingId }: { trainingId: string }) {
  const { t } = useTranslation('trainer');
  const [guide, setGuide] = useState<TrainerGuide | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [editingDayId, setEditingDayId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState({ title: '', summary: '' });
  const [newDay, setNewDay] = useState({ title: '', summary: '', published: false, scheduledDate: '' });
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setGuide(await getAssignedTrainingGuide(trainingId)); } catch { setFailed(t('error')); }
  }, [trainingId, t]);
  useEffect(() => { void load(); }, [load]);

  const writeDay = async (day: TrainerGuide['days'][number], patch: Partial<TrainerGuideDayInput>) => {
    setBusy(true); setFailed(null);
    try {
      await updateAssignedTrainingGuideDay(trainingId, day.id, {
        dayNumber: day.dayNumber, title: day.title, summary: day.summary, published: day.published,
        scheduledDate: day.scheduledDate, sourcePages: day.sourcePages ?? [], sections: day.sections, ...patch,
      });
      setEditingDayId(null);
      await load();
    } catch (error) { setFailed(errorMessage(error, t('error'))); } finally { setBusy(false); }
  };

  const createDay = async () => {
    if (!newDay.title.trim()) return;
    setBusy(true); setFailed(null);
    try {
      await addGuideDay(trainingId, { title: newDay.title.trim(), summary: newDay.summary.trim(), published: newDay.published, scheduledDate: newDay.scheduledDate || null });
      setNewDay({ title: '', summary: '', published: false, scheduledDate: '' });
      setAdding(false);
      await load();
    } catch (error) { setFailed(errorMessage(error, t('error'))); } finally { setBusy(false); }
  };

  const removeDay = async (dayId: string) => {
    setFailed(null);
    try { await deleteGuideDay(trainingId, dayId); await load(); } catch (error) { setFailed(errorMessage(error, t('detail.dayInUse'))); }
  };

  if (!guide) return <Loading failed={failed} />;
  const nextNumber = (guide.days[guide.days.length - 1]?.dayNumber ?? 0) + 1;

  return (
    <section className="mt-6 space-y-3">
      <p className="text-sm text-cdc-muted">{t('detail.guidesHelp')}</p>
      {failed && <p role="alert" className="text-sm text-red-600">{failed}</p>}
      {adding ? (
        <div className={`${card} space-y-3`}>
          <p className="text-sm font-bold text-cdc-ink">{t('detail.newDayTitle', { number: nextNumber })}</p>
          <label className="block text-xs font-bold text-cdc-muted">{t('detail.dayTitle')}
            <input value={newDay.title} onChange={(e) => setNewDay({ ...newDay, title: e.target.value })} maxLength={200} className={`${input} mt-1`} />
          </label>
          <label className="block text-xs font-bold text-cdc-muted">{t('detail.daySummary')}
            <textarea rows={3} value={newDay.summary} onChange={(e) => setNewDay({ ...newDay, summary: e.target.value })} maxLength={2000} className={`${input} mt-1`} />
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs font-bold text-cdc-muted">{t('detail.dayDate')}
              <input type="date" value={newDay.scheduledDate} onChange={(e) => setNewDay({ ...newDay, scheduledDate: e.target.value })} className={`${input} mt-1`} />
            </label>
            <label className="flex items-center gap-2 self-end text-sm text-cdc-ink">
              <input type="checkbox" checked={newDay.published} onChange={(e) => setNewDay({ ...newDay, published: e.target.checked })} className="h-4 w-4" />
              {t('detail.publishNow')}
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void createDay()} disabled={busy || !newDay.title.trim()} className={primaryBtn}><Plus className="h-4 w-4" aria-hidden />{t('detail.addDay')}</button>
            <button type="button" onClick={() => setAdding(false)} className={ghostBtn}>{t('detail.cancel')}</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className={ghostBtn}><Plus className="h-4 w-4" aria-hidden />{t('detail.addDay')}</button>
      )}
      {guide.days.length === 0 ? <p className="text-sm text-cdc-muted">{t('detail.noGuides')}</p> : guide.days.map((day) => {
        const metric = guide.metrics.find((m) => m.dayId === day.id);
        const editing = editingDayId === day.id;
        return (
          <article key={day.id} className={card}>
            <p className="text-[10px] font-bold uppercase tracking-wider text-cdc-primary-ink">
              {t('detail.day', { number: day.dayNumber })} · {day.published ? t('detail.published') : t('detail.draft')}
              {metric ? ` · ${t('detail.dayProgress', { done: metric.completedParticipants, total: metric.totalParticipants })}` : ''}
            </p>
            {editing ? (
              <div className="mt-2 space-y-2">
                <input value={editDraft.title} onChange={(e) => setEditDraft({ ...editDraft, title: e.target.value })} maxLength={200} aria-label={t('detail.dayTitle')} className={input} />
                <textarea rows={3} value={editDraft.summary} onChange={(e) => setEditDraft({ ...editDraft, summary: e.target.value })} maxLength={2000} aria-label={t('detail.daySummary')} className={input} />
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void writeDay(day, editDraft)} disabled={busy || !editDraft.title.trim()} className={primaryBtn}>{t('detail.save')}</button>
                  <button type="button" onClick={() => setEditingDayId(null)} className={ghostBtn}>{t('detail.cancel')}</button>
                </div>
              </div>
            ) : (
              <>
                <h3 className="mt-1 text-sm font-semibold text-cdc-ink">{day.title}</h3>
                {day.summary && <p className="mt-1 whitespace-pre-line text-xs text-cdc-muted">{day.summary}</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => { setEditingDayId(day.id); setEditDraft({ title: day.title, summary: day.summary }); }} className={ghostBtn}>{t('edit')}</button>
                  <button type="button" onClick={() => void writeDay(day, { published: !day.published })} disabled={busy} className={ghostBtn}>{day.published ? t('detail.unpublish') : t('detail.publish')}</button>
                  {!day.published && (
                    <button type="button" onClick={() => void removeDay(day.id)} className={`${ghostBtn} text-red-600`}><Trash2 className="h-4 w-4" aria-hidden />{t('detail.removeDay')}</button>
                  )}
                </div>
              </>
            )}
          </article>
        );
      })}
    </section>
  );
}

// ---------------- Final exam ----------------
const EMPTY_EXAM = { title: '', topic: '', rawContent: '', mcqCount: 15, durationMinutes: 30, includePracticalQuestion: true, showResultsToCandidate: true };

function ExamTab({ trainingId }: { trainingId: string }) {
  const { t, i18n } = useTranslation('trainer');
  const [exams, setExams] = useState<TrainerExamSession[] | null>(null);
  const [detail, setDetail] = useState<TrainerExamDetail | null>(null);
  const [form, setForm] = useState(EMPTY_EXAM);
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setExams(await getTrainingExams(trainingId)); } catch { setFailed(t('error')); }
  }, [trainingId, t]);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    setCreating(true); setFailed(null);
    try {
      await createTrainingExam(trainingId, { ...form, title: form.title.trim(), topic: form.topic.trim(), rawContent: form.rawContent.trim() || undefined });
      setShowForm(false);
      setForm(EMPTY_EXAM);
      await load();
    } catch (error) { setFailed(errorMessage(error, t('detail.examCreateFailed'))); } finally { setCreating(false); }
  };

  const copy = async (token: string) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/exam/${token}`);
      setCopied(token);
      window.setTimeout(() => setCopied(null), 2000);
    } catch { /* clipboard blocked by the browser */ }
  };
  const run = async (action: () => Promise<unknown>) => {
    setFailed(null);
    try { await action(); await load(); } catch (error) { setFailed(errorMessage(error, t('error'))); }
  };
  const toggleResults = async (exam: TrainerExamSession) => {
    if (detail?.id === exam.id) { setDetail(null); return; }
    try { setDetail(await getTrainingExam(trainingId, exam.id)); } catch (error) { setFailed(errorMessage(error, t('error'))); }
  };

  if (!exams) return <Loading failed={failed} />;

  return (
    <section className="mt-6 space-y-3">
      <p className="text-sm text-cdc-muted">{t('detail.examHelp')}</p>
      <ToolUsageRules toolKey="trainer-final-exam" variant="compact" />
      {failed && <p role="alert" className="text-sm text-red-600">{failed}</p>}
      {showForm ? (
        <div className={`${card} space-y-3`}>
          <label className="block text-xs font-bold text-cdc-muted">{t('detail.examTitle')}
            <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={200} placeholder={t('detail.examTitlePlaceholder')} className={`${input} mt-1`} />
          </label>
          <label className="block text-xs font-bold text-cdc-muted">{t('detail.examTopic')}
            <input value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} maxLength={500} placeholder={t('detail.examTopicPlaceholder')} className={`${input} mt-1`} />
          </label>
          <label className="block text-xs font-bold text-cdc-muted">{t('detail.examMaterial')}
            <textarea rows={5} value={form.rawContent} onChange={(e) => setForm({ ...form, rawContent: e.target.value })} maxLength={120000} placeholder={t('detail.examMaterialPlaceholder')} className={`${input} mt-1`} />
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs font-bold text-cdc-muted">{t('detail.examQuestions')}
              <input type="number" min={1} max={50} value={form.mcqCount} onChange={(e) => setForm({ ...form, mcqCount: Math.min(50, Math.max(1, Number(e.target.value) || 1)) })} className={`${input} mt-1`} />
            </label>
            <label className="block text-xs font-bold text-cdc-muted">{t('detail.examDuration')}
              <input type="number" min={5} max={180} value={form.durationMinutes} onChange={(e) => setForm({ ...form, durationMinutes: Math.min(180, Math.max(5, Number(e.target.value) || 5)) })} className={`${input} mt-1`} />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm text-cdc-ink">
            <input type="checkbox" checked={form.includePracticalQuestion} onChange={(e) => setForm({ ...form, includePracticalQuestion: e.target.checked })} className="h-4 w-4" />
            {t('detail.examPractical')}
          </label>
          <label className="flex items-center gap-2 text-sm text-cdc-ink">
            <input type="checkbox" checked={form.showResultsToCandidate} onChange={(e) => setForm({ ...form, showResultsToCandidate: e.target.checked })} className="h-4 w-4" />
            {t('detail.examShowResults')}
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void create()} disabled={creating || form.title.trim().length < 3 || form.topic.trim().length < 3} className={primaryBtn}>
              <GraduationCap className="h-4 w-4" aria-hidden />{creating ? t('detail.examGenerating') : t('detail.examCreate')}
            </button>
            <button type="button" onClick={() => setShowForm(false)} disabled={creating} className={ghostBtn}>{t('detail.cancel')}</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setShowForm(true)} className={ghostBtn}><Plus className="h-4 w-4" aria-hidden />{t('detail.examNew')}</button>
      )}
      {exams.length === 0 ? <p className="text-sm text-cdc-muted">{t('detail.noExams')}</p> : exams.map((exam) => (
        <article key={exam.id} className={card}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-cdc-ink">{exam.title}</p>
              <p className="mt-1 text-xs text-cdc-muted">{t('detail.examMeta', { questions: exam._count.questions, minutes: exam.durationMinutes, taken: exam._count.submissions })}</p>
            </div>
            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold ${exam.status === 'ACTIVE' ? okBadge : 'border-cdc-border text-cdc-muted'}`}>
              {exam.status === 'ACTIVE' ? t('detail.examOpen') : t('detail.examClosed')}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => void copy(exam.candidateToken)} className={ghostBtn}><ClipboardCopy className="h-4 w-4" aria-hidden />{copied === exam.candidateToken ? t('detail.copied') : t('detail.copyLink')}</button>
            <button type="button" onClick={() => void run(() => updateTrainingExam(trainingId, exam.id, { status: exam.status === 'ACTIVE' ? 'CLOSED' : 'ACTIVE' }))} className={ghostBtn}>
              {exam.status === 'ACTIVE' ? <Lock className="h-4 w-4" aria-hidden /> : <Unlock className="h-4 w-4" aria-hidden />}
              {exam.status === 'ACTIVE' ? t('detail.examCloseAction') : t('detail.examOpenAction')}
            </button>
            <button type="button" onClick={() => void toggleResults(exam)} className={ghostBtn}>{detail?.id === exam.id ? t('detail.hideResults') : t('detail.showResults')}</button>
            {exam._count.submissions === 0 && (
              <button type="button" onClick={() => void run(async () => { await deleteTrainingExam(trainingId, exam.id); if (detail?.id === exam.id) setDetail(null); })} className={`${ghostBtn} text-red-600`}><Trash2 className="h-4 w-4" aria-hidden />{t('detail.delete')}</button>
            )}
          </div>
          {detail?.id === exam.id && (
            <div className="mt-4 space-y-3">
              {detail.submissions.length === 0 ? <p className="text-sm text-cdc-muted">{t('detail.noSubmissions')}</p> : (
                <div className="max-w-full overflow-x-auto rounded-xl border border-cdc-border">
                  <table className="min-w-full text-left text-xs">
                    <thead className="bg-cdc-bg text-cdc-muted">
                      <tr>
                        <th scope="col" className="px-3 py-2">{t('detail.student')}</th>
                        <th scope="col" className="px-3 py-2">{t('detail.score')}</th>
                        <th scope="col" className="px-3 py-2">{t('detail.integrity')}</th>
                        <th scope="col" className="px-3 py-2">{t('detail.finished')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.submissions.map((s) => (
                        <tr key={s.id} className="border-t border-cdc-border">
                          <td className="px-3 py-2"><span className="block font-semibold text-cdc-ink">{s.candidateName}</span><span className="text-cdc-muted">{s.candidateEmail}</span></td>
                          <td className="px-3 py-2 font-bold text-cdc-ink">{s.totalScore == null ? t('detail.inProgress') : `${Math.round(s.totalScore)}%`}</td>
                          <td className="px-3 py-2 text-cdc-muted">{s.integrityScore == null ? '-' : `${Math.round(s.integrityScore)}%`}</td>
                          <td className="px-3 py-2 text-cdc-muted">{s.completedAt ? new Date(s.completedAt).toLocaleString(i18n.language) : '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <details className="rounded-xl border border-cdc-border p-3">
                <summary className="cursor-pointer text-sm font-bold text-cdc-ink">{t('detail.previewQuestions', { count: detail.questions.length })}</summary>
                <ol className="mt-3 list-decimal space-y-3 pl-5 text-sm text-cdc-ink">
                  {detail.questions.map((q) => (
                    <li key={q.id}>
                      <p className="whitespace-pre-line">{q.question}</p>
                      {q.options && (
                        <ul className="mt-1 space-y-0.5 text-xs text-cdc-muted">
                          {Object.entries(q.options).map(([letter, text]) => (
                            <li key={letter} className={letter === q.correctAnswer ? 'font-bold text-emerald-700 dark:text-emerald-300' : ''}>{letter}. {text}</li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ol>
              </details>
            </div>
          )}
        </article>
      ))}
    </section>
  );
}

// ---------------- Video ----------------
function VideoTab({ training, onChanged }: { training: MyAssignedLiveTraining; onChanged: () => void }) {
  const { t } = useTranslation('trainer');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true); setFailed(null);
    try { await action(); onChanged(); } catch (error) { setFailed(errorMessage(error, t('error'))); } finally { setBusy(false); }
  };

  return (
    <section className="mt-6 space-y-3">
      <p className="text-sm text-cdc-muted">{t('detail.videoHelp')}</p>
      {training.trainerVideoUrl ? (
        <div className={card}>
          <video src={training.trainerVideoUrl} controls className="aspect-video w-full rounded-xl bg-black" />
          <button type="button" onClick={() => void run(() => deleteTrainerVideo(training.id))} disabled={busy} className={`${ghostBtn} mt-3 text-red-600`}><Trash2 className="h-4 w-4" aria-hidden />{t('detail.removeVideo')}</button>
        </div>
      ) : <p className="text-sm text-cdc-muted">{t('detail.noVideo')}</p>}
      <label className={`${primaryBtn} cursor-pointer`}>
        <Video className="h-4 w-4" aria-hidden />{busy ? t('detail.uploading') : t('detail.uploadVideo')}
        <input type="file" accept="video/mp4,video/webm,video/quicktime" className="hidden" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; if (file) void run(() => uploadTrainerVideo(training.id, file)); }} />
      </label>
      {failed && <p role="alert" className="text-sm text-red-600">{failed}</p>}
    </section>
  );
}

// ---------------- Page ----------------
function AssignedTrainingContent({ id }: { id: string }) {
  const { t, i18n } = useTranslation('trainer');
  const [training, setTraining] = useState<MyAssignedLiveTraining | null>(null);
  const [tab, setTab] = useState<Tab>('participants');
  const [state, setState] = useState<'loading' | 'ready' | 'forbidden' | 'failed'>('loading');

  const load = useCallback(async () => {
    try {
      setTraining(await getAssignedTraining(id));
      setState('ready');
    } catch (error: unknown) {
      const status = (error as { response?: { status?: number } })?.response?.status;
      setState(status === 403 || status === 404 ? 'forbidden' : 'failed');
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  if (state === 'loading') return <p role="status" className="p-6 text-sm text-cdc-muted">{t('loading')}</p>;
  if (state === 'forbidden') {
    return (
      <div className="m-6 rounded-card border border-amber-200 bg-amber-50 p-6 dark:border-amber-800 dark:bg-amber-950/40">
        <p className="text-sm text-amber-800 dark:text-amber-300">{t('detail.notFound')}</p>
        <Link href="/dashboard/trainer" className="mt-3 inline-block text-sm underline">{t('back')}</Link>
      </div>
    );
  }
  if (state === 'failed' || !training) {
    return (
      <div role="alert" className="m-6 rounded-card border border-red-200 bg-red-50 p-6 dark:border-red-800 dark:bg-red-950/40">
        <p className="text-sm text-red-700 dark:text-red-300">{t('error')}</p>
        <button type="button" onClick={() => void load()} className="mt-3 text-sm underline">{t('retry')}</button>
      </div>
    );
  }

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <Link href="/dashboard/trainer" className="inline-flex items-center gap-1.5 text-sm font-bold text-cdc-primary-ink"><ArrowLeft className="h-4 w-4" aria-hidden />{t('back')}</Link>
      <h1 className="mt-3 break-words font-heading text-3xl text-cdc-ink">{training.title}</h1>
      <p className="mt-1 flex items-center gap-1.5 text-sm text-cdc-muted">
        <Users className="h-4 w-4 shrink-0" aria-hidden />
        {new Date(training.scheduledAt).toLocaleString(i18n.language)}
      </p>

      <div className="mt-5 flex flex-wrap gap-2">
        <Link href={`/dashboard/live-classroom/${training.id}`} className={primaryBtn}><MonitorPlay className="h-4 w-4" aria-hidden />{t('detail.openClassroom')}</Link>
        {training.meetingUrl
          ? <a href={training.meetingUrl} target="_blank" rel="noopener noreferrer" className={ghostBtn}><Video className="h-4 w-4" aria-hidden />{t('detail.joinCall')}</a>
          : <span className="self-center text-xs text-cdc-muted">{t('detail.noCallLink')}</span>}
      </div>

      <div role="tablist" className="mt-6 flex gap-1 overflow-x-auto border-b border-cdc-border">
        {TABS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`-mb-px min-h-[44px] shrink-0 border-b-2 px-3 py-2 text-sm font-semibold ${tab === key ? 'border-cdc-primary text-cdc-primary-ink' : 'border-transparent text-cdc-muted hover:text-cdc-ink'}`}
          >
            {t(`detail.tabs.${key}`)}
          </button>
        ))}
      </div>

      {tab === 'participants' && <ParticipantsTab trainingId={training.id} onChanged={() => void load()} />}
      {tab === 'attendance' && <AttendanceTab trainingId={training.id} />}
      {tab === 'guides' && <GuidesTab trainingId={training.id} />}
      {tab === 'exam' && <ExamTab trainingId={training.id} />}
      {tab === 'video' && <VideoTab training={training} onChanged={() => void load()} />}
    </main>
  );
}

export default function AssignedTrainingPage({ id }: { id: string }) {
  const { t } = useTranslation('trainer');
  return (
    <ProtectedRoute>
      <div className="flex min-h-screen flex-col bg-cdc-bg text-cdc-ink">
        <Head><title>{`${t('title')} | CDC`}</title></Head>
        <SiteHeader />
        {id ? <AssignedTrainingContent id={id} /> : <p className="p-6 text-sm text-cdc-muted">{t('loading')}</p>}
      </div>
    </ProtectedRoute>
  );
}

export const getServerSideProps: GetServerSideProps = async ({ locale, params }) => ({
  props: { id: String(params?.id ?? ''), ...(await serverSideTranslations(locale ?? 'ka', ['common', 'trainer'])) },
});
