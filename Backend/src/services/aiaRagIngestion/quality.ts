/**
 * Aia RAG auto-ingestion - is this upload useful teaching material, or something that must not reach the knowledge base?
 * Exports: QualityIssue, MIN_WORDS, assessUsefulness.
 * Pure (no I/O, no AI call: it runs on every upload of every teacher, so it must cost nothing). Used by ingest.ts before
 * anything is written; what passes still waits in PENDING for an admin, so the filter only has to drop the obvious cases.
 *
 * What it drops, and why:
 *   UNREADABLE       broken text (mojibake, U+FFFD): a failed extraction, nothing to learn from
 *   NOT_ENOUGH_TEXT  fewer than MIN_WORDS words: a title page, a stray note
 *   NOT_PROSE        mostly digits and symbols: a number table, a timetable, an answer key grid
 *   PERSONAL_DATA    dense contact details / personal numbers: a contact list, a class register (redaction alone would
 *                    leave a useless list of "[…]")
 *   ROSTER           mostly rows of a grade sheet, register or phone list (roster.ts), i.e. students' data; when they are
 *                    only a part of the material, ingest.ts removes the rows and keeps the rest
 *   REPETITIVE       the same lines over and over: a form, a template, an OCR loop
 * What it cannot see (and the admin review is for): a student's essay pasted as material, a list of names alone.
 */
import { words } from '../knowledgeBase/textTerms';
import { countPersonalData, MAX_TEXT_CHARS } from './policy';
import { rosterRows } from './roster';

export type QualityIssue = 'UNREADABLE' | 'NOT_ENOUGH_TEXT' | 'NOT_PROSE' | 'PERSONAL_DATA' | 'ROSTER' | 'REPETITIVE';

export const MIN_WORDS = 60;
// Only the first MAX_TEXT_CHARS of the cleaned text are stored; twice that covers what cleaning removes. Reading a whole
// 3M-character book here would hold up the API for seconds.
const ASSESSED_CHARS = 2 * MAX_TEXT_CHARS;
const MIN_LETTER_SHARE = 0.5;
const MAX_BROKEN_SHARE = 0.01;
// A contact list: at least this many items AND at least one per this many characters (a syllabus with the teacher's
// e-mail and phone stays well below that).
const PERSONAL_DATA_MIN = 5;
const PERSONAL_DATA_CHARS_PER_ITEM = 1500;
const ROSTER_MIN_SHARE = 0.25;
const REPETITIVE_MIN_LINES = 20;
const REPETITIVE_MAX_UNIQUE_SHARE = 0.3;

// Latin and Georgian UTF-8 read as a one-byte encoding. Counted on the raw text: NFKC would rewrite some of these characters.
const BROKEN = /\uFFFD|Ã[\u0080-\u00BF]|â€|á[\u0083ƒ]/g;

export function assessUsefulness(upload: string): QualityIssue | null {
  const raw = upload.slice(0, ASSESSED_CHARS);
  const text = raw.normalize('NFKC');
  const visible = text.replace(/\s+/g, '');
  if (visible.length === 0) return 'NOT_ENOUGH_TEXT';
  if ((raw.match(BROKEN)?.length ?? 0) / visible.length > MAX_BROKEN_SHARE) return 'UNREADABLE';
  if (words(text).length < MIN_WORDS) return 'NOT_ENOUGH_TEXT';
  if ((visible.match(/\p{L}/gu)?.length ?? 0) / visible.length < MIN_LETTER_SHARE) return 'NOT_PROSE';

  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const roster = rosterRows(lines);
  if (roster.size >= Math.max(1, lines.length * ROSTER_MIN_SHARE)) return 'ROSTER';
  // Fewer register rows are cut out by ingest.ts, so the contacts in them do not count against the rest.
  const rest = lines.filter((_, at) => !roster.has(at)).join('\n');
  const personal = countPersonalData(rest);
  if (personal >= PERSONAL_DATA_MIN && personal * PERSONAL_DATA_CHARS_PER_ITEM >= rest.length) return 'PERSONAL_DATA';

  if (lines.length >= REPETITIVE_MIN_LINES && new Set(lines).size / lines.length < REPETITIVE_MAX_UNIQUE_SHARE) return 'REPETITIVE';
  return null;
}
