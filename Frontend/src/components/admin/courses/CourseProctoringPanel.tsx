/**
 * Admin view of what the Focus Guard recorded for one individual AI-agent course: learners ranked by warnings
 * (and how often they hit the limit = flagged for review) plus the latest events. Shown under the course form.
 */
import { useCallback, useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { Course } from '../../../types/lms';
import { ProctoringSummary, getProctoringSummary } from '../../../services/courseProctoringService';
import { at } from '../../../i18n/admin';

const EVENT_LABEL: Record<string, () => string> = {
  TAB_HIDDEN: () => at("Switched tab"),
  WINDOW_BLUR: () => at("Left the window"),
  SCREENSHOT_KEY: () => at("Screenshot key"),
  COPY_ATTEMPT: () => at("Copy attempt"),
  PASTE_ATTEMPT: () => at("Paste attempt"),
  CUT_ATTEMPT: () => at("Cut attempt"),
  CONTEXT_MENU: () => at("Right click"),
  LIMIT_REACHED: () => at("Limit reached - flagged for review"),
};

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : '—');

export function CourseProctoringPanel({ course }: { course: Course }) {
  const [summary, setSummary] = useState<ProctoringSummary | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      setSummary(await getProctoringSummary(course.id));
    } catch {
      setError(true);
    }
  }, [course.id]);

  useEffect(() => {
    setSummary(null);
    load();
  }, [load]);

  return (
    <section className="mt-8 rounded-xl border border-gray-200 dark:border-slate-800 p-4">
      <div className="flex items-center gap-2 mb-1">
        <ShieldAlert className="w-4 h-4 text-indigo-600" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white flex-1">{at("Focus Guard records")}</h3>
        <button type="button" onClick={load} className="text-xs font-medium text-indigo-600 hover:text-indigo-800">{at("Refresh")}</button>
      </div>
      {error && <p className="text-sm text-red-600">{at("Unable to load the records.")}</p>}
      {!error && !summary && <p className="text-sm text-gray-400">{at("Loading…")}</p>}
      {summary && (
        <>
          <p className="text-xs text-gray-500 dark:text-slate-400 mb-3">
            {summary.course.proctoringEnabled ? at("Guard is on.") : at("Guard is off - nothing new is recorded.")}{" "}
            {at("Warnings")}: {summary.totals.warnings} · {at("Learners with warnings")}: {summary.totals.learnersWithWarnings} · {at("Flagged for review")}: {summary.totals.flaggedLearners} · {at("Rules accepted")}: {summary.totals.rulesAccepted}
          </p>
          {summary.learners.length === 0 ? (
            <p className="text-sm text-gray-500">{at("No violations recorded yet.")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-gray-500 dark:text-slate-400">
                    <th className="py-1.5 pr-3 font-medium">{at("Learner")}</th>
                    <th className="py-1.5 pr-3 font-medium">{at("Warnings")}</th>
                    <th className="py-1.5 pr-3 font-medium">{at("Flagged for review")}</th>
                    <th className="py-1.5 font-medium">{at("Last event")}</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.learners.map((l) => (
                    <tr key={l.userId} className="border-t border-gray-100 dark:border-slate-800">
                      <td className="py-1.5 pr-3">{l.name ?? '—'} <span className="text-xs text-gray-400">{l.email}</span></td>
                      <td className="py-1.5 pr-3">{l.warnings}</td>
                      <td className="py-1.5 pr-3">{l.flagged > 0 ? <span className="font-semibold text-red-600">{l.flagged}</span> : 0}</td>
                      <td className="py-1.5 text-xs text-gray-500">{fmt(l.lastEventAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {summary.recent.length > 0 && (
            <details className="mt-3">
              <summary className="text-xs font-medium text-indigo-600 cursor-pointer">{at("Latest events")}</summary>
              <ul className="mt-2 space-y-1 text-xs text-gray-600 dark:text-slate-300">
                {summary.recent.map((r) => (
                  <li key={r.id}>
                    {fmt(r.occurredAt)} · {r.name ?? r.email ?? r.userId} · {(EVENT_LABEL[r.eventType] ?? (() => r.eventType))()}
                    {r.context === 'EXAM' ? ` · ${at("Exam")}` : r.lessonTitle ? ` · ${r.lessonTitle}` : ''}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
