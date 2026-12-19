/**
 * Pure helpers of the lesson theory page (TheoryPanel.tsx), kept apart so they can be unit-tested:
 *   - normalizeTheory / normalizeMentorText: repair the stored Markdown shapes that made react-markdown print raw "##" / "---" as text,
 *   - theoryOutline: the headings, summary bullets and code samples behind the "lesson at a glance" slide (TheorySlide.tsx),
 *   - practiceCodeOf: which theory code samples can be opened in the practice code editor (HTML/CSS/JS run in the browser).
 * The theory itself is written by Backend services/courseMentorAgent/lessonTheory.ts (Markdown, "##" sections, "###" concepts).
 * Test: node --test src/components/tools/courseMentor/learn/__tests__/theoryLib.test.ts
 */

export interface TheoryCode {
  lang: string;
  code: string;
}

export interface TheoryOutline {
  sections: string[];
  concepts: string[];
  takeaways: string[];
  codeBlocks: TheoryCode[];
}

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)/;
// A closing "#" run needs a space before it (CommonMark), so "### What is C#" keeps its "#".
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const BULLET = /^ {0,3}(?:[-*+]|\d{1,2}[.)])[ \t]+(.+)$/;
const MAX_ITEMS = 6;
const MAX_ITEM_CHARS = 140;
// Real headings are short; a very long line (model output) must not reach HEADING, whose lazy group backtracks badly on long space runs.
const MAX_HEADING_LINE = 300;

/**
 * Turns the stored text back into Markdown react-markdown can parse. Three shapes printed the raw syntax as plain text:
 *  - literal "\n" escape sequences instead of line breaks (a JSON-escaped string stored as is: one paragraph, every "##" visible),
 *  - the whole page wrapped in one ```markdown fence (rendered as a single code block),
 *  - every line indented by 4+ spaces (CommonMark reads the whole page as an indented code block).
 */
