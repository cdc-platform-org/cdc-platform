// The five-step visual block of the Aia site: diagnostic -> personal Lego syllabus -> mentor chat -> proctored exam -> QR
// certificate. For a signed-in visitor each card is a real link into the product (the same pages work on this domain).
// Only what exists is promised: voice mode is labelled early access in the copy (the Voice Orb is a closed test today).
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { Blocks, ClipboardCheck, MessagesSquare, QrCode, ShieldCheck, type LucideIcon } from 'lucide-react';

const STEPS: Array<{ key: 's1' | 's2' | 's3' | 's4' | 's5'; icon: LucideIcon; href: string; tile: string }> = [
  { key: 's1', icon: ClipboardCheck, href: '/skill-test', tile: 'bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-200' },
  { key: 's2', icon: Blocks, href: '/dashboard/my-learning', tile: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-200' },
  { key: 's3', icon: MessagesSquare, href: '/dashboard/my-learning', tile: 'bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-950/50 dark:text-fuchsia-200' },
  { key: 's4', icon: ShieldCheck, href: '/dashboard', tile: 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-200' },
  { key: 's5', icon: QrCode, href: '/dashboard/certificates', tile: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200' },
];

export default function AiaSteps({ linked }: { linked: boolean }) {
  const { t } = useTranslation('aiaLanding');
  return (
    <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6" aria-labelledby="aia-steps-title" data-testid="aia-steps">
      {/* A light plate under the heading: it sits straight on the code rain of the page background, like the hero card above it. */}
      <div className="inline-block max-w-full rounded-2xl bg-cdc-surface/90 px-4 py-3 backdrop-blur-sm">
        <h2 id="aia-steps-title" className="text-2xl font-black tracking-tight sm:text-3xl">{t('steps.title')}</h2>
        <p className="mt-2 max-w-2xl text-cdc-muted">{t('steps.subtitle')}</p>
      </div>
      <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {STEPS.map((step, i) => {
          const Icon = step.icon;
          const body = (
            <>
              <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${step.tile}`}><Icon className="h-5 w-5" aria-hidden /></span>
              <span className="mt-3 block text-[11px] font-bold uppercase tracking-wide text-cdc-muted">{t('steps.step', { n: i + 1 })}</span>
              <span className="mt-1 block text-base font-black leading-snug">{t(`steps.${step.key}.title`)}</span>
              <span className="mt-1.5 block text-sm leading-relaxed text-cdc-muted">{t(`steps.${step.key}.body`)}</span>
            </>
          );
          return (
            <li key={step.key} className="rounded-2xl border border-cdc-border bg-cdc-surface p-4 shadow-sm">
              {linked ? <Link href={step.href} className="block rounded-xl no-underline hover:opacity-90">{body}</Link> : <div>{body}</div>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
