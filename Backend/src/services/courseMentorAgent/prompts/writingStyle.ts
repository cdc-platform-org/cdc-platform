/**
 * Course Mentor Agent — writing-quality rules shared by every prompt that writes text a learner or teacher reads
 * (curriculum plan, mentor chat, theory page, practice tasks, homework, the lesson test, grading feedback, remedial help).
 * Exports: writingRules, georgianStyleRules, markdownRules.
 *
 * Two parts:
 *  - Markdown hygiene (every locale): the frontend renders these fields with react-markdown, and broken syntax
 *    (a "##" without a space, an unclosed ``` fence, the whole page wrapped in ```markdown) shows up as raw symbols.
 *  - Georgian style (locale "ka" only): natural, literary Georgian, technical terms in inline code with the Georgian
 *    case suffix after it (`HTML`-ის). Aligned with the repo rule (.claude/rules/ai-features.md: correct cases, no
 *    English calques) and with Book Studio's calque/filler lexicon, which is reused here rather than copied.
 * The prompt builders themselves live in tutorPrompts.ts and plannerPrompts.ts.
 */
import { KA_CALQUES, KA_FILLERS } from '../../bookStudio/languages/lexicons';

/** How the model returns its text: one Markdown document, or JSON whose string fields carry the text. */
export type WritingFormat = 'markdown' | 'json';

export function markdownRules(format: WritingFormat): string {
  const common = `- Valid, clean Markdown (CommonMark): a heading is "## " or "### " at the start of its own line with a space after the hashes; leave a blank line before and after every heading, list, table and code block.
- Short readable paragraphs (2-4 sentences). Bullet lists with "- ", numbered lists with "1. ".
- Code samples go in fenced blocks with a language tag (\`\`\`html, \`\`\`css, \`\`\`javascript, \`\`\`python, \`\`\`sql ...); code words inside a sentence go in single backticks.
- Close every fence, every **bold** and every \`code\` span you open. Never leave stray or decorative symbols ("#", "**", "*", "---", "\`\`\`") as plain text, never wrap the whole answer in a \`\`\`markdown fence, never indent ordinary text by 4 spaces, and write no HTML tags outside code.`;
  if (format === 'markdown') return common;
  return `${common}
- Inside JSON string values a line break is the JSON escape \\n; never escape it twice (no literal backslash-n in the text).
- Multi-line fields (instructions, modelAnswer, feedback, explanation, summary, courseSummary, homework description) may use the Markdown above. One-line fields (title, options, optionNotes, rubric items, objectives, flow steps, practice-idea descriptions, deliverable, realWorldExample, strengths, mistakes, other list items) are a single plain sentence or phrase: no headings, lists, bold or code fences; single backticks only around code.
- "topic" / "topics" are matching keys: plain words exactly as the lesson lists them, never with backticks or any Markdown.`;
}

export function georgianStyleRules(): string {
  const calques = KA_CALQUES.map((c) => `"${c.pattern}" -> ${c.prefer}`).join('; ');
  return `GEORGIAN LANGUAGE QUALITY (the text is in Georgian)
- Write natural, literary, grammatically and orthographically correct Georgian (სუფთა, გამართული, ბუნებრივი ქართული), as a good Georgian textbook author would. Think in Georgian; never translate English or Russian sentence by sentence.
- Correct case endings and agreement (ბრუნვა, რიცხვი, ზმნის პირი და სერია), correct postpositions and verb forms, natural Georgian word order. Prefer active verbs to bureaucratic noun phrases.
- No English or Russian calques and no officialese. Prefer, for example: ${calques}. Never open with filler such as: ${KA_FILLERS.map((f) => `"${f}"`).join(', ')}.
- Use established Georgian terms where they exist (ცვლადი, ფუნქცია, ელემენტი, ატრიბუტი, ციკლი, პირობა); do not transliterate English words into Georgian letters when a Georgian word exists, and do not mix Latin letters into Georgian words.
- Technical terms, names of technologies, tags, commands and code keep their exact original form inside inline code backticks, and the Georgian case suffix follows the closing backtick with a hyphen: \`HTML\`-ის, \`CSS\`-ით, \`DOM\`-ში, \`<!DOCTYPE html>\`-ით, \`<div>\`-ს. Never transliterate them (not "ჰტმლ") and never put the suffix inside the backticks. (Topic names are the one exception: no backticks, see above.)
- Georgian punctuation: quotation marks „ასე“, a comma before "რომ" and "რადგან" in subordinate clauses, no space before a comma or full stop.
- Before answering, re-read your Georgian once and fix any wrong case ending, agreement, word order or typo.`;
}

// The other locales of plannerPrompts.LOCALE_NAMES (not imported: plannerPrompts imports this file).
const KNOWN_NON_GEORGIAN = new Set(['en', 'de', 'es', 'fr', 'tr', 'uk', 'az', 'hy']);

/**
 * The block appended to a prompt: Markdown hygiene for every locale, plus the Georgian style rules when the text is in Georgian.
 * Kept short and deterministic so prompt tests can assert it and token cost stays flat.
 */
export function writingRules(locale: string, format: WritingFormat): string {
  const blocks = [`WRITING QUALITY\n${markdownRules(format)}`];
  // languageName() falls back to Georgian for an unknown locale, so the Georgian rules follow the same fallback.
  if (locale === 'ka' || !KNOWN_NON_GEORGIAN.has(locale)) blocks.push(georgianStyleRules());
  return `\n\n${blocks.join('\n\n')}`;
}
