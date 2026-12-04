// Landing for signed-out visitors of the standalone Photo to CNC DXF app (pages/dxf/index.tsx): what it does,
// the four materials, how it works in three steps, the price line and sign-in / sign-up buttons that come back to "/".
// Signed-in visitors see the studio instead. Copy: public/locales/<lang>/cncDxfApp.json.
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { Anvil, Drill, FileCheck2, Layers, Ruler, ScanFace, Sparkles, TreePine, Upload } from 'lucide-react';
import DxfLogo from './DxfLogo';

const FEATURES = [
  { key: 'Layers', icon: Layers },
  { key: 'Size', icon: Ruler },
  { key: 'Ai', icon: ScanFace },
  { key: 'Preflight', icon: FileCheck2 },
] as const;

const MATERIALS = [
  { key: 'Wood', icon: TreePine },
  { key: 'Leather', icon: Layers },
  { key: 'Metal', icon: Anvil },
  { key: 'Router', icon: Drill },
] as const;

const STEPS = [
  { key: '1', icon: Upload },
  { key: '2', icon: Sparkles },
  { key: '3', icon: FileCheck2 },
] as const;

export default function DxfLanding() {
  const { t } = useTranslation('cncDxfApp');
  const { t: tc } = useTranslation('cncDxf');
  const primary = 'inline-flex items-center justify-center rounded-full bg-cdc-primary px-6 py-3 text-sm font-bold text-white shadow-lg shadow-cdc-primary/25 hover:opacity-90';
  const secondary = 'inline-flex items-center justify-center rounded-full border border-cdc-border bg-cdc-surface px-6 py-3 text-sm font-bold text-cdc-ink hover:bg-cdc-bg';

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <section className="grid items-center gap-10 py-12 md:grid-cols-[1.2fr_1fr] md:py-20">
        <div>
          <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-cdc-border bg-cdc-surface px-3 py-1 text-xs font-bold text-cdc-muted">
            <span className="h-2 w-2 rounded-full bg-[#ff0000]" aria-hidden />CUT
            <span className="h-2 w-2 rounded-full bg-[#0000ff]" aria-hidden />ENGRAVE
            <span>· DXF R12 · R2000 · SVG</span>
          </p>
          <h1 className="text-3xl font-black leading-tight tracking-tight md:text-5xl">{t('heroTitle')}</h1>
          <p className="mt-4 max-w-xl text-base text-cdc-muted md:text-lg">{t('heroSubtitle')}</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/auth/register?redirect=%2F" className={primary} data-testid="dxf-cta-register">{t('ctaStart')}</Link>
            <Link href="/auth/login?redirect=%2F" className={secondary}>{t('ctaLogin')}</Link>
          </div>
          <p className="mt-4 text-xs text-cdc-muted">{t('priceLine')}</p>
        </div>
        <div className="relative mx-auto w-full max-w-sm">
          <div className="rounded-3xl border border-cdc-border bg-[#c9a36b] p-6 shadow-2xl" aria-hidden>
            <div className="rounded-2xl bg-[#d9b882] p-6">
              <DxfLogo className="mx-auto h-48 w-48" />
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 pb-12 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map(({ key, icon: Icon }) => (
          <div key={key} className="rounded-2xl border border-cdc-border bg-cdc-surface p-5">
            <Icon className="h-6 w-6 text-cyan-600" aria-hidden />
            <h2 className="mt-3 text-sm font-black">{t(`feature${key}Title`)}</h2>
            <p className="mt-1 text-sm text-cdc-muted">{t(`feature${key}Body`)}</p>
          </div>
        ))}
      </section>

      <section className="pb-12">
        <h2 className="mb-4 text-xl font-black">{t('materialsTitle')}</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {MATERIALS.map(({ key, icon: Icon }) => (
            <div key={key} className="flex items-start gap-3 rounded-2xl border border-cdc-border bg-cdc-surface p-4">
              <Icon className="mt-0.5 h-5 w-5 shrink-0 text-cyan-600" aria-hidden />
              <div>
                <p className="text-sm font-bold">{tc(`preset${key}`)}</p>
                <p className="text-xs text-cdc-muted">{tc(`preset${key}Hint`)}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="pb-16">
        <h2 className="mb-4 text-xl font-black">{t('stepsTitle')}</h2>
        <ol className="grid gap-3 md:grid-cols-3">
          {STEPS.map(({ key, icon: Icon }) => (
            <li key={key} className="rounded-2xl border border-cdc-border bg-cdc-surface p-5">
              <span className="flex items-center gap-2 text-sm font-black"><Icon className="h-5 w-5 text-cyan-600" aria-hidden />{key}. {t(`step${key}Title`)}</span>
              <p className="mt-1 text-sm text-cdc-muted">{t(`step${key}Body`)}</p>
            </li>
          ))}
        </ol>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/auth/register?redirect=%2F" className={primary}>{t('ctaStart')}</Link>
        </div>
      </section>
    </div>
  );
}
