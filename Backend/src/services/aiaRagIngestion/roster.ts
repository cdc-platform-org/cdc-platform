/**
 * Aia RAG auto-ingestion - finds grade sheets, registers and parents' phone lists inside an uploaded text.
 * Exports: rosterRows, withoutRosterRows.
 * Pure. quality.ts drops a material that is mostly such rows; ingest.ts removes the rows from any other material, so a
 * syllabus with a register in its appendix keeps the syllabus and loses the students.
 *
 * The rule leans to finding too much: a wrongly removed row costs one table line of the knowledge-base copy (the teacher's
 * own course is not affected), a missed one puts a student's name and marks into the review queue. An hours table or a
 * book index can therefore lose rows. Not recognised, and left to the admin review: names without marks, and a typed list
 * sorted by mark from the lowest up (it reads like a table of contents).
 */
import { REDACTED, redactPersonalData } from './policy';

// This many roster rows within this many non-empty lines, wherever they are.
const MIN_ROWS = 8;
const WINDOW = 20;
/** A longer line is a paragraph; the cap also keeps ROW's backtracking harmless on a hostile line. */
const MAX_LINE = 200;

const CELL_SEPARATOR = /[|;,\t"]/;
const CELL_SEPARATORS = new RegExp(CELL_SEPARATOR.source, 'g');
const NAME_WORD = "(?:\\p{L}\\.|\\p{L}[\\p{L}'’-]+)";
const NUMBER_MARK = '\\d{1,3}(?:\\.\\d+)?\\s*(?:\\/\\s*\\d{1,3}|%|ქულა|points?|pts)?';
// A letter or a sign is a mark only after a gap, or the last letter of "VISUAL BALANCE" would be one.
const SIGN_MARK = `(?:[+✓✔-]|[A-F][+-]?|${REDACTED.replace(/[[\]]/g, '\\$&')})`;
const MARK = `(?:${NUMBER_MARK}|${SIGN_MARK})`;
// "1. Nino Beridze - 9/10", "გ. ბერიძე 85", "1 ნინო ბერიძე 85 90 175", "Ana Gelashvili + + -": an optional number, two or
// three words, then only marks (a removed phone number counts as one). Cell separators are blanked before matching.
const ROW = new RegExp(
  `^(?:\\d{1,3}\\s*[.)]?\\s*)?${NAME_WORD}(?:(?:\\s+|(?<=\\.))${NAME_WORD}){1,2}(?:\\s*[-–—:]?\\s*(?=\\d)|(?:\\s+|\\s*[–—:]\\s*)(?=\\D))(${MARK}(?:\\s+${MARK}){0,40})$`,
  'u',
);
const PLAIN_NUMBER = /^\d+(?:\.\d+)?$/;

interface Row { at: number; nth: number; marks: string; cells: boolean }

/** The marks of a roster row, or null. Mostly plain numbers above 100 are amounts ("Office rent 800"), not marks and a total. */
function marksOf(line: string): string | null {
  const marks = line.replace(CELL_SEPARATORS, ' ').replace(/\s+/g, ' ').trim().match(ROW)?.[1];
  if (!marks) return null;
  const all = marks.split(' ');
  const amounts = all.filter((mark) => PLAIN_NUMBER.test(mark) && Number(mark) > 100).length;
  return amounts * 2 <= all.length ? marks : null;
}

/** A typed table of contents: one page number per line that never goes down and mostly changes. */
function isContentsList(block: Row[]): boolean {
  if (block.some((row) => row.cells || !/^\d+$/.test(row.marks))) return false;
  const pages = block.map((row) => Number(row.marks));
  return pages.every((page, i) => i === 0 || page >= pages[i - 1]) && new Set(pages).size > pages.length / 2;
}

/** Indexes of the lines that are rows of a register. */
export function rosterRows(lines: string[]): Set<number> {
  const rows: Row[] = [];
  let nth = 0;
  lines.forEach((raw, at) => {
    const line = raw.trim();
    if (!line) return;
    nth += 1;
    if (line.length > MAX_LINE) return;
    const clean = redactPersonalData(line.normalize('NFKC'));
    const marks = marksOf(clean);
    if (marks) rows.push({ at, nth, marks, cells: CELL_SEPARATOR.test(line) });
  });
  const found = new Set<number>();
  for (let i = 0; i + MIN_ROWS <= rows.length; i += 1) {
    const block = rows.slice(i, i + MIN_ROWS);
    if (block[MIN_ROWS - 1].nth - block[0].nth < WINDOW && !isContentsList(block)) block.forEach((row) => found.add(row.at));
  }
  return found;
}

/** The text without its register rows; exactly the same text when there are none (so its fingerprint does not change). */
export function withoutRosterRows(text: string): string {
  const lines = text.split(/\r?\n/);
  const found = rosterRows(lines);
  return found.size === 0 ? text : lines.filter((_, at) => !found.has(at)).join('\n');
}
