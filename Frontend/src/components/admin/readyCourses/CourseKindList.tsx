// /admin/course-agent list: ready-made AI courses and live courses in two separate tabs (never mixed), with one-click
// publish, rebuild of a failed build, "update with new knowledge", lesson lengths (old fixed 35:00 -> real lengths) and moving a
// mis-filed course to the other list.
// API: services/readyCourseService.ts -> Backend routes/admin/adminReadyCourses.ts.
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeftRight, Bot, CheckCircle2, Clock, Image as ImageIcon, Loader2, RefreshCw, Rocket, Settings2, TriangleAlert, Undo2 } from 'lucide-react';
import {
  apiError, listCoursesByKind, publishReadyCourse, rebuildReadyCourse, setCourseDeliveryMode, unpublishReadyCourse,
  type AdminKindCourse, type CourseKind,
} from '../../../services/readyCourseService';
import UpdatePanel from './UpdatePanel';
import CourseImagesPanel from './CourseImagesPanel';
import DurationRecomputePanel from './DurationRecomputePanel';

const BLOCKER_TEXT: Record<string, string> = {
  MONTHLY_NOT_AVAILABLE: 'ყოველთვიური გადახდა ჯერ არ იყიდება (30-დღიანი განახლების გადახდა ცალკე ეტაპია). აირჩიე ერთჯერადი ან დაელოდე.',
  BUILD_NOT_READY: 'კურსი ჯერ იწყობა.',
  NO_LESSONS: 'კურსს გაკვეთილები არ აქვს.',
  LESSONS_NOT_LINKED: 'AI მასწავლებლის ყველა გაკვეთილი კატალოგის გაკვეთილს არ ებმის.',
  NO_EXAM: 'გამოცდა არ არის მიბმული.',
  NO_PRICE: 'ფასი არ არის მითითებული.',
  HAS_STUDENTS: 'კურსს უკვე ჰყავს სტუდენტები: თავიდან აწყობა მათ პროგრესს წაშლიდა. გამოიყენე „განახლება ახალი ცოდნით“.',
  BUILD_RUNNING: 'კურსი ჯერ კიდევ იწყობა.',
};

const gel = (tetri: number) => `${(tetri / 100).toLocaleString('ka-GE', { maximumFractionDigits: 2 })} ₾`;

