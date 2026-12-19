/**
 * Personal Mentor (student) — "გასამტკიცებელი მასალა": the course-wide reinforcement queue and the before/after progress.
 * Every wrong answer puts its topic here (Backend topicMastery.ts); the learner opens a topic, reads the micro-review
 * (MicroReviewCard) and answers fresh questions (TaskCard) until two good answers in a row mark it as mastered. Works for
 * finished lessons too (Backend remedialService.practiceWeakTopic, capped per day). The list lives on the server, so it
 * survives reloads and spans lessons. Shown on the course page (pages/dashboard/tools/course-mentor/learn/[courseId].tsx).
 */
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { Target, Loader2, RotateCcw, TrendingUp, PartyPopper } from 'lucide-react';
import { GradedTask, MentorTask, RemedialRound, apiErrorMessage } from '../../../../../services/courseMentorService';
import { MasteryTopic, MasteryView, getMyMastery, practiceWeakTopic } from '../../../../../services/courseMentorMasteryService';
import { mentorErrorKey } from '../../../../../services/mentorPassService';
import TaskCard from '../TaskCard';
import MicroReviewCard from './MicroReviewCard';
import { MentorInline } from '../../MentorMarkdown';
import MasteryBars from './MasteryBars';
import { STATUS_TONE, queueOf } from './masteryLib';

// Refusals of the practice endpoint that have their own wording here (the rest go through the shared mentor error keys).
const LOCAL_CODES = new Set(['REVIEW_DAILY_LIMIT', 'REMEDIAL_LIMIT', 'NO_LESSON', 'NOT_WEAK', 'ROUND_IN_PROGRESS']);

interface Active { masteryId: string; topic: string; round: RemedialRound; tasks: MentorTask[] }

