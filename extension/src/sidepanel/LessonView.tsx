/**
 * One lesson in the side panel: start it on the active Office tab (background routes it to
 * the editor frame), or — when no Office page is open — open the app and read the steps here.
 */
import { useState } from 'react';
import { ArrowLeft, CircleCheck, ExternalLink, Keyboard, MousePointerClick, Play, Target } from 'lucide-react';
import { t } from '../lessons';
import type { Lang, Lesson } from '../lessons/types';
import { send, type StartResult } from '../shared/messages';
import type { LessonProgress } from '../shared/storage';
import { APP_LABEL, s } from './strings';

export function LessonView({ lesson, lang, progress, onBack }: { lesson: Lesson; lang: Lang; progress?: LessonProgress; onBack: () => void }) {
  const [status, setStatus] = useState<'idle' | 'started' | 'noPage'>('idle');

  const start = async () => {
    const res = await send<StartResult>({ type: 'startLesson', lessonId: lesson.id, lang }).catch(() => ({ ok: false, reason: 'noContentScript' }) as StartResult);
    setStatus(res.ok ? 'started' : 'noPage');
  };

  return (
    <article className="lessonView">
      <button type="button" className="link" onClick={onBack}>
        <ArrowLeft size={16} aria-hidden="true" /> {s('back', lang)}
      </button>
      <p className="kicker">{t(APP_LABEL[lesson.app], lang)}</p>
      <h1>{t(lesson.title, lang)}</h1>
      <p className="muted">{t(lesson.summary, lang)}</p>

      <div className="actions">
        <button type="button" className="primary" onClick={() => void start()}>
          <Play size={16} aria-hidden="true" /> {s('start', lang)}
        </button>
        {lesson.startUrl && (
          <a className="ghost" href={lesson.startUrl} target="_blank" rel="noreferrer">
            <ExternalLink size={16} aria-hidden="true" /> {s('openApp', lang)} {t(APP_LABEL[lesson.app === 'start' ? 'excel' : lesson.app], lang)}
          </a>
        )}
      </div>
      {status === 'started' && <p className="note ok">{s('started', lang)}</p>}
      {status === 'noPage' && <p className="note">{s('noPage', lang)}</p>}
      {progress?.stepsDone && (
        <p className="note ok">
          <CircleCheck size={16} aria-hidden="true" /> {s('done', lang)}
          {progress.practicePassed ? ` · ${s('practicePassed', lang)}` : ''}
        </p>
      )}

      <h2>{s('steps', lang)}</h2>
      <ol className="steps">
        {lesson.steps.map((step, i) => (
          <li key={i}>
            <p>{t(step.text, lang)}</p>
            <div className="chips">
              {step.buttonName && (
                <span className="chip">
                  <MousePointerClick size={13} aria-hidden="true" /> {t(step.buttonName, lang)}
                </span>
              )}
              {step.shortcut && (
                <span className="chip key">
                  <Keyboard size={13} aria-hidden="true" /> {step.shortcut}
                </span>
              )}
            </div>
          </li>
        ))}
      </ol>

      {lesson.practice && (
        <section className="practiceBox">
          <h2>
            <Target size={16} aria-hidden="true" /> {s('practice', lang)}
          </h2>
          <p>{t(lesson.practice.task, lang)}</p>
        </section>
      )}
    </article>
  );
}
