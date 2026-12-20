// "Record with the agent" card of one item on /admin/tutorials, in two stages:
//  1. the script (AgentScriptStage): per chosen language the clicks and the exact narration, prepared, read, edited and saved —
//     nothing is recorded or voiced and no model writes text the admin has not seen;
//  2. the recording: "ჩაწერე ამ სცენარით" saves what is still unsaved and asks the tutorial recorder job (an Azure job running
//     scripts/tutorial-agent on the live site, with every API call stubbed, so it changes nothing) to record exactly those saved
//     scripts: cursor, slow scroll, voice and subtitles, with no translation step. Nothing is public until a language is watched
//     here and published (AgentJobCard); the site background music plays under the preview as it will for visitors.
// API: services/adminTutorialRecorderService.ts.
import { useCallback, useEffect, useState } from 'react';
import { Bot, CheckCircle2, CircleDashed, Clapperboard, Loader2, PencilLine } from 'lucide-react';
import { DefaultMusic, ItemRecord, LanguageInfo, TutorialLanguage, getDefaultMusic, getItem } from '../../../services/adminVideoTutorialService';
import { AgentStoryboard, RecorderJob, closeRecording, getStoryboards, listRecordings, publishRecording, relaunchRecording, requestRecording } from '../../../services/adminTutorialRecorderService';
import { useAgentScripts } from './useAgentScripts';
import AgentScriptStage from './AgentScriptStage';
import AgentJobCard from './AgentJobCard';
import { scriptProblem } from './agentScriptRules';

interface Props { itemKey: string; toolSlug?: string; title: string; languages: LanguageInfo[]; onPublished: (record: ItemRecord | null) => void }