export default function ReinforcementPanel({ courseId, canPractice }: { courseId: string; canPractice: boolean }) {
  const { t } = useTranslation('courseMentor');
  const { locale } = useRouter();
  const [view, setView] = useState<MasteryView | null>(null);
  const [active, setActive] = useState<Active | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cheer, setCheer] = useState<string | null>(null);

  const load = useCallback(() => getMyMastery(courseId).then(setView).catch((err) => setError(apiErrorMessage(err, t('errors.load')))), [courseId, t]);
  useEffect(() => { load(); }, [load]);

  const errorText = (err: unknown) => {
    const code = (err as { response?: { data?: { code?: string } } })?.response?.data?.code;
    if (code && LOCAL_CODES.has(code)) return t(`learn.reinforce.errors.${code}`);
    const key = mentorErrorKey(err);
    return key ? t(key) : apiErrorMessage(err, t('errors.generic'));
  };

  const practice = async (item: MasteryTopic) => {
    setBusy(item.id);
    setError(null);
    setCheer(null);
    try {
      const round = await practiceWeakTopic(courseId, item.id);
      setActive({ masteryId: item.id, topic: item.topic, round, tasks: round.tasks });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  // Each answer moves the topic's status on the server; the list and the bars are re-read so before/after stays true.
  const onTaskUpdated = (task: GradedTask) => {
    setActive((a) => (a ? { ...a, tasks: a.tasks.map((x) => (x.id === task.id ? task : x)) } : a));
    if (task.weakSpot?.status === 'MASTERED') setCheer(task.weakSpot.topic);
    load();
  };

  if (!view) {
    return error ? <p role="alert" className="text-sm font-semibold text-red-600">{error}</p> : null;
  }
  const queue = queueOf(view.topics);
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(locale) : '');
  const activeTopic = active ? view.topics.find((x) => x.id === active.masteryId) : undefined;
  const roundDone = !!active && active.tasks.every((x) => x.gradedAt !== null);
  // A topic mastered during this round stays on screen (with its answered questions) until the page is left.
  const shown = activeTopic && !queue.includes(activeTopic) ? [...queue, activeTopic] : queue;

  return (
    <section className="rounded-2xl border border-cdc-border bg-cdc-surface p-4 md:p-5 mb-4 space-y-4" aria-labelledby="reinforce-title">
      <div>
        <h3 id="reinforce-title" className="inline-flex items-center gap-2 font-extrabold text-cdc-ink"><Target className="w-5 h-5 text-violet-600" aria-hidden />{t('learn.reinforce.title')}</h3>
        <p className="text-sm text-cdc-muted mt-1">{t('learn.reinforce.subtitle')}</p>
      </div>
      {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
      {cheer && <p role="status" className="inline-flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 px-3 py-2 text-sm font-bold text-emerald-800 dark:text-emerald-200"><PartyPopper className="w-4 h-4" aria-hidden />{t('learn.reinforce.masteredCheer', { topic: cheer })}</p>}

      {shown.length === 0 ? <p className="text-sm text-cdc-muted">{t('learn.reinforce.empty')}</p> : (
        <ul className="space-y-3">
          {shown.map((item) => (
            <li key={item.id} className="rounded-xl border border-cdc-border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-cdc-ink"><MentorInline text={item.topic} /></span>
                <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${STATUS_TONE[item.status]}`}>{t(`learn.weakStatus.${item.status}`)}</span>
                <span className="text-xs text-cdc-muted">{t('learn.reinforce.scores', { first: item.firstScore === null ? '—' : Math.round(item.firstScore), now: item.currentScore === null ? '—' : Math.round(item.currentScore) })}</span>
              </div>
              <p className="text-xs text-cdc-muted mt-1">
                {item.sourceLesson && t('learn.reinforce.fromLesson', { n: item.sourceLesson.position, title: item.sourceLesson.title })}
                {item.firstFailedAt && <> · {t('learn.reinforce.firstFailed', { date: date(item.firstFailedAt) })}</>}
              </p>
              {item.missed.length > 0 && (
                <div className="mt-2 text-xs text-cdc-ink">
                  <span className="font-bold">{t('learn.reinforce.missedTitle')}</span>
                  <ul className="list-disc pl-5">{item.missed.map((q, i) => <li key={i}><MentorInline text={q} /></li>)}</ul>
                </div>
              )}
              {active?.masteryId !== item.id && (
                <button type="button" onClick={() => practice(item)} disabled={!canPractice || busy !== null} title={canPractice ? undefined : t('learn.reinforce.needPass')}
                  className="mt-3 inline-flex items-center gap-2 rounded-xl bg-cdc-primary px-4 py-2 text-sm font-bold text-white border-none cursor-pointer disabled:opacity-60">
                  {busy === item.id ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <RotateCcw className="w-4 h-4" aria-hidden />}
                  {busy === item.id ? t('learn.reinforce.preparing') : t('learn.reinforce.practice')}
                </button>
              )}
              {active?.masteryId === item.id && (
                <div className="mt-3 space-y-3">
                  {active.round.remediation && <MicroReviewCard topic={active.topic} status={activeTopic?.status} explanation={active.round.remediation.explanation} />}
                  <ul className="space-y-3">{active.tasks.map((task) => <TaskCard key={task.id} task={task} disabled={false} onUpdated={onTaskUpdated} />)}</ul>
                  {roundDone && activeTopic && activeTopic.status !== 'MASTERED' && (
                    <button type="button" onClick={() => practice(activeTopic)} disabled={busy !== null}
                      className="inline-flex items-center gap-2 rounded-xl border border-cdc-border bg-cdc-surface px-4 py-2 text-sm font-bold text-cdc-ink cursor-pointer disabled:opacity-60">
                      {busy === activeTopic.id ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <RotateCcw className="w-4 h-4" aria-hidden />}{t('learn.reinforce.nextRound')}
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {!canPractice && queue.length > 0 && <p className="text-xs text-cdc-muted">{t('learn.reinforce.needPass')}</p>}

      {view.topics.length > 0 && (
        <details className="rounded-xl border border-cdc-border p-3">
          <summary className="cursor-pointer inline-flex items-center gap-2 font-bold text-sm text-cdc-ink"><TrendingUp className="w-4 h-4" aria-hidden />{t('learn.reinforce.progressTitle')}</summary>
          <div className="mt-3"><MasteryBars view={view} /></div>
        </details>
      )}
    </section>
  );
}
