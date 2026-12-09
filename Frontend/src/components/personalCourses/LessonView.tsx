/**
 * "Lego Aia" - one lesson at /dashboard/my-learning/lessons/[lessonId]: the lesson Aia wrote (opened with one click, one AI call, kept
 * for good), the key points, the practice task, the self-check quiz, "mark as done", previous / next, and the personal mentor on the side.
 * The server decides access: a locked course answers 403 LOCKED (shown as a notice with the way back), a finished course is read-only.
 * Lesson text is plain text from the model: it is rendered as text, never as HTML.
 * A graphic-design lesson (Photoshop, Illustrator, logo, vector) gets a button that opens the Design Studio
 * in the matching mode with the Aia guided tour, handing over the practice task (studio/DesignStudio/tour); a web-programming
 * lesson (HTML, CSS, JavaScript) gets the Code Studio button instead (courses/codeStudio/codeLesson.ts).
 * Every lesson has Aia's page tour (LessonTour.tsx): it starts once by itself, then from the "Aia guide" button.
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { Compass } from 'lucide-react';
import { LessonView as LessonData, getLesson, openLesson, problemOf, setLessonDone } from '../../services/personalCourseService';
import { CARD_CLASS } from '../dashboard/home/dashboardShared';
import MentorPanel from './MentorPanel';
import OpenQuestionsBlock from './OpenQuestionsBlock';
import PracticeBlock from './PracticeBlock';
import QuizBlock from './QuizBlock';
import LessonTour, { lessonTourNotSeen } from './LessonTour';
import { errorText, InlineMarkdown } from './shared';
import { designStudioModeFor } from '../studio/DesignStudio/tour/designLesson';
import { isCodeLesson } from '../courses/codeStudio/codeLesson';
import VoicePracticeButton from '../englishVoice/VoicePracticeButton';

export default function LessonView({ lessonId }: { lessonId: string }) {
  const { t } = useTranslation('personalCourses');
  const [data, setData] = useState<LessonData | null>(null);
  const [locked, setLocked] = useState(false);
  const [failed, setFailed] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [courseDone, setCourseDone] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await getLesson(lessonId));
      setLocked(false);
      setFailed(false);
    } catch (err) {
      if (problemOf(err).code === 'LOCKED') setLocked(true);
      else setFailed(true);
    }
  }, [lessonId]);
  useEffect(() => {
    setData(null);
    setCourseDone(false);
    setTourOpen(false);
    void load();
  }, [load]);

  // The page tour starts by itself the first time a learner sees an opened lesson (on this device).
  const hasContent = !!data?.content;
  useEffect(() => {
    if (hasContent && lessonTourNotSeen()) setTourOpen(true);
  }, [hasContent]);

  async function open() {
    setOpening(true);
    setError(null);
    try {
      setData(await openLesson(lessonId));
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setOpening(false);
    }
  }

  async function toggleDone(done: boolean) {
    setError(null);
    try {
      const result = await setLessonDone(lessonId, done);
      setCourseDone(result.courseCompleted);
      await load();
    } catch (err) {
      setError(errorText(t, err));
    }
  }

  if (locked) {
    return (
      <div className={`${CARD_CLASS} p-6 text-center`}>
        <p className="font-bold text-cdc-ink">{t('lesson.lockedTitle')}</p>
        <Link href="/dashboard/my-learning" className="vip-btn-primary mt-3 inline-block no-underline">{t('back')}</Link>
      </div>
    );
  }
  if (failed && !data) {
    return (
      <div className={`${CARD_CLASS} p-6 text-center`}>
        <p className="text-sm text-cdc-muted">{t('loadFailed')}</p>
        <button type="button" onClick={() => void load()} className="vip-btn-primary mt-3 cursor-pointer">{t('retry')}</button>
      </div>
    );
  }
  if (!data) return <p className="text-sm text-cdc-muted">{t('loading')}</p>;

  const { lesson, course, content, readOnly } = data;
  const base = '/dashboard/my-learning/lessons';
  const studioMode = content
    ? designStudioModeFor([content.practice.title, content.practice.instructions, lesson.title, lesson.objective, lesson.moduleTitle, course.title])
    : null;
  const codeLesson = !!content && !studioMode && isCodeLesson([content.practice.title, content.practice.instructions, lesson.title, lesson.objective, lesson.moduleTitle, course.title]);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 space-y-5">
        <div>
          <Link href={`/dashboard/my-learning/${course.id}`} className="text-xs font-bold text-cdc-primary-ink no-underline hover:underline">← {course.title}</Link>
          <p className="mt-2 text-xs font-semibold text-cdc-muted">{t('lesson.of', { n: lesson.number, total: lesson.total })} · {lesson.moduleTitle} · {t('overview.minutes', { n: lesson.minutes })}</p>
          <div className="mt-1 flex flex-wrap items-start justify-between gap-2">
            <h1 className="text-2xl font-extrabold text-cdc-ink">{lesson.title}</h1>
            {content && (
              <div className="flex flex-wrap gap-2">
                <VoicePracticeButton source={{ kind: 'PERSONAL', lessonId: lesson.id }} texts={[course.title, course.goal, lesson.moduleTitle, lesson.title]} disabled={readOnly} />
              <button type="button" onClick={() => setTourOpen(true)} className="vip-btn-secondary inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-sm">
                <Compass className="h-4 w-4" aria-hidden />
                {t('lessonTour.guide')}
              </button>
              </div>
            )}
          </div>
          {lesson.objective && <p className="mt-1 text-sm text-cdc-muted">{lesson.objective}</p>}
        </div>

        {readOnly && <p className="rounded-xl bg-cdc-primary-soft p-3 text-sm text-cdc-primary-ink">{t('lesson.readOnly')}</p>}
        {courseDone && <p role="status" className="rounded-xl bg-green-50 p-3 text-sm font-bold text-green-800">{t('lesson.courseDone')}</p>}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

        {!content ? (
          <div className={`${CARD_CLASS} p-6 text-center`}>
            {opening ? (
              <div role="status" aria-live="polite">
                <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-4 border-cdc-primary-soft border-t-cdc-primary" aria-hidden="true" />
                <p className="font-bold text-cdc-ink">{t('lesson.starting')}</p>
                <p className="text-sm text-cdc-muted">{t('lesson.startingHint')}</p>
              </div>
            ) : (
              !readOnly && <button type="button" onClick={open} className="vip-btn-primary cursor-pointer">{t('lesson.start')}</button>
            )}
          </div>
        ) : (
          <>
            <div data-lesson-tour="explanation" className={`${CARD_CLASS} p-5`}>
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-cdc-ink"><InlineMarkdown text={content.explanation} /></p>
            </div>
            <section aria-labelledby="pc-points" data-lesson-tour="keyPoints">
              <h2 id="pc-points" className="mb-2 text-base font-extrabold text-cdc-ink">{t('lesson.keyPoints')}</h2>
              <ul className="list-disc space-y-1 pl-5 text-sm text-cdc-ink">
                {content.keyPoints.map((p, i) => <li key={i}><InlineMarkdown text={p} /></li>)}
              </ul>
            </section>
            <PracticeBlock practice={content.practice} studioMode={studioMode} codeLessonId={codeLesson && !readOnly ? lesson.id : null} />
            <div data-lesson-tour="quiz">
              <QuizBlock key={lesson.id} lessonId={lesson.id} questions={content.quiz} disabled={readOnly} bestScore={lesson.quizScore} onAttempt={() => void load()} />
            </div>
            <OpenQuestionsBlock key={`${lesson.id}-open`} lessonId={lesson.id} questions={content.openQuestions ?? []} disabled={readOnly} />
            {!readOnly && (
              <button type="button" data-lesson-tour="done" onClick={() => void toggleDone(!lesson.completed)} className={`${lesson.completed ? 'vip-btn-secondary' : 'vip-btn-primary'} cursor-pointer`}>
                {lesson.completed ? t('lesson.markUndone') : t('lesson.markDone')}
              </button>
            )}
          </>
        )}

        <nav className="flex flex-wrap items-center justify-between gap-2 border-t border-cdc-border pt-4" aria-label={t('overview.modules')}>
          {lesson.prevId ? <Link href={`${base}/${lesson.prevId}`} className="vip-btn-secondary no-underline">← {t('lesson.prev')}</Link> : <span />}
          <Link href={`/dashboard/my-learning/${course.id}`} className="text-sm font-semibold text-cdc-muted no-underline hover:underline">{t('lesson.backToCourse')}</Link>
          {lesson.nextId ? <Link href={`${base}/${lesson.nextId}`} className="vip-btn-secondary no-underline">{t('lesson.next')} →</Link> : <span />}
        </nav>
      </div>

      <div data-lesson-tour="mentor" className="lg:sticky lg:top-4 lg:self-start">
        {/* key: switching to another lesson starts a fresh panel with that lesson's own chat */}
        <MentorPanel key={lesson.id + (content ? '-open' : '-closed')} lessonId={lesson.id} initial={data.messages} disabled={readOnly || !content} />
      </div>
      {tourOpen && content && <LessonTour key={lesson.id} onClose={() => setTourOpen(false)} />}
    </div>
  );
}
