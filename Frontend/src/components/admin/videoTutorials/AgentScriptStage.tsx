// Stage 1 of the agent recording panel on /admin/tutorials: the script of each chosen language, prepared, read, edited and saved
// BEFORE anything is recorded or voiced. "სცენარის მომზადება" takes the walkthrough's own text (a model call only for a language
// that has none), "ტექსტის ხელით შეყვანა" keeps the clicks with empty narration (never a model call), "შენახვა" stores it as the
// script stage 2 records word for word. State: useAgentScripts.ts; editor: AgentScriptEditor.tsx.
import { useState } from 'react';
import { FileText, Loader2, PencilLine, Save, Sparkles, Undo2 } from 'lucide-react';
import type { LanguageInfo, TutorialLanguage } from '../../../services/adminVideoTutorialService';
import type { AgentScripts } from './useAgentScripts';
import AgentScriptEditor from './AgentScriptEditor';
import { scriptProblem } from './agentScriptRules';

interface Props {
  scripts: AgentScripts;
  chosen: TutorialLanguage[];
  languages: LanguageInfo[];
  /** Another action of the panel is running (a recording request): no edits meanwhile. */
  disabled?: boolean;
}

const STATUS_LABEL = { none: 'არ არის', saved: 'შენახულია', unsaved: 'შეუნახავი' } as const;
const STATUS_STYLE = { none: 'bg-gray-100 text-gray-500', saved: 'bg-emerald-50 text-emerald-700', unsaved: 'bg-amber-50 text-amber-800' } as const;
const ORIGIN_NOTE = {
  'tool-config': { text: 'ეს ამ ვიდეოს წინასწარ დაწერილი ტექსტია. გადახედე, საჭიროებისამებრ შეასწორე და შეინახე.', style: 'text-gray-600' },
  ai: { text: 'ამ ენაზე წინასწარ დაწერილი ტექსტი არ იყო: AI-მ ინგლისურიდან გადმოიტანა. ყურადღებით წაიკითხე და შეასწორე შენახვამდე.', style: 'text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2' },
  manual: { text: 'ჩაწერე ტექსტი თითოეულ ნაბიჯზე (ცარიელ ველში მინიშნებად ინგლისური ვარიანტი ჩანს).', style: 'text-gray-600' },
} as const;
const errorText = (err: unknown, fallback: string) => (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

export default function AgentScriptStage({ scripts, chosen, languages, disabled }: Props) {
  const [picked, setPicked] = useState<TutorialLanguage>(chosen[0] ?? 'ka');
  const active = chosen.includes(picked) ? picked : chosen[0];
  const [busy, setBusy] = useState<'default' | 'manual' | 'save' | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const name = (code: TutorialLanguage) => languages.find((l) => l.code === code)?.native ?? code.toUpperCase();

  if (!active) return <p className="text-sm text-gray-500">აირჩიე ერთი ენა მაინც.</p>;

  const draft = scripts.drafts[active];
  const saved = scripts.saved[active];
  const steps = scripts.current(active);
  const problem = draft ? scriptProblem(draft.steps) : null;
  const locked = disabled || !!busy || scripts.loading;

  const prepare = async (mode: 'default' | 'manual') => {
    if ((draft || saved) && !window.confirm(`${name(active)}: არსებული სცენარი ჩანაცვლდეს ახლით? (შენახული ვერსია შეიცვლება მხოლოდ „შენახვის“ შემდეგ)`)) return;
    setBusy(mode); setMessage(null);
    try {
      const result = await scripts.prepare(active, mode);
      setMessage(result.origin === 'ai' ? { ok: false, text: 'AI-მ დაწერა სამუშაო ვერსია: წაიკითხე და შეასწორე.' } : null);
    } catch (err) {
      setMessage({ ok: false, text: errorText(err, 'სცენარი ვერ მომზადდა.') });
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!draft || problem) return;
    setBusy('save'); setMessage(null);
    try {
      await scripts.save(active, draft.steps);
      setMessage({ ok: true, text: `${name(active)} სცენარი შენახულია.` });
    } catch (err) {
      setMessage({ ok: false, text: errorText(err, 'შენახვა ვერ მოხერხდა.') });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3" data-testid="agent-script-stage">
      <div role="tablist" className="flex flex-wrap gap-2">
        {chosen.map((code) => {
          const st = scripts.status(code);
          return (
            <button key={code} type="button" role="tab" aria-selected={code === active} onClick={() => { setPicked(code); setMessage(null); }}
              className={`px-3 py-1.5 rounded-lg border text-sm inline-flex items-center gap-2 ${code === active ? 'border-indigo-500 bg-white text-indigo-800 shadow-sm' : 'border-gray-200 text-gray-600 hover:bg-white'}`}>
              {name(code)} <span className={`text-xs px-1.5 py-0.5 rounded ${STATUS_STYLE[st]}`}>{STATUS_LABEL[st]}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => prepare('default')} disabled={locked} data-testid="agent-script-prepare"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-indigo-300 text-indigo-700 text-sm font-medium hover:bg-indigo-50 disabled:opacity-50">
          {busy === 'default' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} სცენარის მომზადება
        </button>
        <button type="button" onClick={() => prepare('manual')} disabled={locked} data-testid="agent-script-manual"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-gray-300 text-gray-700 text-sm hover:bg-gray-50 disabled:opacity-50">
          {busy === 'manual' ? <Loader2 className="w-4 h-4 animate-spin" /> : <PencilLine className="w-4 h-4" />} ტექსტის ხელით შეყვანა
        </button>
        {draft && (
          <>
            <button type="button" onClick={save} disabled={locked || !!problem} data-testid="agent-script-save"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50">
              {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} შენახვა
            </button>
            <button type="button" onClick={() => { scripts.discard(active); setMessage(null); }} disabled={locked}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm text-gray-500 hover:text-gray-800 disabled:opacity-50">
              <Undo2 className="w-4 h-4" /> {saved ? 'ცვლილებების გაუქმება' : 'გაუქმება'}
            </button>
          </>
        )}
        {message && <span className={`text-sm ${message.ok ? 'text-green-700' : 'text-amber-800'}`}>{message.text}</span>}
      </div>

      {scripts.loadError && <p className="text-sm text-red-600">შენახული სცენარები ვერ ჩაიტვირთა — განაახლე გვერდი.</p>}
      {saved && <p className="text-xs text-gray-500 inline-flex items-center gap-1"><FileText className="w-3 h-3" /> შენახულია: {new Date(saved.savedAt).toLocaleString('ka-GE')}{draft ? ' · ქვემოთ შეუნახავი ცვლილებებია' : ''}</p>}
      {draft?.origin && <p className={`text-sm ${ORIGIN_NOTE[draft.origin].style}`}>{ORIGIN_NOTE[draft.origin].text}</p>}
      {problem && <p className="text-sm text-amber-800">შენახვამდე: {problem}</p>}

      {steps
        ? <AgentScriptEditor steps={steps} onChange={(next) => scripts.edit(active, next)} disabled={locked} placeholders={draft?.reference} />
        : !scripts.loading && <p className="text-sm text-gray-500">{name(active)} სცენარი ჯერ არ არის: დააჭირე „სცენარის მომზადებას“ ან „ტექსტის ხელით შეყვანას“.</p>}
    </div>
  );
}
