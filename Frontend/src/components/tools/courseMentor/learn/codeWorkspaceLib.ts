/**
 * Pure helpers of the embedded code workspace (CodeWorkspace.tsx), kept apart so they can be unit-tested:
 *   - which mentor tasks get the workspace (CODING / DEBUGGING),
 *   - whether the task's language can run in the browser sandbox (HTML / CSS / JavaScript) and in which mode,
 *   - the answer text sent to the AI grader: the code plus what the student's last run printed.
 * The sandbox itself (iframe + console bridge) is courses/codeStudio/previewDoc.ts; nothing here runs code.
 */
import type { ConsoleLine } from '../../../courses/codeStudio/previewDoc';

export type RunMode = 'html' | 'js' | null;

const CODE_TYPES = new Set(['CODING', 'DEBUGGING']);
const JS_LANGS = /^(js|jsx|javascript|node|ecmascript|mjs)$/i;
const HTML_LANGS = /^(html5?|css3?|web|frontend|front-end|xhtml)$/i;
// Without a stated language, code that is clearly another language must not be run as JavaScript.
const NOT_JS = /^\s*(def |import \w+$|from \w+ import|print\(|#include|public class|using System|package |fn main|<\?php)/m;

export const isCodingTask = (type: string): boolean => CODE_TYPES.has(type);

/** How the code can run in the browser sandbox; null = editor + AI check only (Python, Java, SQL, ...). */
export function runModeOf(language: string | undefined, code: string): RunMode {
  const lang = (language ?? '').trim();
  if (HTML_LANGS.test(lang)) return 'html';
  if (JS_LANGS.test(lang)) return 'js';
  if (lang) return null;
  if (NOT_JS.test(code)) return null;
  return /^\s*</.test(code) ? 'html' : 'js';
}

/** The three fields buildPreviewDoc() wants, for the mode. */
export function previewParts(mode: Exclude<RunMode, null>, code: string): { html: string; css: string; js: string } {
  return mode === 'html' ? { html: code, css: '', js: '' } : { html: '', css: '', js: code };
}

const OUTPUT_HEADER = '\n\n--- Run output (last run in the workspace) ---\n';
const OUTPUT_MAX = 2000;
const ANSWER_MAX = 20_000; // Backend taskService MAX_ANSWER_CHARS

/** Code + run output as the grader receives it. The code always wins the size budget; output is trimmed first. */
export function buildAnswer(code: string, lines: ConsoleLine[]): string {
  if (lines.length === 0) return code;
  const out = lines.map((l) => `${l.level === 'log' ? '' : `[${l.level}] `}${l.text}`).join('\n').slice(0, OUTPUT_MAX);
  const room = ANSWER_MAX - code.length - OUTPUT_HEADER.length;
  return room > 50 ? `${code}${OUTPUT_HEADER}${out.slice(0, room)}` : code;
}

/** A stored answer back to plain code: the run-output block added by buildAnswer is not part of what the student wrote. */
export function stripRunOutput(answer: string): string {
  const i = answer.indexOf(OUTPUT_HEADER);
  return i === -1 ? answer : answer.slice(0, i);
}
