// One action of a step in the agent script editor (AgentScriptEditor): what the recorder does on the page — go to an address,
// click, type, point at, scroll, pause or sign in to the demo account — with the fields that action needs. Types and rules:
// services/adminTutorialRecorderService.ts and agentScriptRules.ts.
import { Trash2 } from 'lucide-react';
import type { AgentAction, AgentActionType } from '../../../services/adminTutorialRecorderService';
import { ACTION_LABELS, ACTION_TYPES, actionOfType } from './agentScriptRules';

interface Props { action: AgentAction; onChange: (action: AgentAction) => void; onRemove: () => void; disabled?: boolean }

const input = 'rounded-md border border-gray-300 px-2 py-1 text-sm font-mono min-w-0';

export default function AgentActionRow({ action, onChange, onRemove, disabled }: Props) {
  const hasSelector = action.type === 'click' || action.type === 'highlight' || action.type === 'hover' || action.type === 'fill' || action.type === 'scroll';
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="agent-action">
      <select value={action.type} disabled={disabled} aria-label="მოქმედება"
        onChange={(e) => onChange(actionOfType(e.target.value as AgentActionType, action))}
        className="rounded-md border border-gray-300 px-2 py-1 text-sm bg-white">
        {ACTION_TYPES.map((t) => <option key={t} value={t}>{ACTION_LABELS[t]}</option>)}
      </select>

      {action.type === 'navigate' && (
        <input value={action.url} disabled={disabled} aria-label="მისამართი" placeholder="/ka/aia" maxLength={300}
          onChange={(e) => onChange({ ...action, url: e.target.value })} className={`${input} flex-1`} />
      )}
      {hasSelector && (
        <input value={action.selector ?? ''} disabled={disabled} aria-label="ელემენტი (selector)" placeholder='[data-testid="..."]' maxLength={300}
          onChange={(e) => onChange({ ...action, selector: e.target.value })} className={`${input} flex-1`} />
      )}
      {action.type === 'fill' && (
        <input value={action.value} disabled={disabled} aria-label="ასაკრეფი ტექსტი" placeholder="რა აკრიფოს" maxLength={500}
          onChange={(e) => onChange({ ...action, value: e.target.value })} className="rounded-md border border-gray-300 px-2 py-1 text-sm flex-1 min-w-[12rem]" />
      )}
      {action.type === 'wait' && (
        <label className="text-sm text-gray-600 inline-flex items-center gap-1">
          <input type="number" min={0} max={5000} step={100} value={action.ms} disabled={disabled}
            onChange={(e) => onChange({ ...action, ms: Number(e.target.value) })} className={`${input} w-24`} /> მწ
        </label>
      )}
      {action.type === 'scroll' && !action.selector && (
        <label className="text-sm text-gray-600 inline-flex items-center gap-1">
          <input type="number" step={100} value={action.by ?? 0} disabled={disabled} aria-label="პიქსელები"
            onChange={(e) => onChange({ ...action, by: Number(e.target.value) })} className={`${input} w-24`} /> px
        </label>
      )}
      {(action.type === 'click' || action.type === 'fill') && (
        <label className="text-xs text-gray-500 inline-flex items-center gap-1" title="დემო ჩაწერაში არ დააჭერს / არ აკრეფს, მხოლოდ მიუთითებს (მაგ. ფასიანი ჩამოტვირთვა)">
          <input type="checkbox" checked={!!action.sideEffect} disabled={disabled}
            onChange={(e) => onChange({ ...action, sideEffect: e.target.checked || undefined })} /> მხოლოდ მიუთითოს
        </label>
      )}

      <button type="button" onClick={onRemove} disabled={disabled} aria-label="მოქმედების წაშლა" className="p-1 text-gray-400 hover:text-red-600 disabled:opacity-50">
        <Trash2 className="w-4 h-4" />
      </button>
    </div>
  );
}
