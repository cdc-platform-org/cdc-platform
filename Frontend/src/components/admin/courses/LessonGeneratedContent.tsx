/**
 * Admin preview of a lesson's AI slides, audio drill, quiz and typed assignments (Lesson.generatedContent).
 * Learners never receive this data or its answer keys; Aia uses the quiz and assignments in the lesson chat.
 */
import type { GeneratedLessonContent } from '../../../types/lms';
import { at } from '../../../i18n/admin';
import { LessonQuizAndAssignments } from './LessonQuizAndAssignments';

export function LessonGeneratedContent({ content }: { content: GeneratedLessonContent | null | undefined }) {
  const entries = (['ka', 'en'] as const).flatMap((lang) => (content?.[lang] ? [{ lang, data: content[lang]! }] : []));
  if (!entries.length) return null;

  return (
    <div className="space-y-2 pt-2 text-xs text-gray-700 dark:text-slate-300">
      <p className="font-medium">{at('AI-generated material (answer keys are for admins; Aia uses the test and assignments)')}</p>
      {entries.map(({ lang, data }) => (
        <details key={lang} className="rounded-lg border border-gray-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900/60">
          <summary className="cursor-pointer font-semibold">{lang.toUpperCase()}</summary>
          {data.slides && (
            <section className="mt-2">
              <h4 className="font-semibold">{at('Slides')}</h4>
              <div className="mt-1 grid gap-2 sm:grid-cols-2">
                {data.slides.map((slide, i) => (
                  <div key={i} className="rounded-lg border border-gray-200 p-2 dark:border-slate-700">
                    <p className="font-medium">{i + 1}. {slide.title}</p>
                    <ul className="list-disc pl-4">{slide.bullets.map((b, j) => <li key={j}>{b}</li>)}</ul>
                    {slide.speakerNote && <p className="mt-1 text-gray-500 dark:text-slate-400">{slide.speakerNote}</p>}
                  </div>
                ))}
              </div>
            </section>
          )}
          {data.audioDrill && (
            <section className="mt-2">
              <h4 className="font-semibold">{at('Audio Drill')}</h4>
              <p>{data.audioDrill.intro}</p>
              <ol className="list-decimal pl-4">
                {data.audioDrill.phrases.map((p, i) => (
                  <li key={i}>{p.say}{p.note && <span className="text-gray-500 dark:text-slate-400"> — {p.note}</span>}</li>
                ))}
              </ol>
            </section>
          )}
          <LessonQuizAndAssignments data={data} />
          {data.practice && (
            <section className="mt-2">
              <h4 className="font-semibold">{at('Practice')}</h4>
              <p className="whitespace-pre-line">{data.practice.task}</p>
              <ol className="list-decimal pl-4">{data.practice.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
              {data.practice.quiz.map((q, i) => (
                <div key={i} className="mt-1">
                  <p className="font-medium">{q.question}</p>
                  <ul className="pl-4">
                    {q.options.map((option, j) => (
                      <li key={j} className={j === q.answerIndex ? 'font-semibold text-emerald-700 dark:text-emerald-300' : ''}>
                        {j === q.answerIndex ? '✓ ' : '• '}{option}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}
        </details>
      ))}
    </div>
  );
}
