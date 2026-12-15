/**
 * Admin preview of a lesson's test and typed practical assignments, answer keys included.
 * Used by LessonGeneratedContent.tsx, which shows the rest of the generated material.
 */
import type { GeneratedLessonMaterial } from '../../../types/lms';
import { at } from '../../../i18n/admin';
import { ASSIGNMENT_OPTIONS } from './lessonSelection';

// What `items` holds, by type (see ASSIGNMENT_GUIDE in the backend's lessonAssessment.ts).
const ITEMS_LABEL = {
  roleplay: 'Lines from the other side',
  writing: 'Must include',
  caseStudy: 'Given figures',
  audioTask: 'Say aloud',
} as const;

const muted = 'text-gray-500 dark:text-slate-400';

export function LessonQuizAndAssignments({ data }: { data: GeneratedLessonMaterial }) {
  return (
    <>
      {data.quiz && (
        <section className="mt-2">
          <h4 className="font-semibold">{at('Test / Knowledge Check')}</h4>
          <ol className="list-decimal space-y-1.5 pl-4">
            {data.quiz.map((q, i) => (
              <li key={i}>
                <p className="font-medium">{q.question}</p>
                {q.kind === 'choice' ? (
                  <ul>
                    {q.options.map((option, j) => (
                      <li key={j} className={j === q.answerIndex ? 'font-semibold text-emerald-700 dark:text-emerald-300' : ''}>
                        {j === q.answerIndex ? '✓ ' : '• '}{option}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-emerald-700 dark:text-emerald-300">{at('Correct answer')}: {q.answer}</p>
                )}
                <p className={muted}>{q.explanation}</p>
              </li>
            ))}
          </ol>
        </section>
      )}
      {data.assignments?.map((assignment) => (
        <section key={assignment.type} className="mt-2 rounded-lg border border-gray-200 p-2 dark:border-slate-700">
          <h4 className="font-semibold">
            <span className="mr-1 rounded bg-indigo-50 px-1 text-[10px] text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300">
              {at(ASSIGNMENT_OPTIONS.find((o) => o.key === assignment.type)?.label ?? assignment.type)}
            </span>
            {assignment.title}
          </h4>
          <p className="whitespace-pre-line">{assignment.instructions}</p>
          <p className="mt-1 font-medium">{at(ITEMS_LABEL[assignment.type])}</p>
          <ul className="list-disc pl-4">{assignment.items.map((item, i) => <li key={i}>{item}</li>)}</ul>
          <p className="mt-1 font-medium">{at('Success criteria')}</p>
          <ul className="list-disc pl-4">{assignment.successCriteria.map((c, i) => <li key={i}>{c}</li>)}</ul>
          {assignment.sampleAnswer && (
            <p className={`mt-1 whitespace-pre-line ${muted}`}>
              <span className="font-medium">{at('Sample answer')}: </span>{assignment.sampleAnswer}
            </p>
          )}
        </section>
      ))}
    </>
  );
}
