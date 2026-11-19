/**
 * Home "path to professional success" strip (2026-11-19): five short steps
 * Learn → Practice → Portfolio → Certificate → Professional opportunities, plus
 * a line about taking first orders on CDC (the /gigs marketplace exists).
 * Copy lives here (ka, and English for every other locale). Colours use the
 * cdc-* tokens, icons are lucide vectors; heading font rules come from globals.
 */
import Link from 'next/link';
import { useRouter } from 'next/router';
import { ArrowRight, BadgeCheck, BookOpen, Briefcase, FolderOpen, Hammer } from 'lucide-react';
import SectionHeader from './SectionHeader';

const COPY = {
  ka: {
    title: 'შენი გზა პროფესიული წარმატებისკენ',
    subtitle: 'ხუთი გასაგები ნაბიჯი თავიდან პირველ პროფესიულ შესაძლებლობამდე.',
    steps: [
      { t: 'სწავლა', d: 'გამოცდილი მენტორებისგან და ციფრული ინსტრუმენტებით' },
      { t: 'პრაქტიკა', d: 'რეალური დავალებები და სასწავლო სტუდიები' },
      { t: 'პორტფოლიო', d: 'შენი შესრულებული ნამუშევრები ერთ სივრცეში' },
      { t: 'სერტიფიკატი', d: 'ონლაინ გადამოწმებადი დოკუმენტი' },
      { t: 'პროფესიული შესაძლებლობები', d: 'ვაკანსიები და პროექტები' },
    ],
    orders: 'საკუთარი უნარებით პირველი შეკვეთები CDC-ის პლატფორმაზეც შეგიძლია მიიღო.',
    cta: 'შეკვეთების ნახვა',
  },
  en: {
    title: 'Your path to professional success',
    subtitle: 'Five clear steps from your first lesson to your first professional opportunity.',
    steps: [
      { t: 'Learn', d: 'From experienced mentors, supported by digital tools' },
      { t: 'Practice', d: 'Real tasks and hands-on learning studios' },
      { t: 'Portfolio', d: 'Your finished work in one place' },
      { t: 'Certificate', d: 'A document verifiable online' },
      { t: 'Professional opportunities', d: 'Vacancies and projects' },
    ],
    orders: 'You can also take your first orders with your own skills on the CDC platform.',
    cta: 'Browse orders',
  },
} as const;

const ICONS = [BookOpen, Hammer, FolderOpen, BadgeCheck, Briefcase];

export default function CareerPathSection() {
  const { locale } = useRouter();
  const c = COPY[locale === 'ka' ? 'ka' : 'en'];
  return (
    <section id="career-path" className="max-w-7xl mx-auto pt-16 sm:pt-24" aria-labelledby="career-path-title">
      <SectionHeader id="career-path-title" title={c.title} subtitle={c.subtitle} />
      <ol className="relative m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-5 md:gap-5">
        {c.steps.map((s, i) => {
          const Icon = ICONS[i];
          return (
            <li key={s.t} data-reveal className="vip-card relative flex flex-col gap-3 p-5">
              <span className="flex items-center justify-between">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-cdc-primary-soft text-cdc-primary-ink">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="text-xs font-bold tabular-nums text-cdc-muted">0{i + 1}</span>
              </span>
              <b className="text-base font-extrabold text-cdc-ink" style={{ lineHeight: 1.3 }}>{s.t}</b>
              <span className="text-sm leading-relaxed text-cdc-muted">{s.d}</span>
              {i < c.steps.length - 1 && (
                <ArrowRight className="absolute -right-4 top-1/2 z-10 hidden h-4 w-4 -translate-y-1/2 text-cdc-primary md:block" aria-hidden="true" />
              )}
            </li>
          );
        })}
      </ol>
      <div className="mt-6 flex flex-col items-start gap-3 rounded-2xl border border-cdc-border bg-cdc-primary-soft px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="m-0 text-sm font-semibold text-cdc-ink sm:text-base">{c.orders}</p>
        <Link href="/gigs" className="vip-btn-primary shrink-0 no-underline">
          {c.cta}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
