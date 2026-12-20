// Step-by-step editor of ONE language's agent recording script (stage 1 on /admin/tutorials, inside AgentScriptStage): for each
// step the actions the recorder performs (AgentActionRow) and the exact narration that is voiced and shown as subtitles. Steps can
// be added, removed and moved. Nothing is saved here: the parent saves (services/adminTutorialRecorderService.ts saveScript).
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { AgentStep } from '../../../services/adminTutorialRecorderService';
import AgentActionRow from './AgentActionRow';
import { MAX_ACTIONS, MAX_NARRATION, MAX_STEPS, cleanNarration } from './agentScriptRules';

interface Props {
  steps: AgentStep[];
  onChange: (steps: AgentStep[]) => void;
  disabled?: boolean;
  /** Shown in an empty narration box (the English line of that step), so manual entry knows what each step says. */
  placeholders?: string[];
}

export default function AgentScriptEditor({ steps, onChange, disabled, placeholders }: Props) {
  const setStep = (i: number, patch: Partial<AgentStep>) => onChange(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, to: number) => {
    if (to < 0 || to >= steps.length) return;
    const next = [...steps];
    [next[i], next[to]] = [next[to], next[i]];
    onChange(next);
  };

  return (
    <div className="space-y-3" data-testid="agent-script-editor">
      {steps.map((step, i) => {
        const length = cleanNarration(step.narration).length;
        return (
          <div key={i} className="border border-gray-200 rounded-lg p-3 space-y-3 bg-gray-50/50" data-testid="agent-script-step">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-gray-800">ნაბიჯი {i + 1}</span>
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => move(i, i - 1)} disabled={disabled || i === 0} aria-label="ზემოთ" className="p-1 text-gray-500 hover:text-gray-900 disabled:opacity-30"><ArrowUp className="w-4 h-4" /></button>
                <button type="button" onClick={() => move(i, i + 1)} disabled={disabled || i === steps.length - 1} aria-label="ქვემოთ" className="p-1 text-gray-500 hover:text-gray-900 disabled:opacity-30"><ArrowDown className="w-4 h-4" /></button>
                <button type="button" onClick={() => onChange(steps.filter((_, j) => j !== i))} disabled={disabled || steps.length === 1} aria-label="ნაბიჯის წაშლა" className="p-1 text-gray-400 hover:text-red-600 disabled:opacity-30"><Trash2 className="w-4 h-4" /></button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-gray-500 uppercase tracking-wide">რას აკეთებს აგენტი</div>
              {step.actions.length === 0 && <p className="text-xs text-gray-400">მოქმედება არ არის: აგენტი მხოლოდ საუბრობს.</p>}
              {step.actions.map((action, k) => (
                <AgentActionRow key={k} action={action} disabled={disabled}
                  onChange={(next) => setStep(i, { actions: step.actions.map((a, j) => (j === k ? next : a)) })}
                  onRemove={() => setStep(i, { actions: step.actions.filter((_, j) => j !== k) })} />
              ))}
              <button type="button" disabled={disabled || step.actions.length >= MAX_ACTIONS}
                onClick={() => setStep(i, { actions: [...step.actions, { type: 'highlight', selector: '' }] })}
                className="inline-flex items-center gap-1 text-xs text-indigo-700 hover:underline disabled:opacity-50">
                <Plus className="w-3 h-3" /> მოქმედება
              </button>
            </div>

            <label className="block">
              <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">გახმოვანება და სუბტიტრი</span>
              <textarea value={step.narration} disabled={disabled} rows={3} placeholder={placeholders?.[i]}
                onChange={(e) => setStep(i, { narration: e.target.value })} data-testid="agent-script-narration"
                className={`mt-1 block w-full rounded-lg border px-3 py-2 text-sm ${length === 0 || length > MAX_NARRATION ? 'border-amber-400' : 'border-gray-300'}`} />
              <span className={`text-xs ${length > MAX_NARRATION ? 'text-red-600' : 'text-gray-400'}`}>{length} / {MAX_NARRATION}</span>
            </label>
          </div>
        );
      })}
      <button type="button" disabled={disabled || steps.length >= MAX_STEPS}
        onClick={() => onChange([...steps, { narration: '', actions: [] }])}
        className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg border border-gray-300 hover:bg-gray-50 disabled:opacity-50">
        <Plus className="w-4 h-4" /> ნაბიჯის დამატება
      </button>
    </div>
  );
}
