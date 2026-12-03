/**
 * The small instruction card next to the target ("Step 2/5", text, button-name and shortcut
 * chips, Back / Skip / Voice / Close), the centred "not found" card, and card placement.
 * Pure view: player.ts owns the state and passes callbacks in.
 */
import { Check, ChevronLeft, ChevronRight, Keyboard, MousePointerClick, SkipForward, TriangleAlert, Volume2, X, type IconNode } from 'lucide';
import type { Lang, LessonStep } from '../lessons/types';
import { t } from '../lessons';
import { tr } from '../shared/i18n';
import { h, icon } from './overlay';

export interface CardCallbacks {
  onBack?: () => void;
  onSkip: () => void;
  onNext?: () => void;
  onVoice?: () => void;
  onClose: () => void;
}

export interface CardModel {
  step: LessonStep;
  index: number;
  total: number;
  lang: Lang;
  /** true = target not found: centred card with the fallback description + "I did it". */
  notFound?: boolean;
  hint?: string | null;
  showVoice: boolean;
}

const btn = (label: string, ico: IconNode | null, onclick: () => void, cls = 'btn', iconOnly = false) =>
  h('button', { class: `${cls}${iconOnly ? ' icon' : ''}`, type: 'button', title: label, 'aria-label': label, onclick }, ico ? icon(ico) : null, iconOnly ? null : label);

export function renderCard(m: CardModel, cb: CardCallbacks): HTMLElement {
  const { step, lang } = m;
  const pct = `${Math.round(((m.index + 1) / m.total) * 100)}%`;
  const bar = h('span', { class: 'bar' }, h('i', { style: `width:${pct}` }));
  const eyebrow = h('div', { class: 'eyebrow' }, h('span', {}, `${tr('step', lang)} ${m.index + 1}/${m.total}`), bar);

  const chips = h('div', { class: 'chips' });
  if (step.buttonName) chips.append(h('span', { class: 'chip' }, icon(MousePointerClick), t(step.buttonName, lang)));
  if (step.shortcut) chips.append(h('span', { class: 'chip key' }, icon(Keyboard), step.shortcut));

  const body: Array<Node | null> = [eyebrow];
  if (m.notFound) {
    body.push(h('p', { class: 'text' }, tr('notFoundTitle', lang)));
    body.push(h('p', { class: 'desc' }, t(step.text, lang)));
    body.push(h('p', { class: 'desc' }, step.fallback ? t(step.fallback, lang) : tr('notFoundBody', lang)));
  } else {
    body.push(h('p', { class: 'text' }, t(step.text, lang)));
  }
  if (chips.childElementCount) body.push(chips);
  if (m.hint) body.push(h('div', { class: 'hint', role: 'status' }, icon(TriangleAlert), m.hint));

  const manual = m.notFound || step.advanceOn.type === 'manual' || !step.target;
  const row = h(
    'div',
    { class: 'row' },
    cb.onBack ? btn(tr('back', lang), ChevronLeft, cb.onBack) : null,
    h('span', { class: 'grow' }),
    m.showVoice && cb.onVoice ? btn(tr('voice', lang), Volume2, cb.onVoice, 'btn', true) : null,
    btn(tr('skip', lang), SkipForward, cb.onSkip, 'btn', true),
    btn(tr('close', lang), X, cb.onClose, 'btn', true),
    manual && cb.onNext ? btn(m.notFound ? tr('iDidIt', lang) : tr('next', lang), m.notFound ? Check : ChevronRight, cb.onNext, 'btn primary') : null,
  );
  body.push(row);
  return h('div', { class: `card${m.notFound ? ' center' : !step.target ? ' dock' : ''}`, role: 'dialog', 'aria-live': 'polite' }, ...body);
}

/** Put the card beside the target: right, left, below, above — whichever fits the viewport. */
export function placeCard(card: HTMLElement, rect: DOMRect | null): void {
  if (card.classList.contains('center') || card.classList.contains('dock')) return;
  const gap = 18;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const cw = card.offsetWidth || 320;
  const ch = card.offsetHeight || 180;
  if (!rect) {
    // Still looking for the target: wait bottom-left.
    card.style.left = '24px';
    card.style.top = `${Math.max(12, vh - ch - 24)}px`;
    return;
  }
  const clampY = (y: number) => Math.max(12, Math.min(vh - ch - 12, y));
  const clampX = (x: number) => Math.max(12, Math.min(vw - cw - 12, x));
  let left: number;
  let top: number;
  if (rect.right + gap + cw < vw) [left, top] = [rect.right + gap, clampY(rect.top - 8)];
  else if (rect.left - gap - cw > 0) [left, top] = [rect.left - gap - cw, clampY(rect.top - 8)];
  else if (rect.bottom + gap + ch < vh) [left, top] = [clampX(rect.left), rect.bottom + gap];
  else [left, top] = [clampX(rect.left), Math.max(12, rect.top - gap - ch)];
  card.style.left = `${Math.round(left)}px`;
  card.style.top = `${Math.round(top)}px`;
}
