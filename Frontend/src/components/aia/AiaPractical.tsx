// "Every lesson is practical": the three things Aia does that a video course does not. Each line matches code that exists:
// quizzes scored on the spot with an explanation per option (personalCourses lessonPrompt quiz / courseMentorAgent QUIZ tasks),
// written and practical answers graded against a rubric (courseMentorAgent/taskService.ts), and the in-lesson mentor chat that gives
// hints and guiding questions instead of a finished answer (the Socratic rules in the mentor prompts). Shared with the CDC homepage.
import { useTranslation } from 'next-i18next';
import { ClipboardList, FileCheck2, LifeBuoy, type LucideIcon } from 'lucide-react';

const ITEMS: Array<{ key: 'p1' | 'p2' | 'p3'; icon: LucideIcon }> = [
  { key: 'p1', icon: ClipboardList },
  { key: 'p2', icon: FileCheck2 },
  { key: 'p3', icon: LifeBuoy },
];

export default function AiaPractical({ ns = 'aiaLanding', prefix = 'practical' }: { ns?: string; prefix?: string }) {
  const { t } = useTranslation(ns);
  return (
    <section className="border-y border-cdc-border bg-cdc-surface/85" aria-labelledby="aia-practical-title" data-testid="aia-practical">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <h2 id="aia-practical-title" className="text-2xl font-black tracking-tight text-cdc-ink sm:text-3xl">{t(`${prefix}.title`)}</h2>
        <p className="mt-2 max-w-2xl text-cdc-muted">{t(`${prefix}.intro`)}</p>
        <ul className="mt-8 grid gap-4 md:grid-cols-3">
          {ITEMS.map(({ key, icon: Icon }) => (
            <li key={key} className="rounded-2xl border border-cdc-border bg-cdc-bg p-5">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-200"><Icon className="h-5 w-5" aria-hidden /></span>
              <h3 className="mt-3 text-base font-black text-cdc-ink">{t(`${prefix}.${key}.title`)}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-cdc-muted">{t(`${prefix}.${key}.body`)}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
