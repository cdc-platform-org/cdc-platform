// /admin/video-tutorials — the video tutorial agent: pick an AI tool or store product, edit the drafted KA + EN scripts,
// optionally add background music, and render two separate videos (Georgian and English, each with burned-in captions + .srt).
// UI pieces: src/components/admin/videoTutorials/; API: src/services/adminVideoTutorialService.ts;
// backend: Backend/src/routes/admin/adminVideoTutorials.ts and Backend/src/services/videoTutorials/.
import { useCallback, useEffect, useRef, useState } from 'react';
import Head from 'next/head';
import { Clapperboard, Loader2, Music, RefreshCw, Sparkles, X } from 'lucide-react';
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import ItemPicker from '../../src/components/admin/videoTutorials/ItemPicker';
import ResultCard from '../../src/components/admin/videoTutorials/ResultCard';
import {
  ItemRecord,
  TutorialItemFacts,
  TutorialItemSummary,
  TutorialJob,
  TutorialLanguage,
  draftScripts,
  getItem,
  getJob,
  musicFileError,
  startRender,
} from '../../src/services/adminVideoTutorialService';

function errorText(err: unknown, fallback: string): string {
  return (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;
}

const LANGS: { code: TutorialLanguage; label: string }[] = [
  { code: 'ka', label: 'ქართული (KA)' },
  { code: 'en', label: 'English (EN)' },
];

function VideoTutorialsAdmin() {
  const [selected, setSelected] = useState<TutorialItemSummary | null>(null);
  const [facts, setFacts] = useState<TutorialItemFacts | null>(null);
  const [record, setRecord] = useState<ItemRecord | null>(null);
  const [scripts, setScripts] = useState<Record<TutorialLanguage, string>>({ ka: '', en: '' });
  const [draftSource, setDraftSource] = useState<'ai' | 'template' | null>(null);
  const [languages, setLanguages] = useState<TutorialLanguage[]>(['ka', 'en']);
  const [music, setMusic] = useState<File | null>(null);
  const [volume, setVolume] = useState(15);
  const [loading, setLoading] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [job, setJob] = useState<TutorialJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const drafting = async (itemKey: string) => {
    setLoading(true);
    try {
      const d = await draftScripts(itemKey);
      setScripts({ ka: d.ka, en: d.en });
      setDraftSource(d.source);
    } catch (err) {
      setError(errorText(err, 'სცენარის მომზადება ვერ მოხერხდა.'));
    } finally {
      setLoading(false);
    }
  };

  const choose = async (item: TutorialItemSummary) => {
    setSelected(item);
    setJob(null);
    setError(null);
    setFacts(null);
    setRecord(null);
    try {
      const loaded = await getItem(item.key);
      setFacts(loaded.item);
      setRecord(loaded.record);
      await drafting(item.key);
    } catch (err) {
      setError(errorText(err, 'ობიექტი ვერ ჩაიტვირთა.'));
    }
  };

  // Poll the render; when it ends, reload the saved record so the result cards show what the server stored.
  const jobId = job?.id;
  const active = job?.status === 'queued' || job?.status === 'running';
  const refreshRecord = useCallback(async (key: string) => {
    try { setRecord((await getItem(key)).record); } catch { /* the cards keep the previous record */ }
  }, []);
  useEffect(() => {
    if (!jobId || !active || !selected) return;
    const t = setInterval(async () => {
      try {
        const next = await getJob(jobId);
        setJob(next);
        if (next.status === 'done' || next.status === 'failed') await refreshRecord(selected.key);
      } catch (err) {
        setError(errorText(err, 'პროგრესი ვერ განახლდა.'));
        setJob(null);
      }
    }, 3000);
    return () => clearInterval(t);
  }, [jobId, active, selected, refreshRecord]);

  const pickMusic = (file: File | undefined) => {
    if (!file) return;
    const problem = musicFileError(file);
    if (problem) { setError(problem); return; }
    setError(null);
    setMusic(file);
  };

  const render = async () => {
    if (!selected) return;
    setError(null);
    setUploadPct(0);
    try {
      setJob(await startRender({ itemKey: selected.key, scriptKa: scripts.ka, scriptEn: scripts.en, languages, musicVolume: volume, music, onProgress: setUploadPct }));
    } catch (err) {
      setError(errorText(err, 'რენდერი ვერ დაიწყო.'));
    } finally {
      setUploadPct(null);
    }
  };

  const toggleLanguage = (code: TutorialLanguage) => setLanguages((cur) => (cur.includes(code) ? cur.filter((c) => c !== code) : [...cur, code]));
  const canRender = !!selected && !!facts && !loading && !active && uploadPct === null && languages.length > 0 && languages.every((l) => scripts[l].trim().length > 0);
  const title = facts?.title.en || facts?.title.ka || selected?.title || '';

  return (
    <>
      <Head><title>ვიდეო ტუტორიალების აგენტი | Admin</title></Head>
      <div className="sm:p-6 max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><Clapperboard className="w-6 h-6 text-indigo-600" /> ვიდეო ტუტორიალების აგენტი</h1>
          <p className="text-sm text-gray-500 mt-1">აირჩიე AI ინსტრუმენტი ან პროდუქტი — აგენტი მოამზადებს ქართულ და ინგლისურ სცენარს. შეასწორე და დააგენერირე ორი ცალკე ვიდეო სუბტიტრებით.</p>
        </div>

        {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-4 py-3 flex justify-between gap-3"><span>{error}</span><button onClick={() => setError(null)} aria-label="close"><X className="w-4 h-4" /></button></div>}

        <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
          <h2 className="font-semibold text-gray-900">1. ინსტრუმენტი ან პროდუქტი</h2>
          <ItemPicker selected={selected} onSelect={choose} disabled={active} />
          {facts && (
            <div className="text-sm text-gray-600 space-y-1">
              <p><span className="font-medium text-gray-800">{facts.title.ka}</span>{facts.title.en && facts.title.en !== facts.title.ka ? ` / ${facts.title.en}` : ''}</p>
              {(facts.pricing.ka || facts.pricing.en) && <p>ფასი: {facts.pricing.ka || facts.pricing.en}</p>}
              <p className="text-xs">
                სტატუსი:{' '}
                <span className={record?.ka ? 'text-emerald-700' : 'text-gray-400'}>KA {record?.ka ? '✓ გენერირებულია' : '— ჯერ არა'}</span>{' · '}
                <span className={record?.en ? 'text-emerald-700' : 'text-gray-400'}>EN {record?.en ? '✓ generated' : '— not yet'}</span>
              </p>
            </div>
          )}
        </section>

        {selected && (
          <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="font-semibold text-gray-900">2. სცენარი {draftSource && <span className="ml-2 text-xs font-normal text-gray-500">{draftSource === 'ai' ? 'დაწერა AI-მ' : 'შაბლონი (AI მიუწვდომელია)'}</span>}</h2>
              <button type="button" onClick={() => drafting(selected.key)} disabled={loading || active} className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg border border-gray-300 hover:bg-gray-50 disabled:opacity-50">
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} ხელახლა მომზადება
              </button>
            </div>
            <p className="text-xs text-gray-500">თითო აბზაცი/წინადადება ცალკე სუბტიტრად გამოჩნდება და გახმოვანდება. ცარიელი ხაზით გამოყავი აბზაცები.</p>
            <div className="grid md:grid-cols-2 gap-4">
              {LANGS.map(({ code, label }) => (
                <label key={code} className="block">
                  <span className="text-sm font-medium text-gray-700">{label}</span>
                  <textarea
                    value={scripts[code]}
                    onChange={(e) => setScripts((s) => ({ ...s, [code]: e.target.value }))}
                    rows={12}
                    maxLength={4000}
                    disabled={loading}
                    className="mt-1 w-full border border-gray-300 rounded-lg p-3 text-sm leading-relaxed disabled:bg-gray-50"
                  />
                  <span className="text-xs text-gray-400">{scripts[code].length} / 4000</span>
                </label>
              ))}
            </div>
          </section>
        )}

        {selected && (
          <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
            <h2 className="font-semibold text-gray-900 flex items-center gap-2"><Music className="w-4 h-4" /> 3. ფონური მუსიკა (არასავალდებულო)</h2>
            <input ref={fileInput} type="file" accept=".mp3,.wav,.m4a,.ogg,audio/mpeg,audio/wav,audio/mp4,audio/ogg" className="hidden" onChange={(e) => { pickMusic(e.target.files?.[0]); e.target.value = ''; }} />
            <div className="flex items-center gap-3 flex-wrap">
              <button type="button" onClick={() => fileInput.current?.click()} disabled={active} className="px-3 py-2 rounded-lg border border-gray-300 text-sm hover:bg-gray-50 disabled:opacity-50">ფაილის არჩევა</button>
              <span className="text-sm text-gray-600">{music ? `${music.name} · ${(music.size / 1048576).toFixed(1)} MB` : 'MP3, WAV, M4A, OGG · მაქს. 20 MB'}</span>
              {music && <button type="button" onClick={() => setMusic(null)} className="text-sm text-red-600 hover:underline">მოშორება</button>}
            </div>
            {music && (
              <label className="flex items-center gap-3 text-sm text-gray-700">
                ხმა
                <input type="range" min={0} max={100} value={volume} onChange={(e) => setVolume(Number(e.target.value))} className="w-56" />
                <span className="w-10 tabular-nums">{volume}%</span>
                <span className="text-xs text-gray-400">მუსიკა მეორდება, ბოლოს ნელა ჩაქრება, ხმას კი ხმოვანი ტრეკი უკეთ ისმის.</span>
              </label>
            )}
          </section>
        )}

        {selected && (
          <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
            <h2 className="font-semibold text-gray-900">4. გენერაცია</h2>
            <div className="flex items-center gap-5 flex-wrap">
              {LANGS.map(({ code, label }) => (
                <label key={code} className="inline-flex items-center gap-2 text-sm text-gray-700">
                  <input type="checkbox" checked={languages.includes(code)} onChange={() => toggleLanguage(code)} disabled={active} /> {label}
                </label>
              ))}
              <button type="button" onClick={render} disabled={!canRender} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50">
                {active || uploadPct !== null ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} ვიდეოების გენერაცია
              </button>
            </div>
            {uploadPct !== null && <p className="text-sm text-gray-600">ფაილის ატვირთვა… {uploadPct}%</p>}
            {job && (
              <div className="text-sm space-y-1">
                {active && <p className="text-indigo-700">{job.status === 'queued' ? 'რიგში ელოდება…' : `იქმნება ${job.current?.language === 'ka' ? 'ქართული' : 'ინგლისური'} ვიდეო: ${job.current?.done ?? 0} / ${job.current?.total ?? '…'} ხაზი`} (რამდენიმე წუთი სჭირდება — გვერდის დატოვება შეიძლება)</p>}
                {job.status === 'done' && <p className="text-emerald-700">მზადაა.</p>}
                {job.status === 'failed' && <p className="text-red-700">ვერ შეიქმნა.</p>}
                {(Object.entries(job.errors) as [TutorialLanguage, string][]).map(([l, msg]) => <p key={l} className="text-red-600">{l.toUpperCase()}: {msg}</p>)}
              </div>
            )}
          </section>
        )}

        {selected && record && (record.ka || record.en) && (
          <section className="space-y-3">
            <h2 className="font-semibold text-gray-900">ბოლო შედეგი{record.musicName ? <span className="ml-2 text-xs font-normal text-gray-500">მუსიკა: {record.musicName}</span> : null}</h2>
            <div className="grid md:grid-cols-2 gap-4">
              {LANGS.map(({ code }) => record[code] && <ResultCard key={code} language={code} result={record[code]!} title={title} />)}
            </div>
          </section>
        )}
      </div>
    </>
  );
}

export default function AdminVideoTutorialsPage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout responsive>
        <VideoTutorialsAdmin />
      </AdminLayout>
    </AdminGuard>
  );
}
