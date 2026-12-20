/**
 * One drill / exam question and its answer controls: radios (MCQ, TRUE_FALSE), a text field (FILL_BLANK), up/down buttons
 * (ORDERING) and one select per left entry (MATCHING). Controlled: the parent keeps the answer (display indexes, drillLib.ts).
 * Used by DrillPanel.tsx (one question at a time) and the group exam page (learn/[courseId]/exam.tsx, all at once).
 */
import { useTranslation } from 'next-i18next';
import { ArrowDown, ArrowUp } from 'lucide-react';
import type { DrillAnswer, DrillQuestion } from '../../../../../services/courseMentorDrillService';
import { MentorInline } from '../../MentorMarkdown';
import { moveItem, setPair } from './drillLib';

interface Props {
  question: DrillQuestion;
  answer: DrillAnswer;
  onChange: (answer: DrillAnswer) => void;
  disabled?: boolean;
  /** Heading level text in front of the prompt, e.g. "3 / 20" on the exam page. */
  label?: string;
}

const choiceClass = 'flex items-start gap-2 rounded-xl border border-cdc-border px-3 py-2 cursor-pointer has-[:checked]:border-violet-500 has-[:checked]:bg-violet-50 dark:has-[:checked]:bg-violet-500/10';

export default function DrillQuestionCard({ question: q, answer, onChange, disabled, label }: Props) {
  const { t } = useTranslation('courseMentor');
  const name = `q-${q.itemId}`;

  return (
    <fieldset className="space-y-3 border-none p-0 m-0" disabled={disabled}>
      <legend className="font-bold text-cdc-ink">
        {label && <span className="mr-2 text-xs font-bold text-cdc-muted">{label}</span>}
        <MentorInline text={q.prompt} />
      </legend>

      {(q.type === 'MCQ' || q.type === 'TRUE_FALSE') && (
        <div className="space-y-2" role="radiogroup">
          {(q.options ?? []).map((option, i) => (
            <label key={i} className={choiceClass}>
              <input type="radio" name={name} className="mt-1" checked={answer.choice === i} onChange={() => onChange({ choice: i })} />
              <span className="text-sm text-cdc-ink"><MentorInline text={option} /></span>
            </label>
          ))}
        </div>
      )}

      {q.type === 'FILL_BLANK' && (
        <input
          type="text"
          value={answer.text ?? ''}
          maxLength={200}
          onChange={(e) => onChange({ text: e.target.value })}
          placeholder={t('learn.drill.fillPlaceholder')}
          aria-label={t('learn.drill.fillPlaceholder')}
          className="w-full rounded-xl border border-cdc-border bg-cdc-surface px-3 py-2 text-sm text-cdc-ink"
        />
      )}

      {q.type === 'ORDERING' && (
        <ol className="space-y-2 pl-0 list-none">
          {(answer.order ?? []).map((itemIndex, pos, order) => (
            <li key={itemIndex} className="flex items-center gap-2 rounded-xl border border-cdc-border px-3 py-2">
              <span className="w-6 text-xs font-bold text-cdc-muted">{pos + 1}.</span>
              <span className="flex-1 text-sm text-cdc-ink"><MentorInline text={q.items?.[itemIndex] ?? ''} /></span>
              <button type="button" onClick={() => onChange({ order: moveItem(order, pos, -1) })} disabled={disabled || pos === 0}
                aria-label={t('learn.drill.moveUp')} className="rounded-lg border border-cdc-border bg-cdc-surface p-1 cursor-pointer disabled:opacity-40">
                <ArrowUp className="w-4 h-4" aria-hidden />
              </button>
              <button type="button" onClick={() => onChange({ order: moveItem(order, pos, 1) })} disabled={disabled || pos === order.length - 1}
                aria-label={t('learn.drill.moveDown')} className="rounded-lg border border-cdc-border bg-cdc-surface p-1 cursor-pointer disabled:opacity-40">
                <ArrowDown className="w-4 h-4" aria-hidden />
              </button>
            </li>
          ))}
        </ol>
      )}

      {q.type === 'MATCHING' && (
        <div className="space-y-2">
          {(q.left ?? []).map((leftText, l) => (
            <label key={l} className="flex flex-wrap items-center gap-2 rounded-xl border border-cdc-border px-3 py-2">
              <span className="flex-1 min-w-[8rem] text-sm text-cdc-ink"><MentorInline text={leftText} /></span>
              <select
                value={answer.pairs?.[l] ?? -1}
                onChange={(e) => onChange({ pairs: setPair(answer.pairs ?? (q.left ?? []).map(() => -1), l, Number(e.target.value)) })}
                className="rounded-lg border border-cdc-border bg-cdc-surface px-2 py-1 text-sm text-cdc-ink max-w-full"
              >
                <option value={-1}>{t('learn.drill.matchPick')}</option>
                {(q.right ?? []).map((rightText, r) => <option key={r} value={r}>{rightText}</option>)}
              </select>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}
