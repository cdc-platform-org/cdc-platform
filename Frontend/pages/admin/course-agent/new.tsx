// /admin/course-agent/new - "create a new ready-made course with the agent": topic, VERIFIED knowledge folders / documents
// from the knowledge centre (/admin/aia/knowledge), price (99 GEL by default) and payment type. The agent builds the course
// in the background as a DRAFT; the list (/admin/course-agent) shows its progress and the one-click Publish button.
// API: src/services/readyCourseService.ts -> Backend routes/admin/adminReadyCourses.ts.
import { useEffect, useMemo, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { ArrowLeft, Bot, FolderOpen, ShieldCheck } from 'lucide-react';
import AdminGuard from '../../../src/components/admin/AdminGuard';
import AdminLayout from '../../../src/components/admin/AdminLayout';
import {
  apiError, createReadyCourse, DEFAULT_READY_COURSE_PRICE_GEL, getKnowledgeSources, type BillingType, type KnowledgeSources,
} from '../../../src/services/readyCourseService';

// Two languages only: the catalog stores Georgian and English text (Course.title / titleEn), see Backend readyCourseAgent/localize.ts.
const LOCALES: [string, string][] = [['ka', 'ქართული'], ['en', 'English']];
const input = 'mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm';

function NewReadyCourse() {
  const router = useRouter();
  const [sources, setSources] = useState<KnowledgeSources | null>(null);
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [category, setCategory] = useState('AI კურსები');
  const [audience, setAudience] = useState('');
  const [folderIds, setFolderIds] = useState<string[]>([]);
  const [sourceKeys, setSourceKeys] = useState<string[]>([]);
  const [priceGel, setPriceGel] = useState(DEFAULT_READY_COURSE_PRICE_GEL);
  const [billingType, setBillingType] = useState<BillingType>('ONE_TIME');
  const [lessonCount, setLessonCount] = useState(12);
  const [teachingLocales, setTeachingLocales] = useState<string[]>(['ka']);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getKnowledgeSources().then(setSources).catch(() => setError('ცოდნის ცენტრი ვერ ჩაიტვირთა.'));
  }, []);

  const verifiedDocs = useMemo(() => (sources?.documents ?? []).filter((d) => d.verified), [sources]);
  const pendingCount = (sources?.documents.length ?? 0) - verifiedDocs.length;
  const pickedCount = useMemo(() => verifiedDocs.filter((d) => sourceKeys.includes(d.key) || (d.folderId && folderIds.includes(d.folderId))).length, [verifiedDocs, sourceKeys, folderIds]);
  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await createReadyCourse({ title, topic, category, audience: audience || undefined, folderIds, sourceKeys, priceGel, billingType, lessonCount, teachingLocales });
      void router.push('/admin/course-agent');
    } catch (err) {
      setError(apiError(err, 'კურსი ვერ შეიქმნა.').message);
      setBusy(false);
    }
  };

  return (
    <>
      <Head><title>ახალი მზა კურსი | ადმინი</title></Head>
      <form onSubmit={submit} className="sm:p-6 max-w-3xl mx-auto space-y-6">
        <Link href="/admin/course-agent" className="inline-flex items-center gap-1 text-sm text-gray-500 no-underline"><ArrowLeft className="h-4 w-4" /> მზა კურსების აგენტი</Link>
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><Bot className="w-6 h-6 text-indigo-600" /> ახალი მზა კურსი აგენტით</h1>
          <p className="text-sm text-gray-500 mt-1">აგენტი კურსს ააწყობს მხოლოდ არჩეული ვერიფიცირებული მასალიდან: მოდულები, გაკვეთილები, ნაბიჯ-ნაბიჯ პრაქტიკა, ქვიზები და სტუდიის ბმულები. ავტომატურად ებმის პლატფორმის AI გამოცდა (ფოკუს-დაცვით) და QR სერტიფიკატი. კურსი იქმნება მონახაზად (DRAFT) და სიიდან ერთი ღილაკით ქვეყნდება.</p>
        </div>

        <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
          <label className="block text-sm font-medium text-gray-700">კურსის სახელი
            <input required minLength={3} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={input} />
          </label>
          <label className="block text-sm font-medium text-gray-700">თემა და მიზანი (რას ისწავლის სტუდენტი)
            <textarea required minLength={10} maxLength={4000} rows={4} value={topic} onChange={(e) => setTopic(e.target.value)} className={input} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium text-gray-700">კატეგორია
              <input required minLength={2} maxLength={80} value={category} onChange={(e) => setCategory(e.target.value)} className={input} />
            </label>
            <label className="block text-sm font-medium text-gray-700">ვისთვისაა (არასავალდებულო)
              <input maxLength={1000} value={audience} onChange={(e) => setAudience(e.target.value)} className={input} />
            </label>
            <label className="block text-sm font-medium text-gray-700">გაკვეთილების რაოდენობა
              <input type="number" min={4} max={40} value={lessonCount} onChange={(e) => setLessonCount(Number(e.target.value))} className={input} />
            </label>
            <fieldset className="text-sm font-medium text-gray-700">
              <legend>სწავლების ენები</legend>
              <div className="mt-1 flex flex-wrap gap-2">
                {LOCALES.map(([code, name]) => {
                  const on = teachingLocales.includes(code);
                  return (
                    <label key={code} className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 ${on ? 'border-indigo-500 bg-indigo-50 text-indigo-800' : 'border-gray-300 bg-white text-gray-600'}`}>
                      <input type="checkbox" checked={on} onChange={() => setTeachingLocales((cur) => (on ? (cur.length > 1 ? cur.filter((c) => c !== code) : cur) : [...cur, code]))} />
                      {name}{on && teachingLocales[0] === code && teachingLocales.length > 1 ? ' (ძირითადი)' : ''}
                    </label>
                  );
                })}
              </div>
              <p className="mt-1 text-xs font-normal text-gray-500">მინიმუმ ერთი. პირველად მონიშნულ ენაზე აგენტი კურსს აწყობს, მეორე ენაზე სათაურებს, აღწერას და დავალებებს თარგმნის. მოსწავლე ენას კურსის გახსნამდეც და გაკვეთილზეც ირჩევს.</p>
            </fieldset>
          </div>
        </section>

        <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
          <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900"><ShieldCheck className="h-4 w-4 text-emerald-600" /> ვერიფიცირებული ცოდნა</h2>
          <p className="text-xs text-gray-500">მხოლოდ დადასტურებული (გამოქვეყნებული) და საჯარო მასალა ჩანს და გამოიყენება: კურსის სახელი, აღწერა და გაკვეთილების სათაურები კატალოგში ყველასთვის ჩანს.{pendingCount > 0 ? ` ${pendingCount} დოკუმენტი მოლოდინშია, სანაგვეშია ან შიდაა და კურსში არ მოხვდება.` : ''} მასალის მართვა: <Link href="/admin/aia/knowledge" className="text-indigo-700">ცოდნის ცენტრი</Link>.</p>
          {!sources && !error && <p className="text-sm text-gray-400">იტვირთება…</p>}
          {sources && (
            <>
              <div>
                <p className="mb-1 text-xs font-semibold text-gray-600">საქაღალდეები (ქვესაქაღალდეებიც ითვლება)</p>
                <div className="flex flex-wrap gap-2">
                  {sources.folders.filter((f) => f.verifiedCount > 0).map((f) => (
                    <label key={f.id} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs ${folderIds.includes(f.id) ? 'border-indigo-600 bg-indigo-50 text-indigo-800' : 'border-gray-300 text-gray-700'}`}>
                      <input type="checkbox" className="sr-only" checked={folderIds.includes(f.id)} onChange={() => toggle(folderIds, setFolderIds, f.id)} />
                      <FolderOpen className="h-3.5 w-3.5" /> {f.nameKa} ({f.verifiedCount})
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1 text-xs font-semibold text-gray-600">ან ცალკეული დოკუმენტები</p>
                <div className="max-h-64 overflow-y-auto rounded-lg border border-gray-100">
                  {verifiedDocs.map((d) => (
                    <label key={d.key} className="flex cursor-pointer items-center gap-2 border-b border-gray-100 px-3 py-1.5 text-xs text-gray-700 last:border-0">
                      <input type="checkbox" checked={sourceKeys.includes(d.key) || (!!d.folderId && folderIds.includes(d.folderId))} disabled={!!d.folderId && folderIds.includes(d.folderId)} onChange={() => toggle(sourceKeys, setSourceKeys, d.key)} />
                      {d.title}
                    </label>
                  ))}
                </div>
              </div>
              <p className="text-xs font-semibold text-gray-700">არჩეულია: {pickedCount} დოკუმენტი</p>
            </>
          )}
        </section>

        <section className="grid gap-3 rounded-xl border border-gray-200 bg-white p-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-gray-700">ფასი (₾)
            <input type="number" min={1} max={5000} step="0.01" value={priceGel} onChange={(e) => setPriceGel(Number(e.target.value))} className={input} />
          </label>
          <fieldset className="text-sm font-medium text-gray-700">გადახდის ტიპი
            <div className="mt-2 flex gap-4 font-normal">
              <label className="inline-flex items-center gap-1.5"><input type="radio" checked={billingType === 'ONE_TIME'} onChange={() => setBillingType('ONE_TIME')} /> ერთჯერადი</label>
              <label className="inline-flex items-center gap-1.5"><input type="radio" checked={billingType === 'MONTHLY'} onChange={() => setBillingType('MONTHLY')} /> ყოველთვიური</label>
            </div>
            {billingType === 'MONTHLY' && <p className="mt-1 text-xs font-normal text-amber-700">ყოველთვიური კურსი აიწყობა, მაგრამ გამოქვეყნდება მხოლოდ მას შემდეგ, რაც პლატფორმაზე 30-დღიანი განახლების გადახდა ჩაირთვება.</p>}
          </fieldset>
        </section>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <button type="submit" disabled={busy || pickedCount === 0} className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? 'იქმნება…' : 'კურსის აწყობა'}
        </button>
      </form>
    </>
  );
}

export default function AdminNewReadyCoursePage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout responsive>
        <NewReadyCourse />
      </AdminLayout>
    </AdminGuard>
  );
}
