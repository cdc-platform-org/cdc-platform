/**
 * Practice checking — pure functions over a snapshot of what the Excel page shows
 * (Name Box address, formula-bar text, toggle-button state). Reading those from the DOM is
 * excelDom.ts; the UI that calls this is content/practicePanel.ts. Tested in tests/checker.test.ts.
 */
import type { CellExpected, CommonMistake, PracticeCheck } from '../lessons/types';

export interface SheetSnapshot {
  /** Name Box text, e.g. "B4" (null when it cannot be read). */
  selectedCell: string | null;
  formulaBarText: string | null;
  /** For buttonPressed checks: aria-pressed / checked state of the button, null if not found. */
  buttonPressed?: boolean | null;
  /** For elementExists checks. */
  elementExists?: boolean;
}

export type CheckResult =
  | { status: 'pass' }
  | { status: 'fail'; mistake?: CommonMistake; normalized: string }
  | { status: 'wrongCell'; expectedCell: string; selectedCell: string | null }
  | { status: 'unreadable' }
  | { status: 'manual' };

/**
 * Formula as the checks see it: no whitespace outside quotes, upper case outside quotes,
 * ";" read as "," (Georgian/European regional settings use ";" as the list separator).
 */
export function normalizeFormula(raw: string): string {
  let out = '';
  let inQuote = false;
  for (const ch of raw.trim()) {
    if (ch === '"') {
      inQuote = !inQuote;
      out += ch;
    } else if (inQuote) out += ch;
    else if (/\s/.test(ch)) continue;
    else if (ch === ';') out += ',';
    else out += ch.toUpperCase();
  }
  return out;
}

export function normalizeValue(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/** "$b$4" / " b4 " -> "B4"; a range or name keeps its text upper-cased. */
export function normalizeCell(raw: string | null): string | null {
  if (!raw) return null;
  return raw.replace(/\$/g, '').trim().toUpperCase();
}

function matches(expected: CellExpected, text: string, isFormula: boolean): boolean {
  if ('regex' in expected) return new RegExp(expected.regex, isFormula ? '' : 'i').test(text);
  return isFormula ? normalizeFormula(expected.value) === text : normalizeValue(expected.value).toLowerCase() === text.toLowerCase();
}

/** First common mistake whose regex matches the normalized text. Bad regexes are skipped. */
export function findMistake(mistakes: CommonMistake[], text: string): CommonMistake | undefined {
  return mistakes.find((m) => {
    try {
      return new RegExp(m.match, 'i').test(text);
    } catch {
      return false;
    }
  });
}

export function checkPractice(check: PracticeCheck, snap: SheetSnapshot, mistakes: CommonMistake[] = []): CheckResult {
  switch (check.type) {
    case 'manual':
      return { status: 'manual' };
    case 'elementExists':
      return snap.elementExists ? { status: 'pass' } : { status: 'fail', normalized: '' };
    case 'buttonPressed': {
      const cell = normalizeCell(snap.selectedCell);
      if (cell === null) return { status: 'unreadable' };
      if (cell !== check.cell) return { status: 'wrongCell', expectedCell: check.cell, selectedCell: cell };
      if (snap.buttonPressed === null || snap.buttonPressed === undefined) return { status: 'unreadable' };
      return snap.buttonPressed ? { status: 'pass' } : { status: 'fail', normalized: '' };
    }
    case 'cellFormula':
    case 'cellValue': {
      const cell = normalizeCell(snap.selectedCell);
      if (cell === null || snap.formulaBarText === null) return { status: 'unreadable' };
      if (cell !== check.cell) return { status: 'wrongCell', expectedCell: check.cell, selectedCell: cell };
      const isFormula = check.type === 'cellFormula';
      const text = isFormula ? normalizeFormula(snap.formulaBarText) : normalizeValue(snap.formulaBarText);
      if (matches(check.expected, text, isFormula)) return { status: 'pass' };
      return { status: 'fail', normalized: text, mistake: findMistake(mistakes, text) };
    }
  }
}
