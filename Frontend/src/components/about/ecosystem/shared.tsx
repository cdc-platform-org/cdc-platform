/**
 * Shared bits for the About page's ecosystem sections (hero copy, AI engine,
 * personal mentor, proctoring, certificate). Copy lives in
 * public/locales/<lang>/about.json; styling mirrors AboutHubPage's panels.
 */
import type { LucideIcon } from 'lucide-react';

export const panel = 'rounded-xl border border-cdc-border bg-cdc-surface';

export function SectionHeading({ eyebrow, title, intro, id }: { eyebrow: string; title: string; intro?: string; id?: string }) {
  return <header className="mb-8 max-w-3xl">
    <p className="mb-3 text-xs font-bold uppercase tracking-widest text-cdc-primary-ink">{eyebrow}</p>
    <h2 id={id} className="text-2xl font-black sm:text-3xl">{title}</h2>
    {intro && <p className="mt-4 text-sm leading-relaxed text-cdc-muted sm:text-base">{intro}</p>}
  </header>;
}

export function IconTile({ Icon }: { Icon: LucideIcon }) {
  return <span className="mb-5 inline-flex h-11 w-11 items-center justify-center rounded-lg border border-cdc-primary/20 bg-cdc-primary-soft text-cdc-primary-ink">
    <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
  </span>;
}

export function FeatureCard({ Icon, title, text }: { Icon: LucideIcon; title: string; text: string }) {
  return <article className={`${panel} p-6 sm:p-7`}>
    <IconTile Icon={Icon} />
    <h3 className="text-base font-bold sm:text-lg">{title}</h3>
    <p className="mt-3 text-sm leading-relaxed text-cdc-muted">{text}</p>
  </article>;
}
