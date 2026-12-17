// Free diagnostic, goal flow - turns the report into what the syllabus builder needs (pure; the translation function is passed in).
// The result is stored by utils/aiaDiagnosticHandoff.ts and read by the screening dialog: the starting level, and a short note of
// the gaps / areas to strengthen / strong areas, which the syllabus prompt receives as the learner's own experience note.
// With nothing to fix (no gap, nothing to strengthen) the note asks for depth instead and the level becomes ADVANCED; the server then adds
// its own trusted "deepen, don't re-teach the basics" rule (Backend services/personalCourses/prompts.ts levelRule).
import type { GoalDiagnosticReport } from '../../services/skillDiagnosticService';
import { experienceFromDiagnostic, type DiagnosticHandoff } from '../../utils/aiaDiagnosticHandoff';

export type Translate = (key: string, options?: Record<string, unknown>) => string;

/** No area to fix: no gap and nothing to strengthen. The report screen then offers an advanced syllabus (GoalReport.tsx). */
export const allAreasStrong = (report: Pick<GoalDiagnosticReport, 'gaps' | 'improve'>): boolean => report.gaps.length === 0 && report.improve.length === 0;

export function buildDiagnosticHandoff(t: Translate, report: GoalDiagnosticReport): Omit<DiagnosticHandoff, 'goal'> {
  // Area names are plain text for a prompt, not HTML: no escaping.
  const plain = { interpolation: { escapeValue: false } };
  const list = (items: string[]) => items.join('; ');
  const parts = [t('handoff.intro', { level: t(`handoff.level.${report.level}`), percent: report.percent, ...plain })];
  if (allAreasStrong(report)) {
    // The request comes first and the area list last, so the 480-character cut of the note can only shorten the list. ADVANCED even at
    // 75-79% overall (shown as intermediate): every area is strong, and the owner wants such a learner to get depth, not a review.
    parts.push(t('handoff.deepen', { list: list(report.strengths), ...plain }));
    return { level: 'ADVANCED', note: parts.join(' ') };
  }
  if (report.gaps.length) parts.push(t('handoff.gaps', { list: list(report.gaps), ...plain }));
  if (report.improve.length) parts.push(t('handoff.improve', { list: list(report.improve), ...plain }));
  if (report.strengths.length) parts.push(t('handoff.strong', { list: list(report.strengths), ...plain }));
  return { level: experienceFromDiagnostic(report.level), note: parts.join(' ') };
}
