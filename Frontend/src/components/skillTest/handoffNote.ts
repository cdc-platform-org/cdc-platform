// Free diagnostic, goal flow - turns the report into what the syllabus builder needs (pure; the translation function is passed in).
// The result is stored by utils/aiaDiagnosticHandoff.ts and read by the screening dialog: the starting level, and a short note of
// the gaps / areas to strengthen / strong areas, which the syllabus prompt receives as the learner's own experience note.
import type { GoalDiagnosticReport } from '../../services/skillDiagnosticService';
import { experienceFromDiagnostic, type DiagnosticHandoff } from '../../utils/aiaDiagnosticHandoff';

export type Translate = (key: string, options?: Record<string, unknown>) => string;

export function buildDiagnosticHandoff(t: Translate, report: GoalDiagnosticReport): Omit<DiagnosticHandoff, 'goal'> {
  // Area names are plain text for a prompt, not HTML: no escaping.
  const plain = { interpolation: { escapeValue: false } };
  const list = (items: string[]) => items.join('; ');
  const parts = [t('handoff.intro', { level: t(`handoff.level.${report.level}`), percent: report.percent, ...plain })];
  if (report.gaps.length) parts.push(t('handoff.gaps', { list: list(report.gaps), ...plain }));
  if (report.improve.length) parts.push(t('handoff.improve', { list: list(report.improve), ...plain }));
  if (report.strengths.length) parts.push(t('handoff.strong', { list: list(report.strengths), ...plain }));
  return { level: experienceFromDiagnostic(report.level), note: parts.join(' ') };
}
