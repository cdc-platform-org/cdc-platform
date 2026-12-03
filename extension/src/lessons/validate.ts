/**
 * Runtime validator for lesson JSON (types.ts). Dependency-free so it can run inside the
 * extension (e.g. on a lesson fetched later from the CDC backend) and in tests. It mirrors
 * lesson.schema.json; tests/lessonSchema.test.ts checks every bundled lesson against both.
 * Returns a list of human-readable problems; empty list = valid.
 */
import type { Lesson } from './types';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

const APPS = ['excel', 'word', 'powerpoint', 'start'];
const LEVELS = ['start', 'beginner', 'intermediate'];
const ADVANCE = ['click', 'elementVisible', 'formulaBarMatches', 'manual'];
const CHECKS = ['cellFormula', 'cellValue', 'buttonPressed', 'elementExists', 'manual'];
const CELL = /^[A-Z]{1,3}[1-9][0-9]{0,6}$/;

function i18n(v: unknown, path: string, errs: string[]): void {
  if (!isObj(v) || !isStr(v.ka) || !isStr(v.en)) errs.push(`${path}: needs non-empty ka and en`);
}

function regexOk(src: unknown, path: string, errs: string[]): void {
  if (!isStr(src)) return void errs.push(`${path}: regex must be a string`);
  try {
    new RegExp(src);
  } catch {
    errs.push(`${path}: invalid regex`);
  }
}

export function validateTarget(v: unknown, path: string, errs: string[]): void {
  if (!isObj(v) || !Array.isArray(v.strategies) || v.strategies.length === 0) {
    errs.push(`${path}: target needs at least one strategy`);
    return;
  }
  v.strategies.forEach((s, i) => {
    const p = `${path}.strategies[${i}]`;
    if (!isObj(s)) return void errs.push(`${p}: not an object`);
    switch (s.kind) {
      case 'automationId':
      case 'css':
        if (!isStr(s.value)) errs.push(`${p}: value required`);
        break;
      case 'ariaLabel':
        if (!isObj(s.value) || !isStr(s.value.en)) errs.push(`${p}: value.en required`);
        break;
      case 'roleText':
        if (!isStr(s.role) || !isObj(s.text) || !isStr(s.text.en)) errs.push(`${p}: role and text.en required`);
        break;
      default:
        errs.push(`${p}: unknown kind ${String(s.kind)}`);
    }
  });
}

export function validateStep(v: unknown, path: string, errs: string[]): void {
  if (!isObj(v)) return void errs.push(`${path}: not an object`);
  if (v.target !== undefined) validateTarget(v.target, `${path}.target`, errs);
  i18n(v.text, `${path}.text`, errs);
  if (v.buttonName !== undefined) i18n(v.buttonName, `${path}.buttonName`, errs);
  if (v.fallback !== undefined) i18n(v.fallback, `${path}.fallback`, errs);
  if (v.shortcut !== undefined && !isStr(v.shortcut)) errs.push(`${path}.shortcut: string`);
  const a = v.advanceOn;
  if (!isObj(a) || !ADVANCE.includes(String(a.type))) return void errs.push(`${path}.advanceOn: unknown type`);
  if (a.type === 'click' && v.target === undefined) errs.push(`${path}: advanceOn click needs a target`);
  if (a.type === 'elementVisible') validateTarget(a.target, `${path}.advanceOn.target`, errs);
  if (a.type === 'formulaBarMatches') regexOk(a.regex, `${path}.advanceOn.regex`, errs);
}

function validatePractice(v: unknown, path: string, errs: string[]): void {
  if (!isObj(v)) return void errs.push(`${path}: not an object`);
  i18n(v.task, `${path}.task`, errs);
  const c = v.check;
  if (!isObj(c) || !CHECKS.includes(String(c.type))) errs.push(`${path}.check: unknown type`);
  else {
    if (c.type === 'cellFormula' || c.type === 'cellValue' || c.type === 'buttonPressed') {
      if (!isStr(c.cell) || !CELL.test(c.cell)) errs.push(`${path}.check.cell: like A1`);
    }
    if (c.type === 'cellFormula' || c.type === 'cellValue') {
      const e = c.expected;
      if (!isObj(e) || (e.regex === undefined) === (e.value === undefined)) errs.push(`${path}.check.expected: exactly one of regex|value`);
      else if (e.regex !== undefined) regexOk(e.regex, `${path}.check.expected.regex`, errs);
      else if (typeof e.value !== 'string') errs.push(`${path}.check.expected.value: string`);
    }
    if (c.type === 'buttonPressed') validateTarget(c.button, `${path}.check.button`, errs);
    if (c.type === 'elementExists') validateTarget(c.target, `${path}.check.target`, errs);
  }
  if (!Array.isArray(v.hints)) errs.push(`${path}.hints: array`);
  else v.hints.forEach((h, i) => i18n(h, `${path}.hints[${i}]`, errs));
  if (!Array.isArray(v.commonMistakes)) errs.push(`${path}.commonMistakes: array`);
  else
    v.commonMistakes.forEach((m, i) => {
      if (!isObj(m)) return void errs.push(`${path}.commonMistakes[${i}]: object`);
      regexOk(m.match, `${path}.commonMistakes[${i}].match`, errs);
      i18n(m.explain, `${path}.commonMistakes[${i}].explain`, errs);
    });
  if (v.showWhere !== undefined) {
    if (!Array.isArray(v.showWhere)) errs.push(`${path}.showWhere: array`);
    else v.showWhere.forEach((s, i) => validateStep(s, `${path}.showWhere[${i}]`, errs));
  }
  for (const k of ['answer', 'explanation', 'similarTask'] as const) if (v[k] !== undefined) i18n(v[k], `${path}.${k}`, errs);
}

export function validateLesson(v: unknown): string[] {
  const errs: string[] = [];
  if (!isObj(v)) return ['lesson: not an object'];
  const id = isStr(v.id) ? v.id : '?';
  const p = `lesson ${id}`;
  if (!isStr(v.id) || !/^[a-z0-9-]+$/.test(v.id)) errs.push(`${p}.id: lowercase-dashed`);
  if (!APPS.includes(String(v.app))) errs.push(`${p}.app: one of ${APPS.join('|')}`);
  if (!LEVELS.includes(String(v.level))) errs.push(`${p}.level: one of ${LEVELS.join('|')}`);
  if (typeof v.order !== 'number') errs.push(`${p}.order: number`);
  i18n(v.title, `${p}.title`, errs);
  i18n(v.summary, `${p}.summary`, errs);
  if (!Array.isArray(v.keywords) || !v.keywords.every(isStr)) errs.push(`${p}.keywords: string[]`);
  if (v.startUrl !== undefined && (!isStr(v.startUrl) || !/^https:\/\//.test(v.startUrl))) errs.push(`${p}.startUrl: https URL`);
  if (!Array.isArray(v.steps) || v.steps.length === 0) errs.push(`${p}.steps: at least one`);
  else v.steps.forEach((s, i) => validateStep(s, `${p}.steps[${i}]`, errs));
  if (v.practice !== undefined) validatePractice(v.practice, `${p}.practice`, errs);
  return errs;
}

export function assertLesson(v: unknown): Lesson {
  const errs = validateLesson(v);
  if (errs.length) throw new Error(errs.join('\n'));
  return v as Lesson;
}
