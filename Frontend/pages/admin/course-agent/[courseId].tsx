// /admin/course-agent/:courseId — manage one AI-led course: agent settings, 9-language description,
// curated knowledge sources, weekly knowledge versions (dry-run refresh, diff, publish / reject / rollback)
// and the run log. API: src/services/courseAgentService.ts -> Backend routes/admin/adminCourseAgent.ts.
import { useCallback, useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { Bot, RefreshCw } from 'lucide-react';
import AdminGuard from '../../../src/components/admin/AdminGuard';
import AdminLayout from '../../../src/components/admin/AdminLayout';
import { useCanSeeMoney } from '../../../src/components/admin/useCanSeeMoney';
import {
  AGENT_LOCALES, AdminAgentOverview, AdminKnowledgeItem, AdminKnowledgeVersion, LOCALE_NATIVE_NAMES, addKnowledgeSource, getAgentOverview,
  getKnowledgeVersion, publishKnowledgeVersion, refreshKnowledge, rejectKnowledgeVersion, removeKnowledgeSource, rollbackKnowledgeVersion, saveAgentConfig,
} from '../../../src/services/courseAgentService';

const STATUS_KA: Record<AdminKnowledgeVersion['status'], string> = {
  DRAFT: 'დრაფტი', PUBLISHED: 'გამოქვეყნებული', REJECTED: 'უარყოფილი', SUPERSEDED: 'ჩანაცვლებული', ROLLED_BACK: 'გაუქმებული',
};
const input = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm';
const btn = 'rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white border-none cursor-pointer disabled:opacity-50';
const btnLight = 'rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 cursor-pointer disabled:opacity-50';

const errorText = (err: unknown, fallback: string) => (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

function CourseAgentManager({ courseId }: { courseId: string }) {
  const canSeeMoney = useCanSeeMoney();
  const [data, setData] = useState<AdminAgentOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [topic, setTopic] = useState('');
  const [desc, setDesc] = useState<Record<string, string>>({});
  const [src, setSrc] = useState({ url: '', label: '', kind: 'PAGE' as 'RSS' | 'PAGE' });
  const [open, setOpen] = useState<{ id: string; items: AdminKnowledgeItem[] } | null>(null);

  const load = useCallback(async () => {
    try {
      const o = await getAgentOverview(courseId);
      setData(o);
      setTopic(o.config?.topic ?? '');
      setDesc((o.config?.descriptionByLocale as Record<string, string> | null) ?? {});
      setError(null);
    } catch (err) {
      setError(errorText(err, 'მონაცემები ვერ ჩაიტვირთა.'));
    }
  }, [courseId]);

  useEffect(() => { load(); }, [load]);

  const act = async (key: string, fn: () => Promise<unknown>, ok: string | ((result: unknown) => string)) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const result = await fn();
      setNotice(typeof ok === 'function' ? ok(result) : ok);
      await load();
    } catch (err) {
      setError(errorText(err, 'ოპერაცია ვერ შესრულდა.'));
    } finally {
      setBusy(null);
    }
  };

  const cfg = data?.config;
  const saveConfig = (patch: Record<string, unknown>) => act('config', () => saveAgentConfig(courseId, { topic, ...patch }), 'შენახულია.');

  return (
    <>
      <Head><title>AI კურსის აგენტი | ადმინი</title></Head>
      <div className="sm:p-6 max-w-5xl mx-auto space-y-8">
        <div>
          <Link href="/admin/course-agent" className="text-xs font-semibold text-gray-500 no-underline">← კურსების სია</Link>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2 mt-1"><Bot className="w-6 h-6 text-indigo-600" /> AI კურსის აგენტი</h1>
        </div>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        {notice && <p className="text-sm text-emerald-700">{notice}</p>}
        {!data && !error && <p className="text-sm text-gray-400">იტვირთება…</p>}

        {data && (
          <>
            <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-gray-900">პარამეტრები</h2>
              <label className="block text-sm font-semibold text-gray-700">კურსის თემა (ცოდნის განახლებისთვის)
                <textarea className={input} rows={3} value={topic} onChange={(e) => setTopic(e.target.value)} />
              </label>
              {cfg && (
                <div className="grid gap-3 sm:grid-cols-2 text-sm">
                  <label className="flex items-center gap-2"><input type="checkbox" checked={cfg.autoUpdateEnabled} onChange={(e) => saveConfig({ autoUpdateEnabled: e.target.checked })} /> ავტომატური 7-დღიანი განახლება</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={cfg.autoPublish} onChange={(e) => saveConfig({ autoPublish: e.target.checked })} /> ავტომატური გამოქვეყნება (დრაფტის გარეშე)</label>
                  <label className="font-semibold text-gray-700">განახლების ინტერვალი (დღე)
                    <input className={input} type="number" min={1} max={30} defaultValue={cfg.updateIntervalDays} onBlur={(e) => saveConfig({ updateIntervalDays: Number(e.target.value) })} />
                  </label>
                  <label className="font-semibold text-gray-700">ვალიდაციის ზღვარი (0.1–1)
                    <input className={input} type="number" step="0.05" min={0.1} max={1} defaultValue={cfg.minValidRatio} onBlur={(e) => saveConfig({ minValidRatio: Number(e.target.value) })} />
                  </label>
                  {canSeeMoney && (
                    <label className="font-semibold text-gray-700">ხარჯის ლიმიტი ერთ გაშვებაზე (USD)
                      <input className={input} type="number" step="0.05" min={0.05} max={20} defaultValue={cfg.maxCostUsdPerRun} onBlur={(e) => saveConfig({ maxCostUsdPerRun: Number(e.target.value) })} />
                    </label>
                  )}
                  <label className="font-semibold text-gray-700">MentorCourse ID (გაკვეთილების სტრუქტურა)
                    <input className={input} defaultValue={cfg.mentorCourseId ?? ''} onBlur={(e) => saveConfig({ mentorCourseId: e.target.value.trim() || null })} />
                  </label>
                </div>
              )}
              {!cfg && <p className="text-sm text-gray-500">ამ კურსს აგენტი ჯერ არ აქვს. შეავსეთ თემა და ჩართეთ.</p>}
              <button type="button" className={btn} disabled={busy === 'config' || topic.trim().length < 10} onClick={() => saveConfig({})}>{cfg ? 'შენახვა' : 'აგენტის ჩართვა'}</button>
            </section>

            {cfg && (
              <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
                <h2 className="text-lg font-semibold text-gray-900">კურსის აღწერა 9 ენაზე</h2>
                <p className="text-xs text-gray-500">ტექსტში უნდა ეწეროს: კურსს უძღვება AI მასწავლებელი, ცოდნა ყოველ 7 დღეში ახლდება, სწავლა შესაძლებელია ნებისმიერ ენაზე.</p>
                {AGENT_LOCALES.map((code) => (
                  <label key={code} className="block text-sm font-semibold text-gray-700">{LOCALE_NATIVE_NAMES[code]} ({code})
                    <textarea className={input} rows={4} value={desc[code] ?? ''} onChange={(e) => setDesc({ ...desc, [code]: e.target.value })} />
                  </label>
                ))}
                <button type="button" className={btn} disabled={busy === 'config'} onClick={() => saveConfig({ descriptionByLocale: Object.fromEntries(Object.entries(desc).filter(([, v]) => v.trim())) })}>აღწერების შენახვა</button>
              </section>
            )}

            {cfg && (
              <>
                <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
                  <h2 className="text-lg font-semibold text-gray-900">ცოდნის წყაროები (კურირებული ბმულები)</h2>
                  <ul className="divide-y divide-gray-100 text-sm">
                    {data.sources.map((s) => (
                      <li key={s.id} className="flex items-center justify-between gap-3 py-2">
                        <span className="min-w-0">
                          <span className="font-semibold">{s.label}</span> <span className="text-xs text-gray-500">{s.kind}</span>
                          <span className="block truncate text-xs text-gray-500">{s.url}</span>
                          {s.lastError && <span className="block text-xs text-red-600">შეცდომა: {s.lastError}</span>}
                        </span>
                        <button type="button" className={btnLight} onClick={() => act('src', () => removeKnowledgeSource(courseId, s.id), 'წყარო წაიშალა.')}>წაშლა</button>
                      </li>
                    ))}
                    {data.sources.length === 0 && <li className="py-2 text-gray-500">წყაროები ჯერ არ არის დამატებული. წყაროების გარეშე აგენტი მხოლოდ ზოგად ცოდნას შექმნის (ქეისების გარეშე).</li>}
                  </ul>
                  <div className="grid gap-2 sm:grid-cols-[2fr_1fr_100px_auto]">
                    <input className={input} placeholder="https://..." value={src.url} onChange={(e) => setSrc({ ...src, url: e.target.value })} />
                    <input className={input} placeholder="სახელი" value={src.label} onChange={(e) => setSrc({ ...src, label: e.target.value })} />
                    <select className={input} value={src.kind} onChange={(e) => setSrc({ ...src, kind: e.target.value as 'RSS' | 'PAGE' })}><option value="PAGE">PAGE</option><option value="RSS">RSS</option></select>
                    <button type="button" className={btn} disabled={!src.url || src.label.length < 2 || busy === 'src'} onClick={() => act('src', async () => { await addKnowledgeSource(courseId, src); setSrc({ url: '', label: '', kind: 'PAGE' }); }, 'წყარო დაემატა.')}>დამატება</button>
                  </div>
                </section>

                <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-lg font-semibold text-gray-900">ცოდნის ვერსიები</h2>
                    <button type="button" className={`${btn} inline-flex items-center gap-2`} disabled={busy === 'refresh'} onClick={() => act('refresh', async () => { const r = await refreshKnowledge(courseId); if (r.status === 'FAILED') throw new Error(r.reason); return r; }, (r) => ((r as { status?: string }).status === 'CREATED' ? 'ახალი დრაფტი შეიქმნა. გადაამოწმეთ და გამოაქვეყნეთ.' : (r as { reason?: string }).reason ?? 'შემოწმება გამოტოვებულია.'))}>
                      <RefreshCw className={`w-4 h-4 ${busy === 'refresh' ? 'animate-spin' : ''}`} /> ბაზრის ტრენდებით განახლების შემოწმება (დრაფტი)
                    </button>
                  </div>
                  <p className="text-xs text-gray-500">ბოლო განხილვა: {cfg.lastReviewedAt ? new Date(cfg.lastReviewedAt).toLocaleDateString('ka') : '—'} · განხილვის ვადა: {cfg.nextReviewDueAt ? new Date(cfg.nextReviewDueAt).toLocaleDateString('ka') : '—'}{cfg.officialSourcesOnly ? ' · მხოლოდ ოფიციალური წყაროები' : ''} · <Link href="/admin/course-updates" className="text-indigo-600">მომლოდინე განახლებები</Link><br />შემდეგი ავტომატური განახლება: {cfg.nextKnowledgeUpdateAt ? new Date(cfg.nextKnowledgeUpdateAt).toLocaleString('ka') : '—'}</p>
                  <ul className="space-y-3">
                    {data.versions.map((v) => (
                      <li key={v.id} className="rounded-lg border border-gray-200 p-3 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold">ვერსია {v.version} · {STATUS_KA[v.status]} · {v._count.items} ელემენტი{canSeeMoney ? ` · $${v.costUsd.toFixed(2)}` : ''}</span>
                          <span className="flex gap-2">
                            <button type="button" className={btnLight} onClick={async () => setOpen(open?.id === v.id ? null : await getKnowledgeVersion(v.id))}>ნახვა</button>
                            {v.status === 'DRAFT' && <button type="button" className={btnLight} onClick={() => act(v.id, () => publishKnowledgeVersion(v.id), 'გამოქვეყნდა.')}>გამოქვეყნება</button>}
                            {v.status === 'DRAFT' && <button type="button" className={btnLight} onClick={() => { const reason = window.prompt('უარყოფის მიზეზი'); if (reason && reason.length >= 3) act(v.id, () => rejectKnowledgeVersion(v.id, reason), 'უარყოფილია.'); }}>უარყოფა</button>}
                            {(v.status === 'SUPERSEDED' || v.status === 'ROLLED_BACK') && <button type="button" className={btnLight} onClick={() => act(v.id, () => rollbackKnowledgeVersion(v.id), 'ვერსია აღდგა.')}>აღდგენა</button>}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-gray-500">{new Date(v.createdAt).toLocaleString('ka')} · {v.generatedBy} · {v.summary}</p>
                        {v.rejectedReason && <p className="text-xs text-red-600">{v.rejectedReason}</p>}
                        {v.validationReport && (
                          <p className="text-xs text-gray-500">ვალიდაცია: {v.validationReport.kept}/{v.validationReport.total} გავიდა; მოცილებული: {v.validationReport.dropped.map((d) => `${d.stableKey} (${d.reason})`).join(', ') || '—'}</p>
                        )}
                        {open?.id === v.id && (
                          <ul className="mt-2 max-h-72 overflow-y-auto space-y-1 text-xs">
                            {open.items.map((i) => <li key={i.id}><b>[{i.kind}] {i.payload.title}</b>: {i.payload.summary}{i.sourceUrl ? ` (${i.sourceUrl})` : ''}{i.verified ? '' : ' · არაგადამოწმებული'}</li>)}
                          </ul>
                        )}
                      </li>
                    ))}
                    {data.versions.length === 0 && <li className="text-sm text-gray-500">ვერსიები ჯერ არ არის.</li>}
                  </ul>
                </section>

                <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
                  <h2 className="text-lg font-semibold text-gray-900">გაშვებების ჟურნალი</h2>
                  <table className="w-full text-xs">
                    <thead><tr className="text-left text-gray-500"><th>დრო</th><th>ტრიგერი</th><th>სტატუსი</th>{canSeeMoney && <th>ხარჯი</th>}<th>შეცდომა</th></tr></thead>
                    <tbody>
                      {data.runs.map((r) => (
                        <tr key={r.id} className="border-t border-gray-100"><td>{new Date(r.startedAt).toLocaleString('ka')}</td><td>{r.trigger}</td><td>{r.status}</td>{canSeeMoney && <td>${r.costUsd.toFixed(2)}</td>}<td className="text-red-600">{r.error ?? ''}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}

export default function AdminCourseAgentPage() {
  const router = useRouter();
  const courseId = typeof router.query.courseId === 'string' ? router.query.courseId : null;
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout responsive>{courseId && <CourseAgentManager courseId={courseId} />}</AdminLayout>
    </AdminGuard>
  );
}
