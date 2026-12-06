// The four reasons CDC + Aia is not another video course (cdc.org.ge homepage), plus one highlighted line for practical teaching.
// Copy: namespace aiaHome (9 locales). Every sentence matches code that exists - see the PR description for the evidence per pillar:
//  1 personalCourses (Lego syllabus built from modules, skips what the learner knows)
//  2 aiaKnowledge: only PUBLISHED + PUBLIC documents are indexed, a DRAFT is never used; AI-led courses re-check every 7 days by default
//    (CourseAgentConfig.updateIntervalDays)
//  3 lesson mentor chat in the nine teaching languages, around the clock; the Voice Orb is still closed (early access)
//  4 course exam -> CourseCertificate with a QR code and a public /verify page that also lists modules, tools and verified skills
import { useTranslation } from 'next-i18next';
import { BadgeCheck, Blocks, ClipboardCheck, LibraryBig, MessagesSquare, type LucideIcon } from 'lucide-react';

const PILLARS: Array<{ key: 'p1' | 'p2' | 'p3' | 'p4'; icon: LucideIcon }> = [
  { key: 'p1', icon: Blocks },
  { key: 'p2', icon: LibraryBig },
  { key: 'p3', icon: MessagesSquare },
  { key: 'p4', icon: BadgeCheck },
];

export default function AiaValuePillars() {
  const { t } = useTranslation('aiaHome');
  return (
    <section className="bg-cdc-bg" aria-labelledby="aia-pillars-title" data-testid="aia-pillars">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <h2 id="aia-pillars-title" className="text-2xl font-black tracking-tight text-cdc-ink sm:text-3xl">{t('pillars.title')}</h2>
        <p className="mt-2 max-w-2xl text-cdc-muted">{t('pillars.subtitle')}</p>
        <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PILLARS.map(({ key, icon: Icon }, index) => (
            <li key={key} className="flex flex-col rounded-2xl border border-cdc-border bg-cdc-surface p-5">
              <div className="flex items-center justify-between">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-200"><Icon className="h-5 w-5" aria-hidden /></span>
                <span className="text-xs font-black text-cdc-muted" aria-hidden>{String(index + 1).padStart(2, '0')}</span>
              </div>
              <h3 className="mt-4 text-base font-black text-cdc-ink">{t(`pillars.${key}.title`)}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-cdc-muted">{t(`pillars.${key}.body`)}</p>
            </li>
          ))}
        </ol>
        <p className="mt-4 flex items-start gap-3 rounded-2xl border border-violet-200 bg-violet-50 p-4 text-sm text-cdc-ink dark:border-violet-900 dark:bg-violet-950/30">
          <ClipboardCheck className="mt-0.5 h-5 w-5 shrink-0 text-violet-700 dark:text-violet-200" aria-hidden />
          <span><strong className="font-black">{t('pillars.practical.title')}.</strong> {t('pillars.practical.body')}</span>
        </p>
      </div>
    </section>
  );
}
