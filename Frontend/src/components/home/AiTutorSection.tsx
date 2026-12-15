/**
 * Homepage + /ai-tutor feature block for "AI რეპეტიტორი" (the Course Mentor tool, /dashboard/tools/course-mentor):
 * 24/7 personal tutoring and adaptive weak-spot practice for students, progress and weak-spot analytics for teachers.
 * Copy lives here (ka, and English for every other locale), same pattern as CareerPathSection. cdc-* tokens, lucide icons.
 */
import Link from 'next/link';
import { useRouter } from 'next/router';
import { ArrowRight, BarChart3, BookOpenCheck, Bot, Target } from 'lucide-react';
import SectionHeader from './SectionHeader';

const COPY = {
  ka: {
    eyebrow: 'ახალი',
    title: 'AI რეპეტიტორი',
    subtitle: 'პირადი მასწავლებელი 24/7: სტუდენტი სწავლობს საკუთარი ტემპით, მასწავლებელი კი ზუსტად ხედავს, სად უჭირთ.',
    cards: [
      { t: 'პირადი რეპეტიტორი დღე და ღამე', d: 'ახსნა ნაბიჯ-ნაბიჯ, მაგალითებით და შეკითხვებით. რეპეტიტორი გიწვევს ფიქრისკენ და არ გაძლევს მზა პასუხს.' },
      { t: 'ადაპტიური პრაქტიკა სუსტ თემაზე', d: 'შეცდომის შემდეგ AI ავტომატურად ამზადებს განმარტებას და დამატებით კითხვებს ზუსტად იმ თემაზე, სანამ არ აითვისებ.' },
      { t: 'ღრმა თეორია და 10-კითხვიანი ტესტი', d: 'ყოველ გაკვეთილზე: სტრუქტურირებული თეორია მაგალითებითა და ხშირი შეცდომებით, შემდეგ ტესტი დეტალური განმარტებებით.' },
      { t: 'მასწავლებლის ანალიტიკა', d: 'დასრულების პროცენტი, ტესტის ქულები, ზუსტი არასწორი პასუხები და „სად უჭირთ სტუდენტებს“ ერთ დაფაზე. შემდეგი გაკვეთილი ადრეც შეგიძლია გახსნა.' },
    ],
    student: 'დაიწყე სწავლა',
    teacher: 'მასწავლებლებისთვის',
  },
  en: {
    eyebrow: 'New',
    title: 'AI Tutor',
    subtitle: 'A personal tutor 24/7: students learn at their own pace, teachers see exactly where they struggle.',
    cards: [
      { t: 'Personal tutor, day and night', d: 'Step-by-step explanations with examples and questions. The tutor makes you think instead of handing you the answer.' },
      { t: 'Adaptive practice on weak spots', d: 'After a mistake the AI automatically prepares an explanation and extra questions on exactly that topic, until you master it.' },
      { t: 'Deep theory and a 10-question test', d: 'Every lesson: structured theory with examples and common pitfalls, then a test with a detailed explanation for every answer.' },
      { t: 'Teacher analytics', d: 'Completion, quiz scores, the exact wrong answers and "where students struggle" on one dashboard. Unlock the next lesson early for anyone who is ready.' },
    ],
    student: 'Start learning',
    teacher: 'For teachers',
  },
} as const;

const ICONS = [Bot, Target, BookOpenCheck, BarChart3];

export default function AiTutorSection({ headingLevel = 2 }: { headingLevel?: 1 | 2 }) {
  const { locale } = useRouter();
  const c = COPY[locale === 'ka' ? 'ka' : 'en'];
  return (
    <section id="ai-tutor" className="max-w-7xl mx-auto pt-16 sm:pt-24" aria-labelledby="ai-tutor-title">
      {headingLevel === 1 ? (
        <div className="mb-8 sm:mb-12 max-w-3xl">
          <span className="cdc-eyebrow mb-4">{c.eyebrow}</span>
          <h1 id="ai-tutor-title" style={{ lineHeight: 1.25 }} className="text-2xl sm:text-3xl lg:text-[2.5rem] font-extrabold tracking-tight text-cdc-ink">{c.title}</h1>
          <p className="mt-3 text-sm sm:text-base leading-relaxed text-cdc-muted">{c.subtitle}</p>
        </div>
      ) : (
        <SectionHeader id="ai-tutor-title" title={c.title} subtitle={c.subtitle} eyebrow={c.eyebrow} />
      )}
      <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4 lg:gap-5">
        {c.cards.map((card, i) => {
          const Icon = ICONS[i];
          return (
            <li key={card.t} data-reveal className="vip-card flex flex-col gap-3 p-5">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-cdc-primary-soft text-cdc-primary-ink">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <h3 className="text-base font-extrabold text-cdc-ink">{card.t}</h3>
              <p className="text-sm leading-relaxed text-cdc-muted">{card.d}</p>
            </li>
          );
        })}
      </ul>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/dashboard/tools/course-mentor/learn" className="vip-btn-primary no-underline">
          {c.student}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <Link href="/dashboard/tools/course-mentor" className="vip-btn-secondary no-underline">{c.teacher}</Link>
      </div>
    </section>
  );
}
