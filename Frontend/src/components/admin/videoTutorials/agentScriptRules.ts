// The rules of an agent recording script, checked in the editor before saving so the admin sees the problem next to the step.
// The same rules are enforced by the backend (Backend/src/schemas/agentScriptSchemas.ts) and again by the recorder
// (scripts/tutorial-agent/lib/storyboard.mjs); this copy only gives earlier, Georgian feedback. Used by AgentScriptEditor and
// AgentRecordingPanel.
import type { AgentAction, AgentActionType, AgentStep } from '../../../services/adminTutorialRecorderService';

export const MAX_STEPS = 8;
export const MAX_ACTIONS = 10;
export const MAX_NARRATION = 300;

export const ACTION_LABELS: Record<AgentActionType, string> = {
  navigate: 'გადასვლა (URL)',
  click: 'დაკლიკება',
  fill: 'ტექსტის აკრეფა',
  highlight: 'მონიშვნა',
  hover: 'კურსორის მიტანა',
  scroll: 'სქროლი',
  wait: 'პაუზა',
  signIn: 'შესვლა (დემო ანგარიში)',
};
export const ACTION_TYPES = Object.keys(ACTION_LABELS) as AgentActionType[];

/** A fresh action of that type, keeping the element / address of the one it replaces where it fits. */
export function actionOfType(type: AgentActionType, from?: AgentAction): AgentAction {
  const selector = from && 'selector' in from && from.selector ? from.selector : '';
  switch (type) {
    case 'navigate': return { type, url: from?.type === 'navigate' ? from.url : '/' };
    case 'fill': return { type, selector, value: from?.type === 'fill' ? from.value : '' };
    case 'wait': return { type, ms: 1000 };
    case 'signIn': return { type };
    case 'scroll': return selector ? { type, selector } : { type, by: 400 };
    default: return { type, selector };
  }
}

// Same-site path only: "/ka/aia", never "//host" or "/\host".
const SITE_PATH = /^\/(?![/\\])[^\s\\]*$/;
/** The narration as the backend will store it (control characters, braces and backslashes become spaces). */
export const cleanNarration = (text: string) => text.replace(/[\p{Cc}{}\\]+/gu, ' ').replace(/\s+/g, ' ').trim();

function actionProblem(a: AgentAction): string | null {
  if (a.type === 'navigate') return SITE_PATH.test(a.url) ? null : 'მისამართი უნდა იყოს ამავე საიტის გზა, მაგ. /ka/aia';
  if (a.type === 'wait') return a.ms >= 0 && a.ms <= 5000 ? null : 'პაუზა 0–5000 მილიწამია';
  if (a.type === 'signIn') return null;
  if (a.type === 'scroll') return a.selector?.trim() || (a.by !== undefined && Number.isFinite(a.by)) ? null : 'სქროლს სჭირდება ელემენტი ან პიქსელები';
  if (!a.selector.trim()) return 'მიუთითე ელემენტი (selector)';
  if (a.type === 'fill' && a.value.length > 500) return 'ასაკრეფი ტექსტი მაქსიმუმ 500 სიმბოლოა';
  return null;
}

/** The first thing that stops this script from being saved, with its step number, or null. */
export function scriptProblem(steps: AgentStep[]): string | null {
  if (!steps.length) return 'სცენარს ერთი ნაბიჯი მაინც სჭირდება';
  if (steps.length > MAX_STEPS) return `მაქსიმუმ ${MAX_STEPS} ნაბიჯი`;
  for (const [i, step] of steps.entries()) {
    const n = cleanNarration(step.narration).length;
    if (!n) return `ნაბიჯი ${i + 1}: ჩაწერე გასახმოვანებელი ტექსტი`;
    if (n > MAX_NARRATION) return `ნაბიჯი ${i + 1}: ტექსტი მაქსიმუმ ${MAX_NARRATION} სიმბოლოა`;
    if (step.actions.length > MAX_ACTIONS) return `ნაბიჯი ${i + 1}: მაქსიმუმ ${MAX_ACTIONS} მოქმედება`;
    for (const a of step.actions) {
      const problem = actionProblem(a);
      if (problem) return `ნაბიჯი ${i + 1}: ${problem}`;
    }
  }
  return null;
}
