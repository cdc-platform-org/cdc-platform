/**
 * Compact 3-item trust list shown right under the primary CTA of a hero (home page and the DXF landing):
 * Google for Startups "G", an optional Microsoft for Startups / Azure line (right below Google), shield-check, lock. Texts are passed in already translated (each page owns its copy:
 * aiaHome.json / cncDxfApp.json). `tone="themed"` follows the site's light/dark theme (home hero);
 * `tone="dark"` is for heroes that are always on a dark background (DXF landing).
 */
import { Lock, ShieldCheck } from 'lucide-react';

interface HeroTrustStripProps {
  google: string;
  free: string;
  noCard: string;
  /** Optional "Backed by Microsoft for Startups · Powered by Microsoft Azure" line (already translated). */
  microsoft?: string;
  tone?: 'themed' | 'dark';
}

// Official Microsoft four-square mark in its brand colours, matching the full-colour Google "G" next to it.
function MicrosoftMark() {
  return (
    <svg viewBox="0 0 23 23" className="h-4 w-4 shrink-0" aria-hidden="true">
      <rect x="1" y="1" width="10" height="10" fill="#F25022" />
      <rect x="12" y="1" width="10" height="10" fill="#7FBA00" />
      <rect x="1" y="12" width="10" height="10" fill="#00A4EF" />
      <rect x="12" y="12" width="10" height="10" fill="#FFB900" />
    </svg>
  );
}

// Official 4-colour Google "G" (lucide has no brand icons).
function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" className="h-4 w-4 shrink-0" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
      <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 010-9.4l-7.9-6.1a24 24 0 000 21.6l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}

export default function HeroTrustStrip({ google, free, noCard, microsoft, tone = 'themed' }: HeroTrustStripProps) {
  const text = tone === 'dark' ? 'text-slate-300' : 'text-[color:var(--h-muted)]';
  const icon = tone === 'dark' ? 'text-cyan-300' : 'text-violet-600 dark:text-cyan-300';
  // Order: the two startup-program badges first (Google, then Microsoft), then the free-trial / no-card guarantees.
  const items = [{ key: 'google', node: <GoogleG />, label: google }];
  if (microsoft) items.push({ key: 'microsoft', node: <MicrosoftMark />, label: microsoft });
  items.push(
    { key: 'free', node: <ShieldCheck className={`h-4 w-4 shrink-0 ${icon}`} aria-hidden="true" />, label: free },
    { key: 'noCard', node: <Lock className={`h-4 w-4 shrink-0 ${icon}`} aria-hidden="true" />, label: noCard },
  );
  // Stacked on phones, wrapping row from sm up; items never break mid-label on desktop.
  return (
    <ul className="m-0 mt-5 flex list-none flex-col gap-2 p-0 sm:flex-row sm:flex-wrap sm:gap-x-5 sm:gap-y-2" data-testid="hero-trust-strip">
      {items.map((it) => (
        <li key={it.key} className={`flex items-center gap-2 text-[13px] font-medium leading-snug ${text}`}>
          {it.node}
          <span>{it.label}</span>
        </li>
      ))}
    </ul>
  );
}
