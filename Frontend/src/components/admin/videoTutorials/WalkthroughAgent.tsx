// The "ვიდეო გზამკვლევი" / Video Walkthroughs agent, the main tab of /admin/tutorials (pages/admin/tutorials.tsx; course lesson videos are made in the course editor) — pick an AI tool, store product or custom guide, get an editable plan per language (slides with
// voice-over text; no quiz) for any of the nine site languages, optionally add background music, and render one 1080p
// video per language (burned-in captions + .srt). Rendered videos play with the interactive player.
// UI pieces: src/components/admin/videoTutorials/; API: src/services/adminVideoTutorialService.ts;
// backend: Backend/src/routes/admin/adminVideoTutorials.ts and Backend/src/services/videoTutorials/.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Clapperboard, Loader2, Music, RefreshCw, Sparkles, X } from 'lucide-react';
import ItemPicker from './ItemPicker';
import CustomWalkthroughForm from './CustomWalkthroughForm';
import VoiceEngineBadge from './VoiceEngineBadge';
import RecordingUpload from './RecordingUpload';
import AgentRecordingPanel from './AgentRecordingPanel';
import PlanEditor from './PlanEditor';
import ResultCard from './ResultCard';
import {
  FALLBACK_LANGUAGES,
  ItemRecord,
  LanguageInfo,
  TutorialItemFacts,
  TutorialItemSummary,
  TutorialJob,
  TutorialLanguage,
  TutorialPlan,
  draftPlan,
  getItem,
  getJob,
  getLanguages,
  getVoiceStatus,
  type VoiceStatus,
  musicFileError,
  startRender,
} from '../../../services/adminVideoTutorialService';

