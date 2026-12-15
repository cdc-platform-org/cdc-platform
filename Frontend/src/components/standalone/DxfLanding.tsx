// Landing for signed-out visitors of Photo to CNC DXF (pages/dxf/index.tsx, inside <ToolAccessGate landing>):
// a high-contrast hero with the Before -> After visual (the built-in default picture), the admin-managed showcase
// photos when there are any (Admin -> Ecosystem tools, Backend GET /api/tool-access/tools/cnc-dxf/showcase), the 3-step flow (upload -> tune contours -> export for
// LightBurn / VCarve / RDWorks), the free-trial card, features, materials and the tool's usage rules + video.
// Every "start" button calls `onStart` (sign-in / Google modal; the gate then starts the free trial).
// Copy: public/locales/<lang>/cncDxfApp.json (+ preset names from cncDxf.json).
import { useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Anvil, ArrowRight, Check, Drill, Images, FileCheck2, Gift, Layers, PlayCircle, Ruler, ScanFace, SlidersHorizontal, TreePine, Upload } from 'lucide-react';
import DxfBeforeAfter from './DxfBeforeAfter';
import HeroTrustStrip from '../common/HeroTrustStrip';
import ToolUsageRules from '../tools/ToolUsageRules';
import VideoEmbed from '../shared/VideoEmbed';
import { useToolTutorialVideo } from '../tools/useToolTutorialVideo';
import { getToolShowcase, type ToolShowcaseItem } from '../../services/toolAccessService';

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
  { key: '2', icon: SlidersHorizontal },
  { key: '3', icon: FileCheck2 },
] as const;

const TRIAL_POINTS = ['trialPoint1', 'trialPoint2', 'trialPoint3', 'trialPoint4'] as const;

