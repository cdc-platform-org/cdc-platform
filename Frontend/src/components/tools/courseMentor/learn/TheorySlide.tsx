/**
 * Personal Mentor (student) — the "lesson at a glance" slide above the theory text (TheoryPanel.tsx). Mentor lessons carry
 * no generated slide image (neither MentorLesson nor the session API has one), so the slide is built from the theory itself
 * (theoryLib.theoryOutline): the section path, the key concepts ("###" of the key-ideas section), the first code sample and
 * the summary bullets. Renders nothing when the page has none of these.
 */
import { useTranslation } from 'next-i18next';
import { CheckCircle2, Code2, Lightbulb, Presentation } from 'lucide-react';
import { plainInline, type TheoryOutline } from './theoryLib';

const PREVIEW_LINES = 9;

export const hasSlideContent = (o: TheoryOutline) => o.concepts.length > 0 || o.takeaways.length > 0 || o.codeBlocks.length > 0;

export default function TheorySlide({ title, outline }: { title: string; outline: TheoryOutline }) {
  const { t } = useTranslation('courseMentor');
  if (!hasSlideContent(outline)) return null;
  const sample = outline.codeBlocks[0];
  const sampleLines = sample ? sample.code.split('\n') : [];
  const preview = sampleLines.slice(0, PREVIEW_LINES).join('\n') + (sampleLines.length > PREVIEW_LINES ? '\n…' : '');

  return (
    <figure className="m-0 overflow-hidden rounded-2xl border border-cdc-border bg-cdc-surface shadow-sm">
      <div className="bg-gradient-to-br from-violet-700 via-cdc-primary to-cyan-500 px-5 py-5 text-white">
        <p className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.14em] text-white/80">
          <Presentation className="h-3.5 w-3.5" aria-hidden />{t('learn.theory.slideLabel')}
        </p>
        <p className="mt-1 text-lg md:text-xl font-extrabold leading-snug">{plainInline(title)}</p>
        {outline.sections.length > 1 && (
          <ol className="mt-3 flex flex-wrap gap-1.5 p-0 list-none">
            {outline.sections.map((s, i) => (
              <li key={i} className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold backdrop-blur-sm">{i + 1}. {s}</li>
            ))}
          </ol>
        )}
      </div>

      {(outline.concepts.length > 0 || sample) && (
        <div className={`grid gap-4 p-4 md:p-5 ${outline.concepts.length > 0 && sample ? 'md:grid-cols-2' : ''}`}>
          {outline.concepts.length > 0 && (
            <div>
              <p className="mb-2 inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-cdc-muted">
                <Lightbulb className="h-4 w-4 text-amber-500" aria-hidden />{t('learn.theory.concepts')}
              </p>
              <ol className="m-0 space-y-2 p-0 list-none">
                {outline.concepts.map((c, i) => (
                  <li key={i} className="flex items-start gap-2.5 text-sm font-semibold text-cdc-ink">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cdc-primary-soft text-xs font-extrabold text-cdc-primary-ink">{i + 1}</span>
                    <span className="min-w-0 pt-0.5">{c}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          {sample && (
            <div className="min-w-0">
              <p className="mb-2 inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-cdc-muted">
                <Code2 className="h-4 w-4 text-cyan-500" aria-hidden />{t('learn.theory.example')}{sample.lang ? ` · ${sample.lang}` : ''}
              </p>
              <pre className="m-0 max-w-full overflow-x-auto rounded-xl border border-slate-700/80 bg-[#0d1117] p-3 font-mono text-[12px] leading-relaxed text-slate-200"><code>{preview}</code></pre>
            </div>
          )}
        </div>
      )}

      {outline.takeaways.length > 0 && (
        <div className="border-t border-cdc-border bg-cdc-primary/5 px-4 py-3 md:px-5">
          <p className="mb-2 text-xs font-extrabold uppercase tracking-wide text-cdc-muted">{t('learn.theory.takeaways')}</p>
          <ul className="m-0 grid gap-1.5 p-0 list-none sm:grid-cols-2">
            {outline.takeaways.map((item, i) => (
              <li key={i} className="flex items-start gap-2 text-sm text-cdc-ink">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden /><span className="min-w-0">{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </figure>
  );
}