export function normalizeTheory(raw: string, bareFenceHeading = 1): string {
  let text = raw.replace(/\r\n?/g, '\n');
  const real = (text.match(/\n/g) ?? []).length;
  const escaped = (text.match(/\\n/g) ?? []).length;
  // Only when escapes clearly replace the line breaks: a real page with a "\n" inside a code sample keeps it.
  if (escaped >= 3 && real * 4 < escaped) {
    // One pass, so an escaped backslash stays one: `"a\\nb"` in a code sample must not become a line break.
    text = text.replace(/\\(r\\n|[nt"\\])/g, (_m, c: string) => (c === 't' ? '  ' : c === '"' || c === '\\' ? c : '\n'));
  }
  const wrapped = /^\s*(`{3,}|~{3,})[ \t]*(markdown|md)?[ \t]*\n([\s\S]*)\n[ \t]*\1\s*$/i.exec(text);
  if (wrapped && (wrapped[2] || new RegExp(`^\\s*#{${bareFenceHeading},6}\\s`).test(wrapped[3])) && looksWrappedWhole(wrapped[3])) text = wrapped[3];
  const lines = text.split('\n');
  const indents = lines.filter((l) => l.trim()).map((l) => /^[ \t]*/.exec(l)![0].replace(/\t/g, '    ').length);
  const common = indents.length ? Math.min(...indents) : 0;
  if (common >= 4) text = lines.map((l) => l.replace(/^[ \t]*/, (lead) => lead.replace(/\t/g, '    ').slice(common))).join('\n');
  return text.trim();
}

/**
 * The same repair for every other Course Mentor text field (task text, feedback, mentor replies, evaluation, plan summaries:
 * MentorMarkdown.tsx). A short field has too few escapes for normalizeTheory's ">= 3" rule, so one with no real line break and
 * no code gets its escapes turned into line breaks too, but only when they are clearly escapes (two or more, or one next to a
 * Markdown mark): a single "\n" in prose can be meant literally (`print("a\nb")` written without backticks, a Windows path).
 * A bare ``` fence around the whole field is only unwrapped when it holds a "##" section: a fenced "# comment" is code.
 */
export function normalizeMentorText(raw: string): string {
  const text = raw.replace(/\r\n?/g, '\n');
  const escapes = (text.match(/\\n/g) ?? []).length;
  const clearlyEscaped = escapes >= 2 || /\\n(?:\\n|[-#*>]|\d+\.)/.test(text);
  if (!text.includes('\n') && !text.includes('`') && clearlyEscaped) return normalizeTheory(text.replace(/\\r\\n|\\n/g, '\n'), 2);
  return normalizeTheory(text, 2);
}

/**
 * A one-line field (title, quiz option, objective, topic...) for MentorInline: stray "##" heading marks dropped (a single "#" is
 * kept: "# comment" can be a code answer), line breaks folded into spaces. `markdown` is false unless the text has inline code or
 * bold, so a quiz option such as ">=", "*", "-", "x*y*z" or __init__"
 * is shown exactly as written instead of being parsed as a quote, a list or emphasis. When it is Markdown, a leading block
 * mark is escaped for the same reason.
 */
export function inlineMentorText(raw: string): { text: string; markdown: boolean } {
  const text = normalizeMentorText(raw).replace(/^[ \t]*#{2,6}[ \t]+/gm, '').replace(/[ \t]*\n+[ \t]*/g, ' ').trim();
  const markdown = /`|\*\*/.test(text);
  if (!markdown) return { text, markdown };
  return { text: text.replace(/^>/, '\\>').replace(/^([+*-])(?=\s|$)/, '\\$1').replace(/^(\d{1,9})([.)])(?=\s|$)/, '$1\\$2'), markdown };
}

/**
 * The inside of a page the model wrapped whole in one fence: every code block in it opens with a language (```html) and is
 * closed. A page that merely starts with a sample block and ends with another (```md ... ``` text ```html ... ```) fails this
 * (its first inner fence is a bare closing ```), so it is left alone instead of turning all its prose into code.
 */
function looksWrappedWhole(inner: string): boolean {
  let open: string | null = null;
  for (const line of inner.split('\n')) {
    const f = FENCE.exec(line);
    if (!f) continue;
    if (open === null) {
      if (!f[2]) return false;
      open = f[1];
    } else if (f[1][0] === open[0] && f[1].length >= open.length && !f[2]) {
      open = null;
    }
  }
  return open === null;
}

/** Heading / list text without Markdown marks, for the slide. */
export function plainInline(text: string): string {
  // Only MAX_ITEM_CHARS are shown; a bounded input also keeps the lazy italic pattern cheap on a huge bullet.
  // Emphasis marks are stripped outside code spans only: `__init__` keeps its underscores. Odd split parts = code spans.
  const plain = text
    .slice(0, MAX_ITEM_CHARS * 4)
    .split(/(`+[^`]*`+)/)
    .map((part, i) => (i % 2 === 1
      ? part.replace(/^`+|`+$/g, '')
      : part
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/(\*\*|__|~~)(.+?)\1/g, '$2')
        // No lookbehind: browserslist still lists Safari 12, which cannot even parse one (the whole chunk would fail).
        .replace(/(^|[^\w*])[*_](\S(?:.*?\S)?)[*_](?=$|[^\w*])/g, '$1$2')))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[:：]$/, '');
  return plain.length > MAX_ITEM_CHARS ? `${plain.slice(0, MAX_ITEM_CHARS - 1).trimEnd()}…` : plain;
}

/**
 * The page's skeleton. concepts = the "###" headings of the first "##" section that has any (the prompt's "Key ideas");
 * takeaways = the top-level bullets of the last "##" section (the prompt's "Summary").
 */
export function theoryOutline(markdown: string): TheoryOutline {
  const sections: string[] = [];
  const sectionConcepts: string[][] = [];
  const sectionBullets: string[][] = [];
  const codeBlocks: TheoryCode[] = [];
  let fence: { mark: string; lang: string; lines: string[] } | null = null;

  for (const line of markdown.split('\n')) {
    if (fence) {
      const close = FENCE.exec(line);
      if (close && close[1][0] === fence.mark[0] && close[1].length >= fence.mark.length && !close[2]) {
        codeBlocks.push({ lang: fence.lang, code: fence.lines.join('\n') });
        fence = null;
      } else {
        fence.lines.push(line);
      }
      continue;
    }
    const open = FENCE.exec(line);
    if (open) {
      fence = { mark: open[1], lang: open[2].toLowerCase(), lines: [] };
      continue;
    }
    const heading = line.length <= MAX_HEADING_LINE ? HEADING.exec(line) : null;
    if (heading) {
      const text = plainInline(heading[2]);
      if (heading[1].length <= 2) {
        sections.push(text);
        sectionConcepts.push([]);
        sectionBullets.push([]);
      } else if (heading[1].length === 3 && sectionConcepts.length) {
        sectionConcepts[sectionConcepts.length - 1].push(text);
      }
      continue;
    }
    const bullet = BULLET.exec(line);
    if (bullet && sectionBullets.length) sectionBullets[sectionBullets.length - 1].push(plainInline(bullet[1]));
  }
  if (fence && fence.lines.length) codeBlocks.push({ lang: fence.lang, code: fence.lines.join('\n') }); // unclosed fence at the end

  const concepts = sectionConcepts.find((c) => c.length > 0) ?? [];
  const takeaways = sectionBullets.length > 1 ? sectionBullets[sectionBullets.length - 1] : [];
  return {
    sections: sections.filter(Boolean),
    concepts: concepts.filter(Boolean).slice(0, MAX_ITEMS),
    takeaways: takeaways.filter(Boolean).slice(0, MAX_ITEMS),
    codeBlocks: codeBlocks.filter((b) => b.code.trim()),
  };
}

const HTML_FENCES = /^(html5?|htm|xhtml|markup|svg|vue-html)$/;
const CSS_FENCES = /^(css3?)$/;
const JS_FENCES = /^(js|javascript|mjs|ecmascript)$/;

/**
 * A theory sample as the practice editor opens it (CodeWorkspace runs "html" in the preview iframe and "javascript" in its
 * console); null = it cannot run in the browser. CSS alone shows nothing, so it opens inside a <style> tag with a line for HTML.
 */
export function practiceCodeOf(block: TheoryCode): { language: 'html' | 'javascript'; code: string } | null {
  const lang = block.lang.trim().toLowerCase();
  const code = block.code.replace(/\s+$/, '');
  if (HTML_FENCES.test(lang) || (!lang && /^\s*</.test(code))) return { language: 'html', code };
  if (CSS_FENCES.test(lang)) return { language: 'html', code: `<style>\n${code}\n</style>\n\n<!-- HTML -->\n` };
  if (JS_FENCES.test(lang)) return { language: 'javascript', code };
  return null;
}

/** The sample the practice editor starts with: the first HTML one, else JavaScript, else CSS. */
export function firstPracticeSample(blocks: TheoryCode[]): { language: 'html' | 'javascript'; code: string } | null {
  const ranked = [HTML_FENCES, JS_FENCES, CSS_FENCES];
  for (const fences of ranked) {
    const block = blocks.find((b) => fences.test(b.lang));
    if (block) return practiceCodeOf(block);
  }
  const untyped = blocks.find((b) => !b.lang && practiceCodeOf(b));
  return untyped ? practiceCodeOf(untyped) : null;
}
