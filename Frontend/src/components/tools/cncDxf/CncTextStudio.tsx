// CNC studio, tab "Text & signs": Georgian / Latin lettering for laser and CNC - font library with live samples
// (CncFontPicker), size in mm, letter / line spacing, alignment, curved text, and one-click finishing (plate, keychain
// ring, cake-topper stick, letter bridges, Auto-Weld: CncFinishingControls). Typesetting and CAM run on the server
// (Backend services/cncDxf/designs.ts) - the same engine, layers and .zip as the photo tab.
// Copy: public/locales/<lang>/cncDxf.json (text*, font*, finish*).
import { useMemo, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { AlignCenter, AlignLeft, AlignRight, FlipHorizontal2 } from 'lucide-react';
import CncMaterialPicker from './CncMaterialPicker';
import CncFinishingControls from './CncFinishingControls';
import CncFontPicker, { CncFontFaces } from './CncFontPicker';
import CncDesignOutput from './CncDesignOutput';
import { Slider } from './CncControls';
import { useDesignRunner, type useCncAccess } from './useCncStudio';
import { DEFAULT_CNC_SETTINGS, applyPreset, type CncPreset, type CncSettings } from '../../../services/cncDxfService';
import { DEFAULT_TEXT_DESIGN, type CncTextDesign } from '../../../services/cncDesignService';

// `active`: only the visible tab re-traces live (all tabs stay mounted to keep their state).
export default function CncTextStudio({ access, active }: { access: ReturnType<typeof useCncAccess>; active: boolean }) {
  const { t } = useTranslation('cncDxf');
  const [design, setDesign] = useState<CncTextDesign>(DEFAULT_TEXT_DESIGN);
  const [settings, setSettings] = useState<CncSettings>(DEFAULT_CNC_SETTINGS);
  // The textarea is typed into freely; the design (which re-traces) follows it.
  const change = (patch: Partial<CncTextDesign>) => setDesign((d) => ({ ...d, ...patch }));
  const ready = useMemo(() => design.text.trim().length > 0, [design.text]);
  const run = useDesignRunner('text', design, settings, ready && active, access);
  const aligns = [
    { id: 'left' as const, icon: AlignLeft, label: t('alignLeft') },
    { id: 'center' as const, icon: AlignCenter, label: t('alignCenter') },
    { id: 'right' as const, icon: AlignRight, label: t('alignRight') },
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
      <CncFontFaces />
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-5">
        <div>
          <label htmlFor="cnc-text" className="mb-1 block text-sm font-black text-slate-900 dark:text-white">{t('textLabel')}</label>
          <textarea id="cnc-text" rows={3} maxLength={300} value={design.text} onChange={(e) => change({ text: e.target.value })} placeholder={t('textPlaceholder')} data-testid="cnc-text-input"
            className="w-full resize-y rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-base" />
          <p className="mt-0.5 text-[11px] text-slate-500">{t('textHint')}</p>
        </div>
        <CncFontPicker value={design.fontId} sample={design.text} onChange={(fontId) => change({ fontId })} />
        {design.fontId === 'single-line' && <p className="-mt-3 rounded-lg bg-cyan-50 dark:bg-cyan-950/30 px-3 py-2 text-[11px] text-cyan-900 dark:text-cyan-200">{t('fontSingleLineHint')}</p>}
        <div>
          <label htmlFor="cnc-text-size" className="mb-1 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
            <span>{t('textSize')}</span>
            {run.preview && <span className="font-normal text-slate-500">{t('textResult', { w: Math.round(run.preview.widthMm), h: Math.round(run.preview.heightMm) })}</span>}
          </label>
          <input id="cnc-text-size" type="number" min={4} max={300} step={1} value={design.sizeMm} data-testid="cnc-text-size"
            onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 4 && v <= 300) change({ sizeMm: v }); }}
            className="w-32 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
        </div>
        <Slider id="cnc-letter-spacing" label={t('letterSpacing')} value={design.letterSpacing} min={-0.3} max={1} step={0.01} onChange={(v) => change({ letterSpacing: Math.round(v * 100) / 100 })} />
        <Slider id="cnc-line-spacing" label={t('lineSpacing')} value={design.lineSpacing} min={0.7} max={3} step={0.05} onChange={(v) => change({ lineSpacing: Math.round(v * 100) / 100 })} />
        <div>
          <p className="mb-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">{t('alignLabel')}</p>
          <div className="inline-flex rounded-xl border border-slate-300 dark:border-slate-700 p-0.5" role="radiogroup" aria-label={t('alignLabel')}>
            {aligns.map(({ id, icon: Icon, label }) => (
              <button key={id} type="button" role="radio" aria-checked={design.align === id} aria-label={label} title={label} onClick={() => change({ align: id })}
                className={`rounded-lg p-2 ${design.align === id ? 'bg-cyan-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}><Icon className="h-4 w-4" aria-hidden /></button>
            ))}
          </div>
        </div>
        <Slider id="cnc-curve" label={t('curveLabel')} value={design.curve} min={-100} max={100} step={1} suffix="%" onChange={(curve) => change({ curve })} hint={t('curveHint')} />
        <CncMaterialPicker value={settings.preset} onChange={(preset: CncPreset) => setSettings((s) => applyPreset(s, preset))} />
        <CncFinishingControls value={design} preset={settings.preset} onChange={change} />
        <label className="flex items-start gap-2 text-xs">
          <input type="checkbox" className="mt-0.5" checked={settings.mirror} onChange={(e) => setSettings((s) => ({ ...s, mirror: e.target.checked }))} />
          <span><span className="flex items-center gap-1 font-bold text-slate-800 dark:text-slate-100"><FlipHorizontal2 className="h-3.5 w-3.5 text-cyan-600" aria-hidden />{t('mirrorLabel')}</span><span className="block text-slate-500">{t('mirrorHint')}</span></span>
        </label>
      </section>

      <CncDesignOutput
        preview={run.preview} files={run.files} preset={settings.preset} previewBusy={run.previewBusy}
        demo={access.demo} demoUsed={run.demoUsed} canPreview={ready} onDemoPreview={() => void run.runPreview()}
        busy={run.busy} onGenerate={() => void run.generate()} metered={access.metered} creditStatus={access.credits.status}
        error={run.error} empty={t('textEmpty')}
      />
    </div>
  );
}
