/** Read optional library editor data defensively; older/manual materials can contain arbitrary JSON. */
import type { Material, YearPlanTheme } from '../../../../services/educatorToolsService';
import type { YearPlanRows } from './YearPlanTab';

const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');
const theme = (value: unknown): value is YearPlanTheme => object(value) && typeof value.title === 'string'
  && typeof value.hours === 'number' && Number.isFinite(value.hours) && value.hours >= 0
  && strings(value.concepts) && strings(value.outcomes) && strings(value.complexTasks);

export function readYearPlan(material: Material): YearPlanRows | null {
  if (!object(material.content)) return null;
  const candidate = material.content.plan ?? material.content.output;
  if (!object(candidate) || !Array.isArray(candidate.themes) || !candidate.themes.every(theme)) return null;
  const target = candidate.target ?? candidate.totalHours;
  if (typeof target !== 'number' || !Number.isFinite(target) || target < 0) return null;
  return { title: material.title, target, themes: candidate.themes };
}

export interface WorksheetContent { title: string; studentSheet: string; answerKey: string }

export function readWorksheet(material: Material): WorksheetContent | null {
  if (!object(material.content) || !object(material.content.output)) return null;
  const output = material.content.output;
  if (typeof output.studentSheet !== 'string' || typeof output.answerKey !== 'string') return null;
  return { title: material.title, studentSheet: output.studentSheet, answerKey: output.answerKey };
}
