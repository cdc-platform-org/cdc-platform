/**
 * Personal Mentor (student) — one lesson: the mentor chat, practice tasks / homework and the "finish
 * lesson" step. Desktop: tasks get the wider column (3/5) and a focus switch that hides the chat so a task or the code editor can use
 * the whole width; phones/tablets: a Chat | Tasks switch instead of one long scroll. The "finish lesson" step that shows the mentor's evaluation. On a BASIC pass the chat is a short daily trial and the lesson ends
 * without an AI evaluation (Backend lessonRunner.ts); pass / limit errors show translated text (mentorErrorKey).
 * Weak-spot loop: wrong answers open a micro-review card (MicroReviewCard) + fresh questions; the weak topics banner is seeded
 * from the server; the course-wide queue lives in reinforcement/ReinforcementPanel.tsx.
 */
import { FormEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { MentorInline, MentorInlineList, MentorMarkdown } from '../MentorMarkdown';
import { plainInline } from './theoryLib';
import { Bot, Send, Loader2, ListChecks, Home, Flag, Award, ClipboardCheck, Target, MessageSquare, Maximize2, Minimize2 } from 'lucide-react';
import {
  LessonSession, MentorTask, GradedTask, MasteryStatus, sendMentorMessage, requestTasks, requestRemedial, finishLesson, apiErrorMessage,
} from '../../../../services/courseMentorService';
import TaskCard from './TaskCard';
import TheoryPanel from './TheoryPanel';
import MicroReviewCard from './reinforcement/MicroReviewCard';
import CreditMeter from '../../../aiCredits/CreditMeter';
import { useAiCredits } from '../../../aiCredits/useAiCredits';
import { MONTHLY_CREDITS } from '../../../aiCredits/aiCreditCosts';
import { isCreditsExhausted } from '../../../../services/aiCreditsService';
import { inputClass } from '../CourseForm';
import { mentorErrorKey } from '../../../../services/mentorPassService';

export default function LessonSessionView({ initial, basic = false }: { initial: LessonSession; basic?: boolean }) {
  const { t } = useTranslation('courseMentor');
  const { t: tc } = useTranslation('aiCredits');
  // Credits are spent on the chat only (holders of the paid AI tools pass); everyone else sees no meter.
  const credits = useAiCredits();
  const [session, setSession] = useState(initial);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<'chat' | 'tasks' | 'test' | 'homework' | 'finish' | null>(null);
  // Adaptive weak-spot loop: topic -> where the student stands now; remedialBusy = the topic being prepared.
  // Seeded from the server (session.weakTopics), so the banner survives a reload; reviews = the latest micro-review per topic.
  const [weak, setWeak] = useState<Record<string, MasteryStatus>>(() => Object.fromEntries((initial.weakTopics ?? []).map((w) => [w.topic, w.status])));
  const [reviews, setReviews] = useState<Record<string, string>>({});
  const [remedialBusy, setRemedialBusy] = useState<string | null>(null);
  // Latest tasks / weak map for async callbacks: two answers or a finished remedial round must never overwrite each other with a stale snapshot.
  const tasksRef = useRef(session.tasks);
  const weakRef = useRef(weak);
  tasksRef.current = session.tasks;
  weakRef.current = weak;
  const [error, setError] = useState<string | null>(null);
  // View: below lg one pane at a time (pane); on lg both side by side unless focus hides the chat.
  const [pane, setPane] = useState<'chat' | 'tasks'>('chat');
  const [focus, setFocus] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const done = session.status === 'COMPLETED';
  const errorText = (err: unknown) => { const key = mentorErrorKey(err); return key ? t(key) : apiErrorMessage(err, t('errors.generic')); };

  useEffect(() => setSession(initial), [initial]);
  // New tasks arrive from a button in the tasks pane, so on a phone the student should land on them, not on the chat.
  const taskCount = useRef(session.tasks.length);
  useEffect(() => {
    if (session.tasks.length > taskCount.current) setPane('tasks');
    taskCount.current = session.tasks.length;
  }, [session.tasks.length]);
  // A block body on purpose: newer browsers return a Promise from scrollIntoView, and an effect must not return one.
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [session.messages.length]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const message = text.trim();
    if (!message) return;
    setBusy('chat');
    setError(null);
    const now = new Date().toISOString();
    setSession((s) => ({ ...s, messages: [...s.messages, { id: `tmp-${now}`, role: 'student', content: message, createdAt: now }] }));
    setText('');
    try {
      const { reply } = await sendMentorMessage(session.id, message);
      setSession((s) => ({ ...s, messages: [...s.messages, { id: `m-${Date.now()}`, role: 'mentor', content: reply, createdAt: new Date().toISOString() }] }));
      void credits.refresh();
    } catch (err) {
      if (isCreditsExhausted(err)) {
        setError(`${tc('exhausted', { limit: MONTHLY_CREDITS })} ${tc('mentorStopped')}`);
        void credits.refresh();
      } else {
        setError(errorText(err));
      }
      setSession((s) => ({ ...s, messages: s.messages.filter((m) => m.createdAt !== now) }));
      setText(message);
    } finally {
      setBusy(null);
    }
  };

  const getTasks = async (homework: boolean, test = false) => {
    setBusy(homework ? 'homework' : test ? 'test' : 'tasks');
    setError(null);
    try {
      const tasks = await requestTasks(session.id, homework, test);
      setSession((s) => ({ ...s, tasks: [...s.tasks, ...tasks] }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const finish = async () => {
    if (!window.confirm(t('learn.confirmFinish'))) return;
    setBusy('finish');
    setError(null);
    try {
      setSession(await finishLesson(session.id));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  // A graded answer updates the task, then the weak-spot loop: once no classwork question is left open (so a 10-question test is
  // not interrupted), every topic still below the bar gets an automatic explanation + extra questions until it is mastered.
  const onTaskUpdated = (task: GradedTask) => {
    const nextTasks = tasksRef.current.map((x) => (x.id === task.id ? task : x));
    tasksRef.current = nextTasks;
    setSession((s) => ({ ...s, tasks: s.tasks.map((x) => (x.id === task.id ? task : x)) }));
    const nextWeak = { ...weakRef.current, ...(task.weakSpot ? { [task.weakSpot.topic]: task.weakSpot.status } : {}) };
    weakRef.current = nextWeak;
    if (task.weakSpot) setWeak(nextWeak);
    const classworkOpen = nextTasks.some((x) => !x.isHomework && x.gradedAt === null);
    if (!classworkOpen && !done) {
      const topics = Object.entries(nextWeak).filter(([, status]) => status !== 'MASTERED').map(([topic]) => topic).slice(0, 2);
      void topics.reduce((p, topic) => p.then(() => runRemedial(topic)), Promise.resolve());
    }
  };

  const runRemedial = async (topic: string) => {
    setRemedialBusy(topic);
    try {
      const r = await requestRemedial(session.id, topic);
      const review = r.remediation?.explanation ?? r.explanation;
      if (review) setReviews((m) => ({ ...m, [topic]: review }));
      const knownIds = new Set(tasksRef.current.map((x) => x.id));
      tasksRef.current = [...tasksRef.current, ...r.tasks.filter((x) => !knownIds.has(x.id))];
      setSession((s) => {
        const known = new Set(s.tasks.map((x) => x.id));
        const now = new Date().toISOString();
        return {
          ...s,
          tasks: [...s.tasks, ...r.tasks.filter((x) => !known.has(x.id))],
          messages: r.explanation ? [...s.messages, { id: `r-${Date.now()}`, role: 'mentor', content: r.explanation, createdAt: now }] : s.messages,
        };
      });
    } catch {
      // Out of practice rounds / limits: the topic stays listed as weak for the teacher; the student can continue the lesson.
    } finally {
      setRemedialBusy(null);
    }
  };
  const hasHomework = session.tasks.some((x) => x.isHomework);
  const classTasks = session.tasks.filter((x) => !x.isHomework);
  const homework = session.tasks.filter((x) => x.isHomework);

  return (
    <>
    <TheoryPanel sessionId={session.id} lessonTitle={session.lesson.title} />
    <div role="tablist" aria-label={t('learn.view.label')} className="lg:hidden mb-3 grid grid-cols-2 gap-1 rounded-xl border border-cdc-border bg-cdc-surface p-1">
      {(['chat', 'tasks'] as const).map((p) => (
        <button key={p} type="button" role="tab" aria-selected={pane === p} onClick={() => setPane(p)}
          className={`inline-flex items-center justify-center gap-2 rounded-lg border-none px-3 py-2 text-sm font-bold cursor-pointer ${pane === p ? 'bg-cdc-primary text-white' : 'bg-transparent text-cdc-ink'}`}>
          {p === 'chat' ? <MessageSquare className="w-4 h-4" aria-hidden /> : <ListChecks className="w-4 h-4" aria-hidden />}
          {t(`learn.view.${p}`)}{p === 'tasks' && session.tasks.length > 0 && ` (${session.tasks.length})`}
        </button>
      ))}
    </div>
    <div className={`grid gap-6 ${focus ? '' : 'lg:grid-cols-[minmax(300px,2fr)_minmax(0,3fr)]'}`}>
      {/* Chat */}
      <section className={`rounded-2xl border border-cdc-border bg-cdc-surface flex-col min-h-[60vh] max-h-[80vh] ${pane === 'chat' ? 'flex' : 'hidden'} ${focus ? 'lg:hidden' : 'lg:flex'}`}>
        <div className="flex-1 overflow-y-auto p-4 space-y-4" aria-live="polite">
          {session.messages.map((m) => (
            <div key={m.id} className={m.role === 'student' ? 'flex justify-end' : 'flex gap-2'}>
              {m.role === 'mentor' && <Bot className="w-6 h-6 shrink-0 text-cdc-primary mt-1" aria-hidden />}
              <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${m.role === 'student' ? 'bg-cdc-primary text-white' : 'bg-cdc-bg text-cdc-ink border border-cdc-border'}`}>
                {m.role === 'mentor' ? <MentorMarkdown text={m.content} /> : <p className="whitespace-pre-wrap">{m.content}</p>}
              </div>
            </div>
          ))}
          {busy === 'chat' && <p className="inline-flex items-center gap-2 text-sm text-cdc-muted"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t('learn.mentorTyping')}</p>}
          <div ref={endRef} />
        </div>
        {!done && credits.status?.metered && (
          <div className="border-t border-cdc-border p-3 pb-0">
            <CreditMeter status={credits.status} note={tc('mentorNote')} compact />
          </div>
        )}
        {!done && basic && <p className="border-t border-cdc-border px-3 pt-2 text-xs text-cdc-muted">{t('pass.basicChatNote')}</p>}
        {!done && (
          <form onSubmit={send} className="border-t border-cdc-border p-3 flex gap-2">
            <textarea className={`${inputClass} resize-none min-w-0`} rows={2} value={text} placeholder={t('learn.chatPlaceholder')} aria-label={t('learn.chatPlaceholder')}
              onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(e); } }} />
            <button type="submit" disabled={!!busy || !text.trim()} aria-label={t('learn.send')}
              className="shrink-0 rounded-xl bg-cdc-primary px-4 text-white border-none cursor-pointer disabled:opacity-60">
              <Send className="w-4 h-4" aria-hidden />
            </button>
          </form>
        )}
      </section>

      {/* Tasks + finish */}
      <section className={`min-w-0 space-y-4 ${pane === 'tasks' ? 'block' : 'hidden'} lg:block`}>
        {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
        {done && !session.evaluation && basic && <p className="text-sm text-cdc-muted">{t('pass.basicNoEvaluation')}</p>}
        {done && session.evaluation && (
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 p-4 text-sm text-emerald-950 dark:text-emerald-100 space-y-2">
            <p className="inline-flex items-center gap-2 font-extrabold"><Award className="w-5 h-5" aria-hidden />{t('learn.lessonDone')}{session.score !== null && ` · ${Math.round(session.score)}/100`}</p>
            <MentorMarkdown text={session.evaluation.summary} />
            {session.evaluation.strengths.length > 0 && <p><span className="font-bold">{t('learn.strengths')}:</span> <MentorInlineList items={session.evaluation.strengths} /></p>}
            {session.evaluation.struggles.length > 0 && <p><span className="font-bold">{t('learn.struggles')}:</span> <MentorInlineList items={session.evaluation.struggles} /></p>}
            {session.evaluation.nextSteps.length > 0 && <p><span className="font-bold">{t('learn.nextSteps')}:</span> <MentorInlineList items={session.evaluation.nextSteps} /></p>}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {!done && (
            <button type="button" onClick={() => getTasks(false)} disabled={!!busy}
              className="inline-flex items-center gap-2 rounded-xl bg-cdc-primary px-4 py-2.5 text-sm font-bold text-white border-none cursor-pointer disabled:opacity-60">
              {busy === 'tasks' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <ListChecks className="w-4 h-4" aria-hidden />}{t('learn.getTasks')}
            </button>
          )}
          {!done && (
            <button type="button" onClick={() => getTasks(false, true)} disabled={!!busy}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-cdc-ink bg-cdc-surface border border-cdc-border cursor-pointer disabled:opacity-60">
              {busy === 'test' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <ClipboardCheck className="w-4 h-4" aria-hidden />}{t('learn.getTest')}
            </button>
          )}
          {!hasHomework && (
            <button type="button" onClick={() => getTasks(true)} disabled={!!busy}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-cdc-ink bg-cdc-surface border border-cdc-border cursor-pointer disabled:opacity-60">
              {busy === 'homework' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Home className="w-4 h-4" aria-hidden />}{t('learn.getHomework')}
            </button>
          )}
          {!done && (
            <button type="button" onClick={finish} disabled={!!busy}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-emerald-700 dark:text-emerald-300 bg-transparent border border-emerald-300 cursor-pointer disabled:opacity-60">
              {busy === 'finish' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Flag className="w-4 h-4" aria-hidden />}{t('learn.finish')}
            </button>
          )}
          <button type="button" onClick={() => setFocus((v) => !v)} aria-pressed={focus}
            className="hidden lg:inline-flex ml-auto items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-cdc-ink bg-cdc-surface border border-cdc-border cursor-pointer">
            {focus ? <Minimize2 className="w-4 h-4" aria-hidden /> : <Maximize2 className="w-4 h-4" aria-hidden />}{focus ? t('learn.view.focusOff') : t('learn.view.focusOn')}
          </button>
        </div>

        {(remedialBusy || Object.keys(weak).length > 0) && (
          <div className="rounded-xl border border-violet-200 dark:border-violet-500/30 bg-violet-50 dark:bg-violet-500/10 p-3 text-sm text-violet-900 dark:text-violet-100 space-y-1" role="status">
            <p className="inline-flex items-center gap-2 font-extrabold"><Target className="w-4 h-4" aria-hidden />{t('learn.weakTitle')}</p>
            {remedialBusy && <p className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t('learn.weakGenerating', { topic: plainInline(remedialBusy) })}</p>}
            <ul className="list-disc pl-5">
              {Object.entries(weak).map(([topic, status]) => <li key={topic}><MentorInline text={topic} />: <strong>{t(`learn.weakStatus.${status}`)}</strong></li>)}
            </ul>
            <p className="text-xs opacity-80">{t('learn.reinforce.bannerHint')}</p>
          </div>
        )}
        {Object.entries(reviews).map(([topic, explanation]) => <MicroReviewCard key={topic} topic={topic} status={weak[topic]} explanation={explanation} />)}
        {/* Reinforcement questions stay answerable after the lesson ended (Backend submitTask allows isRemedial). */}
        {classTasks.length > 0 && <ul className="space-y-3">{classTasks.map((task) => <TaskCard key={task.id} task={task} disabled={done && !task.isRemedial} onUpdated={onTaskUpdated} />)}</ul>}
        {homework.length > 0 && (
          <>
            <h3 className="font-extrabold text-cdc-ink pt-2">{t('learn.homework')}</h3>
            <ul className="space-y-3">{homework.map((task) => <TaskCard key={task.id} task={task} disabled={false} onUpdated={onTaskUpdated} />)}</ul>
          </>
        )}
      </section>
    </div>
    </>
  );
}
