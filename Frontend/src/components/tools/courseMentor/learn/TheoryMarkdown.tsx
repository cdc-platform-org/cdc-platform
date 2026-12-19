/**
 * Personal Mentor (student) — renders the lesson theory Markdown (TheoryPanel.tsx) with the page's own typography:
 * accented "##" headings, "###" sub-headings, soft dividers for "---", inline code as small badges and fenced code as a
 * dark bordered block with a Copy button (and "Try in editor" for HTML/CSS/JS, which opens it in the practice editor).
 * The old `prose` classes did nothing: the Tailwind typography plugin is not installed, so headings looked like body text.
 * GitHub-flavoured Markdown (remark-gfm) is on because the theory prompt asks for tables (Backend tutorPrompts.ts buildTheoryPrompt):
 * without it a table printed as raw "| a | b |" lines. It also gives ~~strikethrough~~, task lists and bare-URL links.
 * The same renderer, in compact mode, shows every other Course Mentor text (MentorMarkdown.tsx).
 * react-markdown escapes raw HTML, so model-written text never becomes markup. Pure parsing helpers: theoryLib.ts.
 */
import { ReactNode, memo, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import ReactMarkdown from 'react-markdown';
import type { Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy, Play } from 'lucide-react';
import { TheoryCode, practiceCodeOf } from './theoryLib';

// The hast node react-markdown passes as `node` (structural: the hast types are not a direct dependency of the app).
type HastNode = { type: string; value?: string; tagName?: string; properties?: Record<string, unknown>; children?: HastNode[] };

const hastText = (node: HastNode): string => (node.type === 'text' ? node.value ?? '' : (node.children ?? []).map(hastText).join(''));

/** Language + text of a fenced block from its <pre><code class="language-x"> node. */
function fencedCode(pre: HastNode | undefined): TheoryCode {
  const code = pre?.children?.find((c) => c.type === 'element' && c.tagName === 'code');
  const classes = code?.properties?.className;
  const langClass = Array.isArray(classes) ? classes.map(String).find((c) => c.startsWith('language-')) : undefined;
  return { lang: langClass ? langClass.slice('language-'.length) : '', code: (code ? hastText(code) : pre ? hastText(pre) : '').replace(/\n$/, '') };
}

export function CodeBlock({ block, onTry }: { block: TheoryCode; onTry?: (block: TheoryCode) => void }) {
  const { t } = useTranslation('courseMentor');
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const tryIt = onTry && practiceCodeOf(block) ? onTry : undefined;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(block.code);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    } catch {
      // No clipboard (insecure context / denied): the code stays selectable by hand.
    }
  };

  return (
    <div className="my-4 overflow-hidden rounded-xl border border-slate-700/80 bg-[#0d1117] shadow-sm">
      <div className="flex items-center gap-2 border-b border-slate-800 bg-[#11161d] px-3 py-1.5">
        <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-400">{block.lang || t('learn.theory.code')}</span>
        <div className="ml-auto flex items-center gap-1">
          {tryIt && (
            <button type="button" onClick={() => tryIt(block)}
              className="inline-flex items-center gap-1 rounded-md border-none bg-slate-800 px-2 py-1 text-[11px] font-bold text-emerald-300 cursor-pointer">
              <Play className="h-3 w-3" aria-hidden />{t('learn.theory.tryInEditor')}
            </button>
          )}
          <button type="button" onClick={() => void copy()} aria-label={t('learn.theory.copy')}
            className="inline-flex items-center gap-1 rounded-md border-none bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-300 cursor-pointer">
            {copied ? <Check className="h-3 w-3 text-emerald-300" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
            <span aria-live="polite">{copied ? t('learn.theory.copied') : t('learn.theory.copy')}</span>
          </button>
        </div>
      </div>
      <pre className="m-0 max-w-full overflow-x-auto p-4 font-mono text-[12.5px] leading-relaxed text-slate-200"><code>{block.code}</code></pre>
    </div>
  );
}

// Module-level, so react-markdown gets the same plugin list on every render.
const REMARK_PLUGINS = [remarkGfm];

function makeComponents(onTry?: (block: TheoryCode) => void, compact = false): Components {
  if (compact) return { ...pageComponents(onTry), ...COMPACT };
  return pageComponents(onTry);
}

// Compact mode (MentorMarkdown.tsx: chat bubbles, task cards, feedback, evaluations, plan summaries): smaller headings and
// spacing, and text colour inherited, so a green or red result box keeps its own colour. Code blocks stay the page's.
const COMPACT: Components = {
  h1: ({ children }) => <p className="mt-3 first:mt-0 mb-1.5 text-[15px] font-extrabold leading-snug">{children}</p>,
  h2: ({ children }) => <p className="mt-3 first:mt-0 mb-1.5 text-[15px] font-extrabold leading-snug">{children}</p>,
  h3: ({ children }) => <p className="mt-2.5 first:mt-0 mb-1 font-bold">{children}</p>,
  h4: ({ children }) => <p className="mt-2 first:mt-0 mb-1 font-bold">{children}</p>,
  p: ({ children }) => <p className="my-2 first:mt-0 last:mb-0 leading-relaxed">{children}</p>,
  strong: ({ children }) => <strong className="font-bold">{children}</strong>,
  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5 marker:text-cdc-primary">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5 marker:font-bold marker:text-cdc-primary">{children}</ol>,
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  hr: () => <hr className="my-3 h-px border-0 bg-cdc-border" />,
  // No clickable links: these texts are model output that a learner can steer (the lesson chat feeds the evaluation the teacher
  // reads), so "[submitted work](https://phish.example)" would become a disguised link. The words stay, the link does not.
  a: ({ children }) => <span className="font-semibold">{children}</span>,
};

