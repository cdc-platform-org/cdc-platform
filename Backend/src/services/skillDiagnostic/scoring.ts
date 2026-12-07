/**
 * Free skill diagnostic - turning answers into a report (pure, no I/O).
 * Exports: DiagnosticLevel, SkillStatus, SkillReport, DiagnosticReport, levelOf, statusOf, scoreAnswers.
 *
 * Overall level from the share of correct answers; per skill a status: "strong" (75% or more), "improve" (60-74%) or "gap" (under 60%), each
 * with one concrete tip. No AI call is involved: the result is deterministic, instant and free, so an ad campaign cannot burn the AI budget.
 */
import { DiagnosticLang, TrackDef } from '../../data/skillDiagnostic';

export type DiagnosticLevel = 'BEGINNER' | 'ELEMENTARY' | 'INTERMEDIATE' | 'ADVANCED';
export type SkillStatus = 'strong' | 'improve' | 'gap';

export interface SkillReport {
  skill: string;
  label: string;
  correct: number;
  total: number;
  percent: number;
  status: SkillStatus;
  /** Present when the skill is not "strong". */
  tip: string | null;
}

export interface DiagnosticReport {
  track: string;
  trackTitle: string;
  level: DiagnosticLevel;
  percent: number;
  correct: number;
  total: number;
  skills: SkillReport[];
  strengths: string[];
  gaps: string[];
}

export function levelOf(percent: number): DiagnosticLevel {
  if (percent >= 80) return 'ADVANCED';
  if (percent >= 60) return 'INTERMEDIATE';
  if (percent >= 35) return 'ELEMENTARY';
  return 'BEGINNER';
}

export const statusOf = (percent: number): SkillStatus => (percent >= 75 ? 'strong' : percent >= 60 ? 'improve' : 'gap');

/** `picked` maps a question id to the ORIGINAL option index the learner chose (null/missing = unanswered = wrong). */
export function scoreAnswers(track: TrackDef, picked: ReadonlyMap<string, number | null>, lang: DiagnosticLang): DiagnosticReport {
  const perSkill = new Map<string, { correct: number; total: number }>();
  let correct = 0;
  for (const question of track.questions) {
    const entry = perSkill.get(question.skill) ?? { correct: 0, total: 0 };
    entry.total += 1;
    if (picked.get(question.id) === question.correct) {
      entry.correct += 1;
      correct += 1;
    }
    perSkill.set(question.skill, entry);
  }
  const total = track.questions.length;
  const percent = total ? Math.round((correct / total) * 100) : 0;
  const skills: SkillReport[] = [...perSkill.entries()].map(([skill, { correct: c, total: t }]) => {
    const p = t ? Math.round((c / t) * 100) : 0;
    const status = statusOf(p);
    const def = track.skills[skill];
    return { skill, label: def.label[lang], correct: c, total: t, percent: p, status, tip: status === 'strong' ? null : def.tip[lang] };
  });
  skills.sort((a, b) => a.percent - b.percent);
  return {
    track: track.id,
    trackTitle: track.title[lang],
    level: levelOf(percent),
    percent,
    correct,
    total,
    skills,
    strengths: skills.filter((s) => s.status === 'strong').map((s) => s.label),
    gaps: skills.filter((s) => s.status === 'gap').map((s) => s.label),
  };
}