export default function DxfLanding({ onStart, trialDays = 7 }: { onStart: () => void; trialDays?: number }) {
  const { t } = useTranslation('cncDxfApp');
  const { t: tc } = useTranslation('cncDxf');
  const video = useToolTutorialVideo('cnc-dxf');
  const [showcase, setShowcase] = useState<ToolShowcaseItem[]>([]);
  useEffect(() => {
    let alive = true;
    // Optional content: on any error the landing simply keeps its built-in pictures.
    getToolShowcase('cnc-dxf').then((list) => { if (alive) setShowcase(list); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const primary = 'inline-flex items-center justify-center gap-2 rounded-full bg-cyan-400 px-7 py-3.5 text-sm font-black text-slate-950 shadow-lg shadow-cyan-500/30 transition hover:bg-cyan-300 focus:outline-none focus-visible:ring-4 focus-visible:ring-cyan-200';

  return (
    <div>
      <section className="relative overflow-hidden bg-slate-950 text-white">
        <div className="pointer-events-none absolute inset-0 opacity-30 [background-image:radial-gradient(circle_at_80%_20%,rgba(34,211,238,0.35),transparent_45%),radial-gradient(circle_at_10%_90%,rgba(239,68,68,0.25),transparent_40%)]" aria-hidden />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-14 sm:px-6 md:grid-cols-[1.1fr_1fr] md:py-20">
          <div>
            <p className="mb-5 inline-flex flex-wrap items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-bold text-slate-300">
              <span className="h-2 w-2 rounded-full bg-red-500" aria-hidden />CUT
              <span className="h-2 w-2 rounded-full bg-sky-400" aria-hidden />ENGRAVE
              <span>· DXF R12 · R2000 · SVG</span>
            </p>
            <h1 className="dxf-heading text-3xl font-black leading-tight md:text-5xl">{t('heroTitle')}</h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-300 md:text-lg">{t('heroSubtitle')}</p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button type="button" onClick={onStart} className={primary} data-testid="dxf-cta-register">
                {t('ctaStartTrial', { days: trialDays })}<ArrowRight className="h-4 w-4" aria-hidden />
              </button>
              <button type="button" onClick={onStart} className="text-sm font-bold text-slate-200 underline-offset-4 hover:underline">{t('ctaLogin')}</button>
            </div>
            <HeroTrustStrip tone="dark" google={t('trustGoogle')} free={t('trustTrial')} noCard={t('trustNoCard')} microsoft={t('trustMicrosoft')} />          </div>
          <DxfBeforeAfter beforeLabel={t('beforeLabel')} afterLabel={t('afterLabel')} />
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        {showcase.length > 0 && (
          <section className="pt-14" data-testid="dxf-showcase">
            <p className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-cyan-700 dark:text-cyan-300"><Images className="h-4 w-4" aria-hidden />{t('showcaseKicker')}</p>
            <h2 className="dxf-heading mt-2 mb-6 text-2xl font-black">{t('showcaseTitle')}</h2>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {showcase.map((item) => (
                <li key={item.id} className="overflow-hidden rounded-3xl border border-cdc-border bg-cdc-surface">
                  <div className="aspect-[4/3] bg-slate-100 dark:bg-slate-800">
                    {/* eslint-disable-next-line @next/next/no-img-element -- admin-uploaded CDN image; next/image needs per-host config */}
                    <img src={item.imageUrl} alt={item.title || t('showcaseTitle')} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                  </div>
                  {(item.title || item.description) && (
                    <div className="p-4">
                      {item.title && <h3 className="dxf-heading text-sm font-black">{item.title}</h3>}
                      {item.description && <p className="mt-1 text-sm leading-relaxed text-cdc-muted">{item.description}</p>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="py-14">
          <h2 className="dxf-heading mb-6 text-2xl font-black">{t('stepsTitle')}</h2>
          <ol className="grid gap-4 md:grid-cols-3">
            {STEPS.map(({ key, icon: Icon }, i) => (
              <li key={key} className="relative rounded-3xl border border-cdc-border bg-cdc-surface p-6">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-cyan-50 text-cyan-700 dark:bg-cyan-950/40 dark:text-cyan-300"><Icon className="h-5 w-5" aria-hidden /></span>
                <p className="mt-4 text-xs font-black uppercase tracking-wider text-cyan-700 dark:text-cyan-300">{t('stepLabel', { n: key })}</p>
                <h3 className="dxf-heading mt-1 text-base font-black">{t(`step${key}Title`)}</h3>
                <p className="mt-2 text-sm leading-relaxed text-cdc-muted">{t(`step${key}Body`)}</p>
                {i < STEPS.length - 1 && <ArrowRight className="absolute -right-3 top-1/2 hidden h-6 w-6 -translate-y-1/2 text-cyan-500 md:block" aria-hidden />}
              </li>
            ))}
          </ol>
          {video && (
            <div className="mt-6 grid items-center gap-6 rounded-3xl border border-cdc-border bg-cdc-surface p-5 md:grid-cols-[1fr_1.4fr] md:p-6" data-testid="dxf-landing-video">
              <div>
                <p className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-cyan-700 dark:text-cyan-300"><PlayCircle className="h-4 w-4" aria-hidden />{t('videoKicker')}</p>
                <h3 className="dxf-heading mt-2 text-lg font-black">{t('videoTitle')}</h3>
                <p className="mt-2 text-sm leading-relaxed text-cdc-muted">{t('videoLandingBody')}</p>
              </div>
              <VideoEmbed url={video} title={t('videoTitle')} />
            </div>
          )}
        </section>

        <section className="pb-14">
          <div className="grid items-center gap-8 overflow-hidden rounded-[2rem] border border-cyan-200 bg-gradient-to-br from-white to-cyan-50 p-8 shadow-xl shadow-cyan-900/5 dark:border-cyan-900 dark:from-slate-900 dark:to-cyan-950/40 md:grid-cols-[1fr_1.2fr] md:p-10" data-testid="dxf-trial-card">
            <div>
              <Gift className="h-9 w-9 text-cyan-600" aria-hidden />
              <p className="dxf-heading mt-4 text-4xl font-black text-slate-900 dark:text-white">{t('trialDays', { days: trialDays })}</p>
              <p className="mt-2 text-sm text-cdc-muted">{t('trialSubtitle')}</p>
            </div>
            <div>
              <ul className="space-y-3">
                {TRIAL_POINTS.map((key) => (
                  <li key={key} className="flex items-start gap-3 text-sm text-slate-800 dark:text-slate-200">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />{t(key)}
                  </li>
                ))}
              </ul>
              <button type="button" onClick={onStart} className="mt-6 inline-flex items-center gap-2 rounded-full bg-slate-950 px-6 py-3 text-sm font-black text-white hover:bg-slate-800 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300">
                {t('trialCta')}<ArrowRight className="h-4 w-4" aria-hidden />
              </button>
              <p className="mt-3 text-xs text-cdc-muted">{t('priceLine')}</p>
            </div>
          </div>
        </section>

        <section className="grid gap-4 pb-14 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(({ key, icon: Icon }) => (
            <div key={key} className="rounded-2xl border border-cdc-border bg-cdc-surface p-5">
              <Icon className="h-6 w-6 text-cyan-600" aria-hidden />
              <h2 className="dxf-heading mt-3 text-sm font-black">{t(`feature${key}Title`)}</h2>
              <p className="mt-1 text-sm leading-relaxed text-cdc-muted">{t(`feature${key}Body`)}</p>
            </div>
          ))}
        </section>

        <section className="pb-14">
          <h2 className="dxf-heading mb-4 text-xl font-black">{t('materialsTitle')}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {MATERIALS.map(({ key, icon: Icon }) => (
              <div key={key} className="flex items-start gap-3 rounded-2xl border border-cdc-border bg-cdc-surface p-4">
                <Icon className="mt-0.5 h-5 w-5 shrink-0 text-cyan-600" aria-hidden />
                <div>
                  <p className="text-sm font-bold">{tc(`preset${key}`)}</p>
                  <p className="text-xs leading-relaxed text-cdc-muted">{tc(`preset${key}Hint`)}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <ToolUsageRules toolKey="cnc-dxf" className="pb-16" />
      </div>
    </div>
  );
}