export default function CourseKindList({ kind }: { kind: CourseKind }) {
  const [courses, setCourses] = useState<AdminKindCourse[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<Record<string, string>>({});
  const [openUpdate, setOpenUpdate] = useState<string | null>(null);
  const [openImages, setOpenImages] = useState<string | null>(null);
  const [openDurations, setOpenDurations] = useState<string | null>(null);

  const load = useCallback(() => {
    listCoursesByKind(kind).then(setCourses).catch(() => setError('კურსები ვერ ჩაიტვირთა.'));
  }, [kind]);
  useEffect(() => {
    setCourses(null);
    load();
  }, [load]);
  // A build runs in the background: refresh while any course is still being built.
  useEffect(() => {
    if (!courses?.some((c) => c.buildStatus === 'BUILDING')) return;
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [courses, load]);

  const act = async (id: string, fn: () => Promise<void>, fallback: string) => {
    setBusyId(id);
    setRowError((e) => ({ ...e, [id]: '' }));
    try {
      await fn();
      load();
    } catch (err) {
      const { message, code } = apiError(err, fallback);
      setRowError((e) => ({ ...e, [id]: (code && BLOCKER_TEXT[code]) || message }));
    } finally {
      setBusyId(null);
    }
  };

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!courses) return <p className="text-sm text-gray-400">იტვირთება…</p>;
  if (courses.length === 0) return <p className="text-sm text-gray-500">{kind === 'AI_READY_MADE' ? 'მზა AI კურსი ჯერ არ არის.' : 'ლაივ კურსი არ არის.'}</p>;

  return (
    <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white">
      {courses.map((c) => (
        <li key={c.id} className="px-4 py-3 text-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold text-gray-900">{c.title}</p>
              <p className="mt-0.5 text-xs text-gray-500">
                {c.category} · {gel(c.originalPrice)} {c.billingType === 'MONTHLY' ? '/ თვე' : '(ერთჯერადი)'} · მოდული: {c.moduleCount} · სტუდენტი: {c.enrolledCount}
                {c.knowledgeVersion ? ` · ვერსია ${c.knowledgeVersion}` : ''}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                <span className={`rounded px-2 py-0.5 ${c.status === 'PUBLISHED' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{c.status === 'PUBLISHED' ? 'გამოქვეყნებული' : c.status === 'ARCHIVED' ? 'არქივი' : 'მონახაზი (DRAFT)'}</span>
                {c.agentBuilt && <span className="rounded bg-violet-50 px-2 py-0.5 text-violet-700">აგენტმა ააწყო</span>}
                {c.buildStatus === 'BUILDING' && (
                  <span className="inline-flex items-center gap-1 text-indigo-700"><Loader2 className="h-3 w-3 animate-spin" /> იწყობა{c.buildProgress?.total ? ` (${c.buildProgress.done ?? 0}/${c.buildProgress.total})` : ''}…</span>
                )}
                {c.buildStatus === 'FAILED' && <span className="inline-flex items-center gap-1 text-red-600"><TriangleAlert className="h-3 w-3" /> აწყობა ვერ მოხერხდა</span>}
                {c.openUpdateVersionId && <Link href={`/admin/course-agent/${c.id}`} className="text-indigo-700 no-underline">განახლება გადასამოწმებელია</Link>}
              </div>
              {c.buildStatus === 'FAILED' && c.buildError && <p className="mt-1 text-xs text-red-600">{c.buildError}</p>}
              {rowError[c.id] && <p className="mt-1 text-xs text-red-600">{rowError[c.id]}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {kind === 'AI_READY_MADE' && c.status !== 'PUBLISHED' && c.buildStatus !== 'BUILDING' && (
                <button type="button" disabled={busyId === c.id} onClick={() => act(c.id, () => publishReadyCourse(c.id), 'გამოქვეყნება ვერ მოხერხდა.')} className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 font-semibold text-white disabled:opacity-50">
                  <Rocket className="h-3.5 w-3.5" /> გამოქვეყნება
                </button>
              )}
              {kind === 'AI_READY_MADE' && c.status === 'PUBLISHED' && (
                <button type="button" disabled={busyId === c.id} onClick={() => act(c.id, () => unpublishReadyCourse(c.id), 'ვერ მოიხსნა.')} className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-3 py-1.5 text-gray-700 disabled:opacity-50">
                  <Undo2 className="h-3.5 w-3.5" /> გაყიდვიდან მოხსნა
                </button>
              )}
              {c.agentBuilt && c.buildStatus === 'FAILED' && c.status !== 'PUBLISHED' && (
                <button type="button" disabled={busyId === c.id} onClick={() => act(c.id, () => rebuildReadyCourse(c.id), 'აწყობა ვერ დაიწყო.')} className="inline-flex items-center gap-1 rounded-md border border-indigo-300 px-3 py-1.5 text-indigo-700 disabled:opacity-50">
                  <RefreshCw className="h-3.5 w-3.5" /> თავიდან აწყობა
                </button>
              )}
              {c.agentBuilt && c.buildStatus === 'READY' && (
                <button type="button" onClick={() => setOpenUpdate(openUpdate === c.id ? null : c.id)} className="inline-flex items-center gap-1 rounded-md border border-indigo-300 px-3 py-1.5 text-indigo-700">
                  <CheckCircle2 className="h-3.5 w-3.5" /> განახლება ახალი ცოდნით
                </button>
              )}
              {c.agentBuilt && c.buildStatus === 'READY' && (
                <button type="button" aria-expanded={openDurations === c.id} onClick={() => setOpenDurations(openDurations === c.id ? null : c.id)} className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-3 py-1.5 text-gray-700">
                  <Clock className="h-3.5 w-3.5" /> ხანგრძლივობები
                </button>
              )}
              <button type="button" aria-expanded={openImages === c.id} onClick={() => setOpenImages(openImages === c.id ? null : c.id)} className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-3 py-1.5 text-gray-700">
                <ImageIcon className="h-3.5 w-3.5" /> სურათები
              </button>
              <Link href={`/admin/course-agent/${c.id}`} className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-3 py-1.5 text-gray-700 no-underline">
                {kind === 'AI_READY_MADE' ? <Bot className="h-3.5 w-3.5" /> : <Settings2 className="h-3.5 w-3.5" />} AI მასწავლებელი და ვერსიები
              </Link>
              <button
                type="button"
                disabled={busyId === c.id}
                title={kind === 'AI_READY_MADE' ? 'ეს კურსი ინსტრუქტორით ტარდება' : 'ეს კურსი AI მასწავლებლით, საკუთარ ტემპში ისწავლება'}
                onClick={() => act(c.id, () => setCourseDeliveryMode(c.id, kind === 'AI_READY_MADE' ? 'LIVE_WORKSHOP' : 'AI_AGENT_COURSE'), 'გადატანა ვერ მოხერხდა.')}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-gray-500 hover:text-gray-800 disabled:opacity-50"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" /> {kind === 'AI_READY_MADE' ? 'ლაივ კურსებში' : 'მზა AI კურსებში'}
              </button>
            </div>
          </div>
          {openUpdate === c.id && <UpdatePanel courseId={c.id} onDone={load} />}
          {openImages === c.id && <CourseImagesPanel courseId={c.id} />}
          {openDurations === c.id && <DurationRecomputePanel courseId={c.id} />}
        </li>
      ))}
    </ul>
  );
}
