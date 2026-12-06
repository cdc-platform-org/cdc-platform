// "A certificate that shows what you can do": what the QR certificate and its public /verify page list (modules passed,
// practical tools included in the course, verified skills) plus a box to check a certificate by its code. The copy only
// describes what the verification page really returns (Backend services/learning/certificatePassport.ts); the structure
// note says "follows the order of the Europass supplement" and "not an accredited qualification" on purpose.
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { BadgeCheck, Boxes, ListChecks, QrCode, Search, type LucideIcon } from 'lucide-react';

const ITEMS: Array<{ key: 'i1' | 'i2' | 'i3' | 'i4'; icon: LucideIcon }> = [
  { key: 'i1', icon: ListChecks },
  { key: 'i2', icon: Boxes },
  { key: 'i3', icon: BadgeCheck },
  { key: 'i4', icon: QrCode },
];

export default function AiaPassport() {
  const { t } = useTranslation('aiaLanding');
  const router = useRouter();
  const [code, setCode] = useState('');

  const check = (e: FormEvent) => {
    e.preventDefault();
    const clean = code.trim();
    if (clean) router.push(`/verify/${encodeURIComponent(clean)}`);
  };

  return (
    <section id="certificate" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-14 sm:px-6" aria-labelledby="aia-passport-title" data-testid="aia-passport">
      <div className="grid gap-8 lg:grid-cols-2 lg:items-start">
        <div>
          <h2 id="aia-passport-title" className="text-2xl font-black tracking-tight sm:text-3xl">{t('passport.title')}</h2>
          <p className="mt-2 text-cdc-muted">{t('passport.intro')}</p>
          <ul className="mt-6 space-y-3">
            {ITEMS.map(({ key, icon: Icon }) => (
              <li key={key} className="flex items-center gap-3 text-sm font-semibold">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200"><Icon className="h-5 w-5" aria-hidden /></span>
                {t(`passport.${key}`)}
              </li>
            ))}
          </ul>
          <p className="mt-5 text-xs leading-relaxed text-cdc-muted">{t('passport.note')}</p>
        </div>
        <form onSubmit={check} className="rounded-2xl border border-cdc-border bg-cdc-surface p-5 shadow-sm" data-testid="aia-cert-check">
          <h3 className="text-base font-black">{t('passport.check.title')}</h3>
          <label htmlFor="aia-cert-code" className="mt-3 block text-sm font-semibold">{t('passport.check.label')}</label>
          <div className="mt-1.5 flex gap-2">
            <input id="aia-cert-code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={80} placeholder={t('passport.check.placeholder')} autoComplete="off"
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-cdc-border bg-cdc-bg px-3 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            <button type="submit" className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white hover:bg-emerald-700"><Search className="h-4 w-4" aria-hidden />{t('passport.check.button')}</button>
          </div>
          <p className="mt-2 text-xs text-cdc-muted">{t('passport.check.hint')}</p>
        </form>
      </div>
    </section>
  );
}