function errorText(err: unknown, fallback: string): string {
  return (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;
}

type Plans = Partial<Record<TutorialLanguage, TutorialPlan>>;

/** Why this plan cannot be rendered yet, or null. */
function planProblem(plan: TutorialPlan): string | null {
  if (plan.slides.some((x) => !x.title.trim() || !x.narration.trim())) return 'ყველა სლაიდს სჭირდება სათაური და გასახმოვანებელი ტექსტი';
  return null;
}

export default function WalkthroughAgent() {
  const [languages, setLanguages] = useState<LanguageInfo[]>(FALLBACK_LANGUAGES);
  const [selected, setSelected] = useState<TutorialItemSummary | null>(null);
  const [facts, setFacts] = useState<TutorialItemFacts | null>(null);
  const [record, setRecord] = useState<ItemRecord | null>(null);
  const [plans, setPlans] = useState<Plans>({});
  const [sources, setSources] = useState<Partial<Record<TutorialLanguage, 'ai' | 'template'>>>({});
  const [chosen, setChosen] = useState<TutorialLanguage[]>(['ka', 'en']);
  const [editLang, setEditLang] = useState<TutorialLanguage>('ka');
  const [drafting, setDrafting] = useState<TutorialLanguage | null>(null);
  const [music, setMusic] = useState<File | null>(null);
  const [volume, setVolume] = useState(15);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [job, setJob] = useState<TutorialJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const name = (code: TutorialLanguage) => languages.find((l) => l.code === code)?.native ?? code.toUpperCase();

  useEffect(() => { void getLanguages().then(setLanguages); }, []);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus | null>(null);
  useEffect(() => { void getVoiceStatus().then(setVoiceStatus); }, []);

  /** Drafts the missing plans in order: English first (the base the others are translated from), then the rest one by one. */
  const ensurePlans = async (itemKey: string, wanted: TutorialLanguage[], have: Plans) => {
    const current: Plans = { ...have };
    try {
      for (const code of [...new Set<TutorialLanguage>(['en', ...wanted])]) {
        if (current[code]) continue;
        setDrafting(code);
        const d = await draftPlan(itemKey, code, code === 'en' ? undefined : current.en);
        current[code] = d.plan;
        setPlans((p) => ({ ...p, [code]: d.plan }));
        setSources((p) => ({ ...p, [code]: d.source }));
      }
    } catch (err) {
      setError(errorText(err, 'გეგმის მომზადება ვერ მოხერხდა.'));
    } finally {
      setDrafting(null);
    }
  };

  const choose = async (item: TutorialItemSummary) => {
    setSelected(item);
    setJob(null);
    setError(null);
    setFacts(null);
    setRecord(null);
    setPlans({});
    setSources({});
    setChosen(['ka', 'en']);
    setEditLang('ka');
    try {
      const loaded = await getItem(item.key);
      setFacts(loaded.item);
      setRecord(loaded.record);
      await ensurePlans(item.key, ['ka', 'en'], {});
    } catch (err) {
      setError(errorText(err, 'ობიექტი ვერ ჩაიტვირთა.'));
    }
  };

  const redraft = async (code: TutorialLanguage) => {
    if (!selected) return;
    if (!window.confirm('ამ ენის გეგმა თავიდან დაიწერება და შენი ცვლილებები დაიკარგება. გავაგრძელოთ?')) return;
    const { [code]: _dropped, ...rest } = plans;
    setPlans(rest);
    await ensurePlans(selected.key, [code], rest);
  };

  const toggleLanguage = async (code: TutorialLanguage) => {
    const on = chosen.includes(code);
    setChosen((cur) => (on ? cur.filter((c) => c !== code) : [...cur, code]));
    if (!on) {
      setEditLang(code);
      if (selected && !plans[code]) await ensurePlans(selected.key, [code], plans);
    }
  };

  const chooseAll = async () => {
    const all = languages.map((l) => l.code);
    setChosen(all);
    if (selected) await ensurePlans(selected.key, all, plans);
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
    const toRender: Plans = {};
    for (const code of chosen) toRender[code] = plans[code];
    try {
      setJob(await startRender({ itemKey: selected.key, plans: toRender, musicVolume: volume, music, onProgress: setUploadPct }));
    } catch (err) {
      setError(errorText(err, 'რენდერი ვერ დაიწყო.'));
    } finally {
      setUploadPct(null);
    }
  };

  const problems = chosen.map((code) => ({ code, problem: plans[code] ? planProblem(plans[code]!) : 'გეგმა ჯერ არ არის მზად' })).filter((x) => x.problem);
  const canRender = !!selected && !!facts && !drafting && !active && uploadPct === null && chosen.length > 0 && problems.length === 0;
  const title = facts?.title.en || facts?.title.ka || selected?.title || '';
  const current = plans[editLang];
  const tabs = chosen.length ? chosen : [];
  const rendered = languages.filter((l) => record?.[l.code]);

  return (
    <>
      <div className="sm:p-6 max-w-6xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><Clapperboard className="w-6 h-6 text-indigo-600" /> ვიდეო გზამკვლევი <VoiceEngineBadge className="ml-2 align-middle" /></h1>
          <p className="text-sm text-gray-500 mt-1">აირჩიე AI ინსტრუმენტი ან პროდუქტი — აგენტი მოამზადებს სლაიდებს და გახმოვანებას საიტის ნებისმიერ ენაზე (ქვიზების გარეშე — ისინი მხოლოდ კურსის გაკვეთილებშია). შეასწორე და დააგენერირე 1080p ვიდეო თითო ენაზე სუბტიტრებით.</p>
        </div>

        {voiceStatus && voiceStatus.gemini && !voiceStatus.gemini.configured && (
          <div role="alert" className="bg-red-50 border border-red-300 text-red-800 text-sm rounded-lg px-4 py-3" data-testid="gemini-voice-warning">
            <b>ქართული რენდერი დაბლოკილია:</b> ქართული მხოლოდ Gemini TTS-ით ხმოვანდება (Azure-ზე გადართვა არ ხდება), სერვერზე კი GEMINI_API_KEY არ არის.
          </div>
        )}
        {voiceStatus && voiceStatus.engine !== 'azure' && (
          <div role="alert" className="bg-amber-50 border border-amber-300 text-amber-900 text-sm rounded-lg px-4 py-3" data-testid="azure-voice-warning">
            <b>{voiceStatus.engine === 'blocked' ? 'რენდერი დაბლოკილია (ქართულის გარდა):' : 'გაფრთხილება (ქართულის გარდა):'}</b> Azure Speech არ არის მიერთებული{voiceStatus.engine === 'blocked' ? ' — რობოტული Edge ხმით ვიდეო არ გამოქვეყნდება.' : ' — ვიდეოები გახმოვანდება უფასო Edge ხმებით (24 kHz), რომლებიც გაცილებით დაბალი ხარისხისაა.'} პრემიუმ 48 kHz Azure Neural ხმებისთვის სერვერზე უნდა იყოს AZURE_SPEECH_KEY და AZURE_SPEECH_REGION.
          </div>
        )}

        {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-4 py-3 flex justify-between gap-3"><span>{error}</span><button onClick={() => setError(null)} aria-label="close"><X className="w-4 h-4" /></button></div>}

        <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
          <h2 className="font-semibold text-gray-900">1. ინსტრუმენტი ან პროდუქტი</h2>
          <ItemPicker selected={selected} onSelect={choose} disabled={active || !!drafting} />
          <CustomWalkthroughForm onCreated={(item) => void choose(item)} disabled={active || !!drafting} />
          {facts && (
            <div className="text-sm text-gray-600 space-y-1">
              <p><span className="font-medium text-gray-800">{facts.title.ka}</span>{facts.title.en && facts.title.en !== facts.title.ka ? ` / ${facts.title.en}` : ''}</p>
              {(facts.pricing.ka || facts.pricing.en) && <p>ფასი: {facts.pricing.ka || facts.pricing.en}</p>}
              <p className="text-xs flex flex-wrap gap-x-3">
                {languages.map((l) => <span key={l.code} className={record?.[l.code] ? 'text-emerald-700' : 'text-gray-400'}>{l.code.toUpperCase()} {record?.[l.code] ? '✓' : '—'}</span>)}
              </p>
            </div>
          )}
        </section>

        {selected && (
          <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="font-semibold text-gray-900">2. ენები</h2>
              <button type="button" onClick={chooseAll} disabled={!!drafting || active} className="text-sm px-3 py-1.5 rounded-lg border border-gray-300 hover:bg-gray-50 disabled:opacity-50">ყველა ენა ({languages.length})</button>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {languages.map((l) => (
                <label key={l.code} className="inline-flex items-center gap-2 text-sm text-gray-700">
                  <input type="checkbox" checked={chosen.includes(l.code)} onChange={() => toggleLanguage(l.code)} disabled={active || !!drafting} /> {l.native} ({l.code.toUpperCase()})
                </label>
              ))}
            </div>
            {drafting && <p className="text-sm text-indigo-700 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> მზადდება: {name(drafting)}… (AI წერს სლაიდებს და კითხვებს)</p>}
          </section>
        )}

        {selected && tabs.length > 0 && (
          <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="font-semibold text-gray-900">3. სლაიდები და კითხვები</h2>
              {current && (
                <button type="button" onClick={() => redraft(editLang)} disabled={!!drafting || active} className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg border border-gray-300 hover:bg-gray-50 disabled:opacity-50">
                  <RefreshCw className="w-4 h-4" /> ხელახლა მომზადება
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5" role="tablist">
              {tabs.map((code) => (
                <button key={code} type="button" role="tab" aria-selected={editLang === code} onClick={() => setEditLang(code)}
                  className={`px-3 py-1.5 rounded-lg text-sm border ${editLang === code ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'} ${problems.some((p) => p.code === code) ? 'ring-1 ring-amber-400' : ''}`}>
                  {code.toUpperCase()}
                </button>
              ))}
            </div>
            {current ? (
              <>
                {sources[editLang] && <p className="text-xs text-gray-500">{sources[editLang] === 'ai' ? 'დაწერა / თარგმნა AI-მ' : 'შაბლონი (AI მიუწვდომელია ან ვერ თარგმნა) — შეამოწმე ტექსტი'}</p>}
                <PlanEditor plan={current} onChange={(next) => setPlans((p) => ({ ...p, [editLang]: next }))} disabled={!!drafting || active} />
              </>
            ) : <p className="text-sm text-gray-500">{drafting === editLang ? 'მზადდება…' : 'ამ ენის გეგმა ჯერ არ არის.'}</p>}
          </section>
        )}

        {selected && (
          <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
            <h2 className="font-semibold text-gray-900 flex items-center gap-2"><Music className="w-4 h-4" /> 4. ფონური მუსიკა (არასავალდებულო)</h2>
            <p className="text-sm text-gray-500">ფაილის გარეშე ამ ვიდეოს საიტის ფონური მუსიკა ახლავს (ზემოთ). აქ ატვირთული ფაილი მხოლოდ ამ ვიდეოსთვის ცვლის მას.</p>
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
                <span className="text-xs text-gray-400">მუსიკა მეორდება, ბოლოს ნელა ჩაქრება, ხმოვანი ტრეკი კი უკეთ ისმის.</span>
              </label>
            )}
          </section>
        )}

        {selected && (
          <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
            <h2 className="font-semibold text-gray-900">5. გენერაცია</h2>
            <div className="flex items-center gap-4 flex-wrap">
              <button type="button" onClick={render} disabled={!canRender} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50">
                {active || uploadPct !== null ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} ვიდეოების გენერაცია ({chosen.length} ენა)
              </button>
              {problems.length > 0 && !drafting && <span className="text-xs text-amber-700">{problems.map((x) => `${x.code.toUpperCase()}: ${x.problem}`).join(' · ')}</span>}
            </div>
            {uploadPct !== null && <p className="text-sm text-gray-600">ფაილის ატვირთვა… {uploadPct}%</p>}
            {job && (
              <div className="text-sm space-y-1">
                {active && <p className="text-indigo-700">{job.status === 'queued' ? 'რიგში ელოდება…' : `იქმნება ${name(job.current?.language ?? job.languages[0])}: ${job.current?.done ?? 0} / ${job.current?.total ?? '…'} ხაზი`} (ენებს რიგრიგობით აკეთებს, რამდენიმე წუთი სჭირდება — გვერდის დატოვება შეიძლება)</p>}
                {job.status === 'done' && <p className="text-emerald-700">მზადაა.</p>}
                {job.status === 'failed' && <p className="text-red-700">ვერ შეიქმნა.</p>}
                {(Object.entries(job.errors) as [TutorialLanguage, string][]).map(([l, msg]) => <p key={l} className="text-red-600">{l.toUpperCase()}: {msg}</p>)}
              </div>
            )}
          </section>
        )}

        {selected && (
          <AgentRecordingPanel itemKey={selected.key} toolSlug={selected.kind === 'tool' ? selected.key.replace(/^tool:/, '') : undefined}
            title={title} languages={languages} onPublished={setRecord} />
        )}

        {selected && <RecordingUpload itemKey={selected.key} languages={languages} disabled={active} onUploaded={setRecord} />}

        {selected && rendered.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-semibold text-gray-900">მზა ვიდეოები{record?.musicName ? <span className="ml-2 text-xs font-normal text-gray-500">მუსიკა: {record.musicName}</span> : null}</h2>
            <div className="grid lg:grid-cols-2 gap-4">
              {rendered.map((l) => <ResultCard key={l.code} itemKey={selected.key} language={l.code} languageName={l.native} result={record![l.code]!} title={title} />)}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