const errorText = (err: unknown, fallback: string) => (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

export default function AgentRecordingPanel({ itemKey, toolSlug, title, languages, onPublished }: Props) {
  const [storyboards, setStoryboards] = useState<AgentStoryboard[]>([]);
  const [configured, setConfigured] = useState(true);
  const [storyboard, setStoryboard] = useState('');
  const [chosen, setChosen] = useState<TutorialLanguage[]>(['ka']);
  const [loadedJobs, setJobs] = useState<RecorderJob[]>([]);
  // Only the item on screen: after a switch the previous item's requests are not shown while its own list loads.
  const jobs = loadedJobs.filter((j) => j.itemKey === itemKey);
  const [music, setMusic] = useState<DefaultMusic | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const scripts = useAgentScripts(storyboard);

  useEffect(() => {
    getStoryboards().then((s) => {
      setStoryboards(s.storyboards);
      setConfigured(s.configured);
      setStoryboard((current) => current || s.storyboards.find((b) => b.toolSlug && b.toolSlug === toolSlug)?.slug || '');
    }).catch(() => setMessage({ ok: false, text: 'სცენარების სია ვერ ჩაიტვირთა.' }));
    getDefaultMusic().then(setMusic).catch(() => setMusic(null));
  }, [toolSlug]);

  const reload = useCallback(async () => {
    try { setJobs(await listRecordings(itemKey)); } catch { /* the list keeps what it showed */ }
  }, [itemKey]);
  useEffect(() => {
    // An answer that arrives after the admin switched items is dropped.
    let live = true;
    listRecordings(itemKey).then((list) => { if (live) setJobs(list); }).catch(() => { /* the list keeps what it showed */ });
    return () => { live = false; };
  }, [itemKey]);

  // One open request per item (the server refuses a second). Look again every 10 seconds while the recorder is on it; a request
  // whose start failed just waits, with "start again" and "withdraw" below.
  const open = jobs.some((j) => j.status === 'queued' || j.status === 'recording');
  const running = jobs.some((j) => j.status === 'recording' || (j.status === 'queued' && j.launch === 'started'));
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(() => { void reload(); }, 10_000);
    return () => clearInterval(t);
  }, [running, reload]);

  const toggle = (code: TutorialLanguage) => setChosen((c) => (c.includes(code) ? c.filter((x) => x !== code) : [...c, code]));
  const name = (code: TutorialLanguage) => languages.find((l) => l.code === code)?.native ?? code.toUpperCase();

  // Stage 2 is possible once every chosen language has a script without problems (unsaved edits are saved on the way).
  const readiness = chosen.map((code) => {
    const draft = scripts.drafts[code];
    const problem = draft ? scriptProblem(draft.steps) : null;
    return { code, status: scripts.status(code), problem };
  });
  const ready = !!storyboard && chosen.length > 0 && readiness.every((r) => r.status !== 'none' && !r.problem);

  const recordWithScript = async () => {
    if (!ready) return;
    setBusy(true); setMessage(null);
    try {
      const scriptVersions: Partial<Record<TutorialLanguage, string>> = {};
      for (const code of chosen) {
        const draft = scripts.drafts[code];
        scriptVersions[code] = draft ? (await scripts.save(code, draft.steps)).savedAt : scripts.saved[code]!.savedAt;
      }
      const job = await requestRecording({ itemKey, storyboard, languages: chosen, scriptVersions });
      setMessage(job.launch === 'started'
        ? { ok: true, text: 'აგენტი ჩაირთო და ზუსტად შენახულ სცენარს ჩაწერს. ვიდეო აქ გამოჩნდება, როცა მზად იქნება.' }
        : { ok: false, text: 'მოთხოვნა რიგშია, მაგრამ Azure-ის ჩამწერი ვერ ჩაირთო (ან ჯერ არ არის დაყენებული).' });
      await reload();
    } catch (err) {
      setMessage({ ok: false, text: errorText(err, 'ჩაწერის მოთხოვნა ვერ გაიგზავნა.') });
    } finally {
      setBusy(false);
    }
  };

  const relaunch = async (id: string) => {
    setBusy(true); setMessage(null);
    try {
      const { launch, jobs: next } = await relaunchRecording(id);
      setJobs(next);
      setMessage(launch === 'started' ? { ok: true, text: 'აგენტი ხელახლა ჩაირთო.' } : { ok: false, text: 'Azure-ის ჩამწერი ისევ ვერ ჩაირთო (ან ჯერ არ არის დაყენებული).' });
    } catch (err) {
      setMessage({ ok: false, text: errorText(err, 'ხელახლა ჩართვა ვერ მოხერხდა.') });
    } finally {
      setBusy(false);
    }
  };

  const act = async (fn: () => Promise<RecorderJob[]>, done: string, refreshItem = false) => {
    setBusy(true); setMessage(null);
    try {
      setJobs(await fn());
      if (refreshItem) onPublished((await getItem(itemKey)).record);
      setMessage({ ok: true, text: done });
    } catch (err) {
      setMessage({ ok: false, text: errorText(err, 'მოქმედება ვერ შესრულდა.') });
    } finally {
      setBusy(false);
    }
  };

  const visible = jobs.filter((j) => j.status !== 'closed').slice(0, 5);
  const storyboardName = (slug: string) => storyboards.find((s) => s.slug === slug)?.name ?? slug;

  return (
    <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-4" data-testid="agent-recording-panel">
      <h2 className="font-semibold text-gray-900 flex items-center gap-2"><Bot className="w-4 h-4" /> ეკრანის ჩაწერა აგენტით</h2>
      <p className="text-sm text-gray-500">ჯერ მოამზადე და შეამოწმე სცენარი: სად გადავიდეს აგენტი, რას დააკლიკოს და რა თქვას. ჩაწერა მხოლოდ შენახული სცენარით იწყება, ზუსტად იმ სიტყვებით. საიტზე არაფერს ცვლის, ვიდეო კი საჯარო მხოლოდ შენი გამოქვეყნების შემდეგ ხდება.</p>
      {!configured && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">ჩამწერი (Azure job) ჯერ არ არის დაყენებული: მოთხოვნა რიგში ჩადგება და ჩაწერა დაიწყება მისი ჩართვის შემდეგ.</p>}
      <label className="block text-sm text-gray-700">
        სცენარი
        <select value={storyboard} onChange={(e) => setStoryboard(e.target.value)} disabled={busy} className="mt-1 block w-full max-w-md rounded-lg border border-gray-300 px-3 py-2 text-sm" data-testid="agent-storyboard">
          <option value="">— აირჩიე —</option>
          {storyboards.map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        {languages.map((l) => (
          <label key={l.code} className={`px-3 py-1.5 rounded-lg border text-sm cursor-pointer ${chosen.includes(l.code) ? 'border-indigo-500 bg-indigo-50 text-indigo-800' : 'border-gray-300 text-gray-600'}`}>
            <input type="checkbox" className="sr-only" checked={chosen.includes(l.code)} onChange={() => toggle(l.code)} /> {l.native}
          </label>
        ))}
      </div>

      {storyboard && (
        <>
          <div className="border border-gray-200 rounded-xl p-4 bg-gray-50 space-y-3">
            <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2"><PencilLine className="w-4 h-4" /> ეტაპი 1 — სცენარი (ჩაწერამდე)</h3>
            <AgentScriptStage scripts={scripts} chosen={chosen} languages={languages} disabled={busy} />
          </div>

          <div className="border border-gray-200 rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2"><Clapperboard className="w-4 h-4" /> ეტაპი 2 — ჩაწერა დამტკიცებული სცენარით</h3>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {readiness.map((r) => (
                <li key={r.code} className={`inline-flex items-center gap-1 ${r.status === 'none' || r.problem ? 'text-gray-500' : r.status === 'unsaved' ? 'text-amber-800' : 'text-emerald-700'}`}>
                  {r.status === 'none' || r.problem ? <CircleDashed className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
                  {name(r.code)}: {r.status === 'none' ? 'სცენარი არ არის' : r.problem ? 'შესასწორებელია' : r.status === 'unsaved' ? 'შეინახება ჩაწერისას' : 'მზადაა'}
                </li>
              ))}
            </ul>
            <div className="flex items-center gap-3 flex-wrap">
              <button type="button" onClick={recordWithScript} disabled={busy || open || !ready} data-testid="agent-record"
                className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 inline-flex items-center gap-2">
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} ჩაწერე ამ სცენარით
              </button>
              {open && <span className="text-sm text-gray-500">ამ ელემენტის ჩაწერა უკვე რიგშია ან მიმდინარეობს.</span>}
              {message && <span className={`text-sm ${message.ok ? 'text-green-700' : 'text-red-600'}`}>{message.text}</span>}
            </div>
          </div>
        </>
      )}
      {!storyboard && message && <p className={`text-sm ${message.ok ? 'text-green-700' : 'text-red-600'}`}>{message.text}</p>}

      {visible.map((job) => (
        <AgentJobCard key={job.id} job={job} storyboardName={storyboardName(job.storyboard)} title={title} music={music} busy={busy} name={name}
          onPublish={(code) => act(() => publishRecording(job.id, code), `${name(code)} ვიდეო გამოქვეყნდა.`, true)}
          onRelaunch={() => relaunch(job.id)}
          onClose={() => act(() => closeRecording(job.id), job.status === 'queued' ? 'მოთხოვნა გაუქმდა.' : 'დაიხურა.')} />
      ))}
    </section>
  );
}
