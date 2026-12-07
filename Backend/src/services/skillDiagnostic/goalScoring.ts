/**
 * Free skill diagnostic, goal flow - turning answers into a report (pure, no I/O, no AI call).
 * Exports: GoalReport, scoreGoalAnswers.
 *
 * The same thresholds as the fixed tracks (scoring.ts): the overall level from the share of correct answers, and per skill AREA a status of
 * strong (75% or more), improve (60-74%) or gap (under 60%) with the area's tip when it is not strong. The areas come from the tags of the
 * generated questions (carried in the sealed session), the weakest area first. Unanswered or out-of-range picks count as wrong.
 */
import { DiagnosticLevel, SkillReport, levelOf, statusOf } from './scoring';
import type { GoalSession } from './goalSession';

export interface GoalReport {
  kind: 'goal';
  goal: string;
  level: DiagnosticLevel;
  percent: number;
  correct: number;
  total: number;
  skills: SkillReport[];
  strengths: string[];
  improve: string[];
  gaps: string[];
}

/** `answers` maps a question id to the SHOWN option index the visitor picked. */
export function scoreGoalAnswers(session: GoalSession, answers: Record<string, unknown>): GoalReport {
  const perSkill = session.s.map(() => ({ correct: 0, total: 0 }));
  let correct = 0;
  for (const question of session.q) {
    perSkill[question.s].total += 1;
    if (answers[question.id] === question.c) {
      perSkill[question.s].correct += 1;
      correct += 1;
    }
  }
  const total = session.q.length;
  const percent = total ? Math.round((correct / total) * 100) : 0;
  const skills: SkillReport[] = session.s
    .map((skill, i) => {
      const { correct: c, total: t } = perSkill[i];
      const p = t ? Math.round((c / t) * 100) : 0;
      const status = statusOf(p);
      return { skill: `s${i + 1}`, label: skill.label, correct: c, total: t, percent: p, status, tip: status === 'strong' ? null : skill.tip };
    })
    .filter((skill) => skill.total > 0)
    .sort((a, b) => a.percent - b.percent);
  return {
    kind: 'goal',
    goal: session.g,
    level: levelOf(percent),
    percent,
    correct,
    total,
    skills,
    strengths: skills.filter((s) => s.status === 'strong').map((s) => s.label),
    improve: skills.filter((s) => s.status === 'improve').map((s) => s.label),
    gaps: skills.filter((s) => s.status === 'gap').map((s) => s.label),
  };
}
