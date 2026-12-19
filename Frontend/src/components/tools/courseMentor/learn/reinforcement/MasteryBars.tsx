/**
 * Before vs after per topic (weak-points & mastery loop): the first graded answer next to where the learner stands now,
 * the points gained, and every graded answer as a small dot (red = under the mastery bar, green = at or above it).
 * Used by the student's reinforcement panel (ReinforcementPanel.tsx) and the teacher's student report (StudentsPanel.tsx).
 * Data: Backend services/courseMentorAgent/reinforcementService.ts (MasteryView). Pure helpers: masteryLib.ts.
 */
import { useTranslation } from 'next-i18next';
import type { MasteryView, MasteryTopic } from '../../../../../services/courseMentorMasteryService';
import { MentorInline } from '../../MentorMarkdown';
import { MASTERY_BAR, STATUS_TONE, barPercent, scoreDelta } from './masteryLib';

function Bar({ label, score, tone }: { label: string; score: number | null; tone: string }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-20 shrink-0 text-cdc-muted">{label}</span>
      <div className="h-2.5 flex-1 rounded-full bg-cdc-bg border border-cdc-border overflow-hidden">
        <div className={`h-full ${tone}`} style={{ width: `${barPercent(score)}%` }} />
      </div>
      <span className="w-8 text-right font-bold text-cdc-ink">{score === null ? '—' : Math.round(score)}</span>
    </div>
  );
}

function TopicRow({ topic }: { topic: MasteryTopic }) {
  const { t } = useTranslation('courseMentor');
  const delta = scoreDelta(topic.firstScore, topic.currentScore);
  return (
    <li className="rounded-xl border border-cdc-border p-3">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <span className="font-bold text-sm text-cdc-ink"><MentorInline text={topic.topic} /></span>
        <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${STATUS_TONE[topic.status]}`}>{t(`learn.weakStatus.${topic.status}`)}</span>
        {delta !== null && delta !== 0 && (
          <span className={`text-xs font-bold ${delta > 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'}`}>
            {t('learn.reinforce.points', { value: delta > 0 ? `+${delta}` : String(delta) })}
          </span>
        )}
      </div>
      <div className="space-y-1">
        <Bar label={t('learn.reinforce.first')} score={topic.firstScore} tone="bg-red-400 dark:bg-red-500" />
        <Bar label={t('learn.reinforce.now')} score={topic.currentScore} tone={topic.status === 'MASTERED' ? 'bg-emerald-500' : 'bg-amber-400'} />
      </div>
      {topic.history.length > 1 && (
        <ol className="mt-2 flex flex-wrap gap-1" aria-label={t('learn.reinforce.history')}>
          {topic.history.map((h, i) => (
            <li key={i} title={`${h.score} · ${new Date(h.at).toLocaleDateString()}`}
              className={`h-2.5 w-2.5 rounded-sm ${h.score >= MASTERY_BAR ? 'bg-emerald-500' : 'bg-red-400'}`} />
          ))}
        </ol>
      )}
    </li>
  );
}

export default function MasteryBars({ view }: { view: MasteryView }) {
  const { t } = useTranslation('courseMentor');
  const struggled = view.topics.filter((x) => x.everWeak);
  const strengths = view.topics.filter((x) => !x.everWeak);
  const s = view.summary;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 text-xs font-bold">
        <span className={`rounded-md px-2 py-1 ${STATUS_TONE.WEAK}`}>{t('learn.reinforce.summary.weak', { count: s.weak })}</span>
        <span className={`rounded-md px-2 py-1 ${STATUS_TONE.PRACTICING}`}>{t('learn.reinforce.summary.practicing', { count: s.practicing })}</span>
        <span className={`rounded-md px-2 py-1 ${STATUS_TONE.MASTERED}`}>{t('learn.reinforce.summary.mastered', { count: s.masteredAfterWeak })}</span>
        <span className="rounded-md px-2 py-1 bg-cdc-bg text-cdc-muted border border-cdc-border">{t('learn.reinforce.summary.strong', { count: s.strong })}</span>
      </div>
      {s.firstAverage !== null && s.currentAverage !== null && (
        <p className="text-sm text-cdc-ink">{t('learn.reinforce.averages', { first: s.firstAverage, now: s.currentAverage })}</p>
      )}
      {struggled.length > 0 ? <ul className="space-y-2">{struggled.map((x) => <TopicRow key={x.id} topic={x} />)}</ul>
        : <p className="text-sm text-cdc-muted">{t('learn.reinforce.noStruggles')}</p>}
      {strengths.length > 0 && (
        <div>
          <p className="text-xs font-extrabold text-cdc-muted uppercase mb-1">{t('learn.reinforce.strengthsTitle')}</p>
          <ul className="flex flex-wrap gap-1.5">
            {strengths.map((x) => <li key={x.id} className="rounded-md bg-cdc-bg border border-cdc-border px-2 py-0.5 text-xs text-cdc-ink"><MentorInline text={x.topic} /></li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
