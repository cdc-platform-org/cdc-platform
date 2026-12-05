/**
 * Practice card shown after a lesson's steps: the task, "Check", and escalating help:
 *   1..n  hint texts  ->  "Show me where" (the hand plays practice.showWhere)
 *   ->  the answer with an explanation and a similar task.
 * A failed check shows the matching common-mistake explanation when there is one.
 * Checking logic is practice/checker.ts; reading the sheet is practice/excelDom.ts.
 */
import { Check, CircleCheck, Eye, Lightbulb, X, type IconNode } from 'lucide';
import type { Lang, Lesson, LessonStep } from '../lessons/types';
import { t } from '../lessons';
import { tr } from '../shared/i18n';
import { markProgress } from '../shared/storage';
import { getOverlay, h, icon } from '../engine/overlay';
import { resolveTarget } from '../engine/resolver';
import { checkPractice, type SheetSnapshot } from '../practice/checker';
import { readFormulaBar, readNameBox, readPressed } from '../practice/excelDom';

export function snapshot(lesson: Lesson): SheetSnapshot {
  const c = lesson.practice?.check;
  return {
    selectedCell: readNameBox(),
    formulaBarText: readFormulaBar(),
    buttonPressed: c?.type === 'buttonPressed' ? readPressed(c.button) : undefined,
    elementExists: c?.type === 'elementExists' ? !!resolveTarget(c.target) : undefined,
  };
}

export function openPractice(lesson: Lesson, lang: Lang, playSteps: (steps: LessonStep[], onDone: () => void) => void): void {
  const p = lesson.practice;
  if (!p) return;
  const ov = getOverlay();
  let help = 0; // how far the learner has escalated
  let card: HTMLElement | null = null;
  const lines: Array<{ text: string; ok?: boolean }> = [];

  const btn = (label: string, ico: IconNode, onclick: () => void, cls = 'btn') => h('button', { class: cls, type: 'button', onclick }, icon(ico), label);

  const escalate = () => {
    if (help < p.hints.length) {
      lines.push({ text: t(p.hints[help], lang) });
      help++;
    } else if (help === p.hints.length && p.showWhere?.length) {
      help++;
      close();
      // The practice card comes back (with its hints so far) when the hand is done.
      playSteps(p.showWhere, () => render());
      return;
    } else {
      help = p.hints.length + 2;
      if (p.answer) lines.push({ text: `${tr('answer', lang)}: ${t(p.answer, lang)}` });
      if (p.explanation) lines.push({ text: t(p.explanation, lang) });
      if (p.similarTask) lines.push({ text: `${tr('similar', lang)}: ${t(p.similarTask, lang)}` });
    }
    render();
  };

  const helpLabel = () => (help < p.hints.length ? tr('needHelp', lang) : help === p.hints.length && p.showWhere?.length ? tr('showMeWhere', lang) : tr('showAnswer', lang));
  const helpIcon = () => (help < p.hints.length ? Lightbulb : Eye);

  const pass = async () => {
    lines.push({ text: tr('passed', lang), ok: true });
    await markProgress(lesson.id, { practicePassed: true });
    render(true);
  };

  const doCheck = () => {
    const res = checkPractice(p.check, snapshot(lesson), p.commonMistakes);
    switch (res.status) {
      case 'pass':
      case 'manual':
        return void pass();
      case 'wrongCell':
        lines.push({ text: `${tr('selectCellFirst', lang)} ${res.expectedCell}.` });
        break;
      case 'unreadable':
        lines.push({ text: tr('cantRead', lang) });
        break;
      case 'fail':
        lines.push({ text: res.mistake ? t(res.mistake.explain, lang) : tr('notYet', lang) });
        break;
    }
    render();
  };

  const close = () => {
    card?.remove();
    card = null;
  };

  const render = (done = false) => {
    const recent = lines.slice(-3);
    const next = h(
      'div',
      { class: 'card dock', role: 'dialog', 'aria-live': 'polite' },
      h('div', { class: 'eyebrow' }, h('span', {}, `${tr('practice', lang)} · ${t(lesson.title, lang)}`)),
      h('p', { class: 'text' }, t(p.task, lang)),
      ...recent.map((l) => h('div', { class: `hint${l.ok ? ' ok' : ''}`, role: 'status' }, icon(l.ok ? CircleCheck : Lightbulb), l.text)),
      h(
        'div',
        { class: 'row' },
        done ? null : btn(helpLabel(), helpIcon(), escalate),
        h('span', { class: 'grow' }),
        h('button', { class: 'btn icon', type: 'button', title: tr('close', lang), 'aria-label': tr('close', lang), onclick: close }, icon(X)),
        done ? null : btn(p.check.type === 'manual' ? tr('iDidIt', lang) : tr('check', lang), Check, doCheck, 'btn primary'),
      ),
    );
    if (card) card.replaceWith(next);
    else ov.layer.append(next);
    card = next;
  };

  render();
}