function pageComponents(onTry?: (block: TheoryCode) => void): Components {
  const heading = (props: { children?: ReactNode }) => (
    <h2 className="mt-8 first:mt-0 mb-3 flex items-start gap-2.5 text-lg md:text-xl font-extrabold leading-snug text-cdc-ink">
      <span className="mt-1 h-5 w-1.5 shrink-0 rounded-full bg-gradient-to-b from-cdc-primary to-cyan-400" aria-hidden />
      <span className="min-w-0">{props.children}</span>
    </h2>
  );
  return {
    h1: heading,
    h2: heading,
    h3: ({ children }) => <h3 className="mt-6 mb-2 text-base font-extrabold text-cdc-primary-ink">{children}</h3>,
    h4: ({ children }) => <h4 className="mt-4 mb-1.5 text-sm font-bold text-cdc-ink">{children}</h4>,
    p: ({ children }) => <p className="my-3 leading-7 text-cdc-ink">{children}</p>,
    strong: ({ children }) => <strong className="font-bold text-cdc-ink">{children}</strong>,
    em: ({ children }) => <em className="italic">{children}</em>,
    ul: ({ children }) => <ul className="my-3 list-disc space-y-1.5 pl-6 marker:text-cdc-primary">{children}</ul>,
    ol: ({ children }) => <ol className="my-3 list-decimal space-y-1.5 pl-6 marker:font-bold marker:text-cdc-primary">{children}</ol>,
    li: ({ children }) => <li className="leading-7 text-cdc-ink">{children}</li>,
    a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold text-cdc-primary-ink underline">{children}</a>,
    blockquote: ({ children }) => (
      <blockquote className="my-4 rounded-r-xl border-l-4 border-cyan-400 bg-cyan-50 px-4 py-1 text-cdc-ink dark:bg-cyan-500/10">{children}</blockquote>
    ),
    hr: () => <hr className="my-7 h-px border-0 bg-gradient-to-r from-transparent via-cdc-primary/40 to-transparent" />,
    // Only inline code reaches this: fenced blocks are rendered whole by `pre` below.
    code: ({ children }) => (
      <code className="rounded-md border border-cdc-primary/20 bg-cdc-primary-soft px-1.5 py-0.5 font-mono text-[0.85em] font-semibold text-cdc-primary-ink [overflow-wrap:anywhere]">{children}</code>
    ),
    pre: ({ node }) => <CodeBlock block={fencedCode(node as unknown as HastNode | undefined)} onTry={onTry} />,
    // Tables (GFM): a bordered card that scrolls sideways on phones instead of stretching the page. `style` carries the column alignment.
    table: ({ children }) => (
      <div className="my-4 max-w-full overflow-x-auto rounded-xl border border-cdc-border">
        <table className="w-full border-collapse text-sm [overflow-wrap:normal]">{children}</table>
      </div>
    ),
    thead: ({ children }) => <thead className="bg-cdc-primary-soft text-cdc-primary-ink">{children}</thead>,
    tr: ({ children }) => <tr className="border-b border-cdc-border last:border-b-0 even:bg-cdc-bg">{children}</tr>,
    th: ({ children, style }) => <th style={style} className="px-3 py-2 text-left font-extrabold">{children}</th>,
    td: ({ children, style }) => <td style={style} className="px-3 py-2 align-top text-cdc-ink">{children}</td>,
    del: ({ children }) => <del className="text-cdc-muted">{children}</del>,
  };
}

/** onTry should be stable (useCallback): a new function re-creates the components and re-mounts every code block. Memoised:
 *  typing in the practice editor re-renders TheoryPanel, and the long page should not be parsed again on every key. */
function TheoryMarkdown({ markdown, onTry, compact = false }: { markdown: string; onTry?: (block: TheoryCode) => void; compact?: boolean }) {
  const components = useMemo(() => makeComponents(onTry, compact), [onTry, compact]);
  return (
    <div className={`min-w-0 [overflow-wrap:anywhere] ${compact ? 'text-sm' : 'text-[15px]'}`}>
      {/* No images: a model-written ![](https://...) would load a third-party URL (tracking pixel) when the theory opens. */}
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={components} disallowedElements={['img']}>{markdown}</ReactMarkdown>
    </div>
  );
}

export default memo(TheoryMarkdown);
