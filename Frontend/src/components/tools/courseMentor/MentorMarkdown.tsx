/**
 * Course Mentor — the one way model-written text is shown, so raw "##", "**", "---" or ``` never reach the page as plain text.
 *   - MentorMarkdown: multi-line fields (task instructions, feedback / quiz explanation, mentor chat and remedial replies,
 *     lesson evaluation, lesson and module summaries). It is the lesson-theory renderer (learn/TheoryMarkdown.tsx) in compact
 *     mode, after the same repair of stored shapes (learn/theoryLib.ts normalizeMentorText: "\n" escapes, a ```markdown wrapper).
 *   - MentorInline: one-line fields (titles, quiz options, objectives, topics, strengths...). Plain text unless the field has
 *     inline code or bold (learn/theoryLib.ts inlineMentorText), so ">=" or "*" stay as written; then only bold, italic and inline
 *     code are kept and any other element is unwrapped to its text. Links and images become plain text.
 * react-markdown escapes raw HTML, so neither ever renders model text as markup. The Backend prompts that write these fields
 * ask for the same Markdown shape: Backend services/courseMentorAgent/prompts/writingStyle.ts.
 */
import { Fragment, ReactNode, memo, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import type { Components } from 'react-markdown';
import TheoryMarkdown from './learn/TheoryMarkdown';
import { inlineMentorText, normalizeMentorText } from './learn/theoryLib';

function MentorMarkdownBase({ text, className = '' }: { text: string; className?: string }) {
  const markdown = useMemo(() => normalizeMentorText(text), [text]);
  if (!markdown) return null;
  return (
    <div className={className}>
      <TheoryMarkdown markdown={markdown} compact />
    </div>
  );
}

export const MentorMarkdown = memo(MentorMarkdownBase);

const INLINE_ALLOWED = ['p', 'strong', 'em', 'code', 'del'];

const INLINE_COMPONENTS: Components = {
  // inlineMentorText already folded line breaks, so there is one paragraph: unwrap it, add nothing (no stray space before "; ").
  p: ({ children }) => <Fragment>{children}</Fragment>,
  strong: ({ children }) => <strong className="font-bold">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  code: ({ children }) => (
    <code className="rounded bg-cdc-primary-soft px-1 py-px font-mono text-[0.9em] font-semibold text-cdc-primary-ink [overflow-wrap:anywhere]">{children}</code>
  ),
};

function MentorInlineBase({ text }: { text: string | null | undefined }): ReactNode {
  const source = useMemo(() => (text ? inlineMentorText(text) : null), [text]);
  if (!source?.text) return null;
  if (!source.markdown) return source.text;
  return (
    <ReactMarkdown allowedElements={INLINE_ALLOWED} unwrapDisallowed components={INLINE_COMPONENTS}>
      {source.text}
    </ReactMarkdown>
  );
}

export const MentorInline = memo(MentorInlineBase);

/** A list of one-line fields joined into one sentence ("a; b; c"), each rendered inline. */
export function MentorInlineList({ items, separator = '; ' }: { items: string[]; separator?: string }) {
  return (
    <>
      {items.map((item, i) => (
        <Fragment key={i}>
          {i > 0 && separator}
          <MentorInline text={item} />
        </Fragment>
      ))}
    </>
  );
}
