/**
 * /admin/office-tutor, bottom: the extension's lessons (read-only — lessons ship inside the
 * extension, edited in extension/src/lessons/data) and usage + estimated AI cost per day
 * (token counts × list prices; the Azure invoice is the real number).
 */
import { GraduationCap, ThumbsDown, ThumbsUp } from 'lucide-react';
import { adminLocale, at, atf } from '../../../i18n/admin';
import { LessonInfo, UsageDay } from '../../../services/officeTutorAdminService';
import { CARD } from './StatusAndKnowledge';

export function LessonsCard({ lessons }: { lessons: LessonInfo[] }) {
  const ka = adminLocale() === 'ka';
  return (
    <section className={CARD}>
      <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900">
        <GraduationCap className="h-4 w-4 text-indigo-600" aria-hidden />
        {atf('Lessons ({0})', lessons.length)}
      </h2>
      <p className="mt-1 text-sm text-gray-500">{at('Lessons ship inside the extension; the chat links to them. Read-only here.')}</p>
      <ul className="mt-3 divide-y divide-gray-100 text-sm">
        {lessons.map((l) => (
          <li key={l.id} className="flex items-start justify-between gap-3 py-2">
            <div>
              <p className="font-medium text-gray-900">{ka ? l.title.ka : l.title.en}</p>
              <p className="text-gray-500">{ka ? l.summary.ka : l.summary.en}</p>
            </div>
            <span className="shrink-0 text-xs text-gray-400">{l.app} · {atf('{0} steps', l.steps)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function UsageCard({ usage }: { usage: { days: UsageDay[]; totalCostGel: number } }) {
  const shown = usage.days.filter((d) => d.questions > 0);
  return (
    <section className={CARD}>
      <h2 className="text-base font-semibold text-gray-900">{at('Usage and estimated cost')}</h2>
      <p className="mt-1 text-sm text-gray-500">
        {atf('Last {0} days: about {1} GEL. Estimate from token counts and list prices; the Azure invoice is the real number.', usage.days.length, usage.totalCostGel.toFixed(2))}
      </p>
      {shown.length === 0 ? (
        <p className="mt-4 text-sm text-gray-400">{at('No questions yet.')}</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-gray-500">
              <tr>
                <th className="py-2 pr-3 font-medium">{at('Day')}</th>
                <th className="py-2 pr-3 font-medium">{at('Questions')}</th>
                <th className="py-2 pr-3 font-medium">{at('AI answers')}</th>
                <th className="py-2 pr-3 font-medium">{at('Curated')}</th>
                <th className="py-2 pr-3 font-medium">{at('Cache')}</th>
                <th className="py-2 pr-3 font-medium">{at('Limit reached')}</th>
                <th className="py-2 pr-3 font-medium">{at('Errors')}</th>
                <th className="py-2 pr-3 font-medium"><ThumbsUp className="h-3.5 w-3.5" aria-label={at('Thumbs up')} /></th>
                <th className="py-2 pr-3 font-medium"><ThumbsDown className="h-3.5 w-3.5" aria-label={at('Thumbs down')} /></th>
                <th className="py-2 font-medium">{at('Cost (GEL)')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {shown.map((d) => (
                <tr key={d.day}>
                  <td className="py-1.5 pr-3 text-gray-700">{d.day}</td>
                  <td className="py-1.5 pr-3">{d.questions}</td>
                  <td className="py-1.5 pr-3">{d.modelAnswers}</td>
                  <td className="py-1.5 pr-3">{d.curated}</td>
                  <td className="py-1.5 pr-3">{d.cached}</td>
                  <td className="py-1.5 pr-3">{d.limited}</td>
                  <td className="py-1.5 pr-3">{d.errors}</td>
                  <td className="py-1.5 pr-3">{d.thumbsUp}</td>
                  <td className="py-1.5 pr-3">{d.thumbsDown}</td>
                  <td className="py-1.5">{d.costGel.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
