// Photo to CNC DXF: the material presets and the size / detail / smoothing / bridge / cut-shape controls.
// Pure form: the page owns the state and talks to the API.
import { useTranslation } from 'next-i18next';
import type { CncSettings, CncCutShape, CncPreset } from '../../../services/cncDxfService';

const rangeClass = 'w-full accent-cyan-600';
const labelClass = 'mb-1 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200';

function Slider({ id, label, value, min, max, step = 1, onChange, suffix = '' }: { id: string; label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; suffix?: string }) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}><span>{label}</span><span className="font-black tabular-nums">{value}{suffix}</span></label>
      <input id={id} type="range" className={rangeClass} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

export default function CncControls({ settings, onChange, heightMm, disabled }: { settings: CncSettings; onChange: (patch: Partial<CncSettings>) => void; heightMm: number | null; disabled?: boolean }) {
  const { t } = useTranslation('cncDxf');
  const presets: Array<{ id: CncPreset; title: string; hint: string }> = [
    { id: 'WOOD_CUT', title: t('presetWood'), hint: t('presetWoodHint') },
    { id: 'LEATHER_ACRYLIC', title: t('presetLeather'), hint: t('presetLeatherHint') },
  ];
  const shapes: Array<{ id: CncCutShape; label: string }> = [
    { id: 'RECT', label: t('shapeRect') }, { id: 'OVAL', label: t('shapeOval') }, { id: 'SILHOUETTE', label: t('shapeSilhouette') },
  ];
  return (
    <fieldset disabled={disabled} className="space-y-5 border-0 p-0 m-0">
      <div>
        <legend className="mb-2 text-sm font-black text-slate-900 dark:text-white">{t('materialLabel')}</legend>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t('materialLabel')}>
          {presets.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={settings.preset === p.id} onClick={() => onChange({ preset: p.id })}
              className={`rounded-xl border-2 p-3 text-left transition ${settings.preset === p.id ? 'border-cyan-500 bg-cyan-50 dark:bg-cyan-950/30' : 'border-slate-200 dark:border-slate-700 hover:border-cyan-300'}`}>
              <span className="block text-sm font-bold text-slate-900 dark:text-white">{p.title}</span>
              <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{p.hint}</span>
            </button>
          ))}
        </div>
      </div>

      <div>
        <label htmlFor="cnc-width" className={labelClass}><span>{t('widthLabel')}</span>{heightMm !== null && <span className="font-normal text-slate-500">{t('heightLabel', { mm: Math.round(heightMm) })}</span>}</label>
        <input id="cnc-width" type="number" min={20} max={600} step={1} value={settings.widthMm} onChange={(e) => onChange({ widthMm: Math.min(600, Math.max(20, Number(e.target.value) || 20)) })}
          className="w-32 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
      </div>

      <Slider id="cnc-detail" label={t('detailLabel')} value={settings.detail} min={1} max={10} onChange={(detail) => onChange({ detail })} />
      <Slider id="cnc-smooth" label={t('smoothingLabel')} value={settings.smoothing} min={0} max={10} onChange={(smoothing) => onChange({ smoothing })} />

      {settings.preset === 'WOOD_CUT' ? (
        <Slider id="cnc-bridge" label={t('bridgeLabel')} value={settings.bridgeMm} min={0.6} max={3} step={0.1} onChange={(bridgeMm) => onChange({ bridgeMm: Math.round(bridgeMm * 10) / 10 })} />
      ) : (
        <div>
          <p className={labelClass}>{t('cutShapeLabel')}</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('cutShapeLabel')}>
            {shapes.map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={settings.cutShape === s.id} onClick={() => onChange({ cutShape: s.id })}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-bold ${settings.cutShape === s.id ? 'border-cyan-500 bg-cyan-50 text-cyan-800 dark:bg-cyan-950/30 dark:text-cyan-200' : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}>
                {s.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </fieldset>
  );
}
