// /admin/course-updates - "Pending Course Updates": the proposals the course agent wrote (always DRAFT) that wait for an admin's decision, and the courses whose
// 30-day review is due. The admin opens a proposal to see Before / After with sources, may edit the text, then confirms (publish) or rejects it; a one-click
// "check for market trends" starts a new proposal. Review: components/admin/courseUpdates/ReviewPanel.tsx. API: services/courseAgentService.ts.
import { useCallback, useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import ReviewPanel from '../../src/components/admin/courseUpdates/ReviewPanel';
import { DueReview, PendingUpdate, getPendingUpdates, refreshKnowledge } from '../../src/services/courseAgentService';

const btn = 'inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white border-none cursor-pointer disabled:opacity-50';
const btnLight = 'rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 cursor-pointer disabled:opacity-50';
const when = (iso: string) => new Date(iso).toLocaleDateString('ka');
const errorText = (err: unknown, fallback: string) => (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

function CourseUpdates() {
  const [pending, setPending] = useState<PendingUpdate[] | null>(null);
  const [due, setDue] = useState<DueReview[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await getPendingUpdates();
      setPending(r.pending);
      setDue(r.due);
      setError(null);
    } catch (err) {
      setError(errorText(err, 'მონაცემები ვერ ჩაიტვირთა.'));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function check(courseId: string) {
    setBusy(courseId);
    setNotice(null);
    setError(null);
    try {
      const r = await refreshKnowledge(courseId);
      setNotice(r.status === 'CREATED' ? 'ახალი შეთავაზება მზადაა (DRAFT) და განსახილველ სიაშია.' : r.reason ?? 'შემოწმება გამოტოვებულია.');
      await load();
    } catch (err) {
      setError(errorText(err, 'შემოწმება ვერ შესრულდა.'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Head><title>მომლოდინე კურსის განახლებები | ადმინი</title></Head>
      <div className="mx-auto max-w-5xl space-y-8 sm:p-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">მომლოდინე კურსის განახლებები</h1>
          <p className="mt-1 text-sm text-gray-500">აგენტი ოფიციალური წყაროებიდან ბოლო დღეების სიახლეებს ამზადებს მხოლოდ DRAFT-ად. მოქმედი კურსი არ იცვლება, სანამ თქვენ არ დაადასტურებთ.</p>
        </div>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        {notice && <p className="text-sm text-emerald-700">{notice}</p>}

        {due.length > 0 && (
          <section className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-5">
            <h2 className="text-lg font-semibold text-gray-900">განხილვის ვადა დადგა</h2>
            <ul className="divide-y divide-amber-100 text-sm">
              {due.map((d) => (
                <li key={d.courseId} className="flex flex-wrap items-center justify-between gap-3 py-2">
                  <span><Link href={`/admin/course-agent/${d.courseId}`} className="font-semibold text-gray-900 no-underline hover:underline">{d.courseTitle}</Link> <span className="text-xs text-gray-500">ვადა: {when(d.nextReviewDueAt)}</span></span>
                  <button type="button" className={btn} disabled={busy === d.courseId} onClick={() => void check(d.courseId)}>
                    <RefreshCw className={`h-4 w-4 ${busy === d.courseId ? 'animate-spin' : ''}`} /> ბაზრის ტრენდებით განახლების შემოწმება
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
          <h2 className="text-lg font-semibold text-gray-900">განსახილველი შეთავაზებები</h2>
          {pending === null && !error && <p className="text-sm text-gray-400">იტვირთება…</p>}
          {pending?.length === 0 && <p className="text-sm text-gray-500">განსახილველი შეთავაზება ამჟამად არ არის.</p>}
          <ul className="space-y-3">
            {pending?.map((p) => (
              <li key={p.versionId} className="rounded-lg border border-gray-200 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>
                    <Link href={`/admin/course-agent/${p.courseId}`} className="font-semibold text-gray-900 no-underline hover:underline">{p.courseTitle}</Link>
                    <span className="ml-2 text-xs text-gray-500">ვერსია {p.version} · {when(p.createdAt)} · {p.generatedBy}</span>
                    {p.overdue && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">განხილვის ვადა გავიდა</span>}
                  </span>
                  <span className="flex items-center gap-3 text-xs">
                    <span className="text-emerald-700">+{p.counts.added} ახალი</span>
                    <span className="text-amber-700">~{p.counts.updated} შეცვლილი</span>
                    <span className="text-red-700">−{p.counts.expired} ვადაგასული</span>
                    <button type="button" className={btnLight} onClick={() => setOpen(open === p.versionId ? null : p.versionId)}>{open === p.versionId ? 'დახურვა' : 'განხილვა'}</button>
                  </span>
                </div>
                {open === p.versionId && <ReviewPanel versionId={p.versionId} onDecided={() => { setOpen(null); setNotice('გადაწყვეტილება შენახულია.'); void load(); }} />}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

export default function AdminCourseUpdatesPage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout responsive><CourseUpdates /></AdminLayout>
    </AdminGuard>
  );
}
