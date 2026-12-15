/**
 * The self-check of a curated course lesson: multiple-choice questions scored in the browser (no AI call, works on
 * the free lessons too) and the short open task. Renders nothing for a lesson without one.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { getLessonSelfCheck, LessonSelfCheckData } from '../../services/courseService';

export default function LessonSelfCheck({ lessonId, lang }: { lessonId: string; lang: string }) {
  const { t } = useTranslation('courses');
  const [data, setData] = useState<LessonSelfCheckData | null>(null);
  const [picked, setPicked] = useState<Record<number, number>>({});

  useEffect(() => {
    let live = true;
    setData(null);
    setPicked({});
    getLessonSelfCheck(lessonId).then((d) => { if (live) setData(d); }).catch(() => undefined);
    return () => { live = false; };
  }, [lessonId]);

  if (!data?.quiz?.length) return null;
  const ka = lang === 'ka';
  const answered = Object.keys(picked).length;
  const right = data.quiz.filter((q, i) => picked[i] === q.answer).length;

  return (
    <section aria-labelledby="self-check" className="mt-6 space-y-4 rounded-2xl border border-cdc-border bg-cdc-surface p-4 text-cdc-ink">
      <h3 id="self-check" className="text-base font-extrabold">{t('selfCheck.title')}</h3>
      {data.quiz.map((q, i) => (
        <fieldset key={q.q} className="space-y-2 border-none p-0">
          <legend className="mb-1 text-sm font-bold" lang="en">{i + 1}. {q.q}</legend>
          {q.options.map((option, o) => {
            const chosen = picked[i] === o;
            const done = picked[i] !== undefined;
            const tone = done && o === q.answer ? 'border-green-500 bg-green-50 text-green-900' : chosen ? 'border-red-400 bg-red-50 text-red-900' : 'border-cdc-border bg-white';
            return (
              <button key={option} type="button" lang="en" disabled={done} aria-pressed={chosen} onClick={() => setPicked({ ...picked, [i]: o })}
                className={`block w-full cursor-pointer rounded-lg border p-2.5 text-left text-sm disabled:cursor-default ${tone}`}>
                {option}
              </button>
            );
          })}
          {picked[i] !== undefined && (
            <p role="status" className="text-xs text-cdc-muted">{picked[i] === q.answer ? t('selfCheck.right') : t('selfCheck.wrong')} {ka ? q.whyKa : q.whyEn}</p>
          )}
        </fieldset>
      ))}
      {answered === data.quiz.length && (
        <p className="text-sm font-extrabold">{t('selfCheck.score', { right, total: data.quiz.length })}{' '}
          <button type="button" onClick={() => setPicked({})} className="cursor-pointer border-none bg-transparent p-0 text-sm font-bold text-cdc-primary-ink underline">{t('selfCheck.again')}</button>
        </p>
      )}
      <div className="rounded-lg bg-cdc-primary-soft/40 p-3 text-sm">
        <p className="font-bold">{t('selfCheck.task')}</p>
        <p>{ka ? data.taskKa : data.taskEn}</p>
      </div>
    </section>
  );
}
