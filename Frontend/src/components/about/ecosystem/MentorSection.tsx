/**
 * "Personal assistant mentor" section: what it is, four highlights and a
 * role-based how-to (teacher / student / self-learner) as accessible tabs
 * with direct links into the tool (/dashboard/tools/course-mentor[/learn]).
 */
import { useRef, useState, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { ArrowRight, BarChart3, GraduationCap, Languages, LibraryBig, RefreshCcw, School, UserRound, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { IconTile, panel, SectionHeading } from './shared';

const HIGHLIGHTS = [['languages', Languages], ['updates', RefreshCcw], ['reports', BarChart3], ['free', Users]] as const;
const TEACHER = '/dashboard/tools/course-mentor';
const LEARN = '/dashboard/tools/course-mentor/learn';

type Role = { key: 'teacher' | 'student' | 'self'; Icon: LucideIcon; steps: number; ctas: { label: string; href: string }[] };
const ROLES: Role[] = [
  { key: 'teacher', Icon: School, steps: 3, ctas: [{ label: 'teacherCta', href: TEACHER }] },
  { key: 'student', Icon: GraduationCap, steps: 3, ctas: [{ label: 'studentCta', href: LEARN }] },
  { key: 'self', Icon: UserRound, steps: 2, ctas: [{ label: 'selfCta', href: TEACHER }, { label: 'selfCta2', href: LEARN }] },
];

export default function MentorSection() {
  const { t } = useTranslation('about');
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const role = ROLES[active];

  // Roving focus per the WAI-ARIA tabs pattern: arrows / Home / End.
  const onKeyDown = (event: KeyboardEvent) => {
    const last = ROLES.length - 1;
    const next = event.key === 'ArrowRight' ? (active + 1) % ROLES.length
      : event.key === 'ArrowLeft' ? (active - 1 + ROLES.length) % ROLES.length
      : event.key === 'Home' ? 0 : event.key === 'End' ? last : null;
    if (next === null) return;
    event.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  };

  return <section id="personal-mentor" aria-labelledby="personal-mentor-title" className="mb-20 scroll-mt-28">
    <SectionHeading id="personal-mentor-title" eyebrow={t('mentor.eyebrow')} title={t('mentor.title')} />
    <div className="grid gap-6">
      <article className={`${panel} p-7 sm:p-9`}>
        <IconTile Icon={LibraryBig} />
        <h3 className="text-lg font-bold">{t('mentor.descriptionTitle')}</h3>
        <p className="mt-4 max-w-4xl text-sm leading-relaxed text-cdc-muted sm:text-base">{t('mentor.description')}</p>
      </article>
      <div>
        <h3 className="mb-4 text-lg font-bold">{t('mentor.highlightsTitle')}</h3>
        <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4">
          {HIGHLIGHTS.map(([key, Icon]) => <li key={key} className={`${panel} flex gap-4 p-5 lg:flex-col lg:gap-3`}>
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-cdc-primary-soft text-cdc-primary-ink"><Icon size={18} strokeWidth={1.75} aria-hidden="true" /></span>
            <div><p className="text-sm font-bold text-cdc-ink">{t(`mentor.${key}Title`)}</p><p className="mt-1.5 text-xs leading-relaxed text-cdc-muted">{t(`mentor.${key}Text`)}</p></div>
          </li>)}
        </ul>
      </div>
    </div>

    <div className={`${panel} mt-6 p-6 sm:p-8`}>
      <h3 className="text-lg font-bold">{t('mentor.guideTitle')}</h3>
      <p className="mt-2 text-sm text-cdc-muted">{t('mentor.guideIntro')}</p>
      <div role="tablist" aria-label={t('mentor.guideTitle')} onKeyDown={onKeyDown} className="mt-6 flex gap-2 overflow-x-auto pb-1">
        {ROLES.map((item, index) => {
          const selected = index === active;
          return <button key={item.key} ref={node => { tabs.current[index] = node; }} type="button" role="tab" id={`mentor-tab-${item.key}`} aria-selected={selected} aria-controls={`mentor-panel-${item.key}`} tabIndex={selected ? 0 : -1} onClick={() => setActive(index)}
            className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold transition-colors sm:text-sm ${selected ? 'border-cdc-primary bg-cdc-primary text-white' : 'border-cdc-border bg-cdc-surface text-cdc-muted hover:text-cdc-ink'}`}>
            <item.Icon size={16} aria-hidden="true" />{t(`mentor.${item.key}Tab`)}
          </button>;
        })}
      </div>
      <div role="tabpanel" id={`mentor-panel-${role.key}`} aria-labelledby={`mentor-tab-${role.key}`} className="mt-6">
        <ol className="m-0 grid list-none gap-4 p-0 md:grid-cols-3">
          {Array.from({ length: role.steps }, (_, i) => <li key={i} className="rounded-lg border border-cdc-border p-5">
            <span className="text-[11px] font-bold uppercase tracking-widest text-cdc-primary-ink">{t('mentor.step', { n: i + 1 })}</span>
            <p className="mt-2 text-sm leading-relaxed text-cdc-ink">{t(`mentor.${role.key}Step${i + 1}`)}</p>
          </li>)}
        </ol>
        <div className="mt-6 flex flex-wrap gap-3">
          {role.ctas.map((cta, i) => <Link key={cta.label} href={cta.href} className={i === 0 ? 'learning-primary no-underline' : 'inline-flex min-h-[2.75rem] items-center gap-2 rounded-xl border border-cdc-border bg-cdc-surface px-4 text-[.8125rem] font-bold text-cdc-ink no-underline transition-colors hover:border-cdc-primary/40'}>
            {t(`mentor.${cta.label}`)}<ArrowRight size={16} aria-hidden="true" />
          </Link>)}
        </div>
      </div>
    </div>
  </section>;
}
