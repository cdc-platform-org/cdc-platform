// Photo to CNC DXF: the four material presets and the size / detail / smoothing / bridge / outer cut offset /
// mirror controls, plus the advanced cleanup (dust filter, node tolerance). Pure form: the page owns the state.
// Choosing a material loads its defaults (cncDxfService.applyPreset); every value is re-validated by the server.
import { useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Anvil, ChevronDown, Drill, FlipHorizontal2, Layers, TreePine } from 'lucide-react';
import { CNC_PRESETS, type CncSettings, type CncCutShape, type CncPreset } from '../../../services/cncDxfService';

const rangeClass = 'w-full accent-cyan-600';
const labelClass = 'mb-1 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200';

function Slider({ id, label, value, min, max, step = 1, onChange, suffix = '', hint }: { id: string; label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; suffix?: string; hint?: string }) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}><span>{label}</span><span className="font-black tabular-nums">{value}{suffix}</span></label>
      <input id={id} type="range" className={rangeClass} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      {hint && <p className="mt-0.5 text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}

const PRESET_ICONS: Record<CncPreset, typeof TreePine> = { WOOD_CUT: TreePine, LEATHER_ACRYLIC: Layers, METAL_PLASMA: Anvil, CNC_VCARVE: Drill };
const PRESET_KEYS: Record<CncPreset, string> = { WOOD_CUT: 'Wood', LEATHER_ACRYLIC: 'Leather', METAL_PLASMA: 'Metal', CNC_VCARVE: 'Router' };

interface Props {
  settings: CncSettings;
  onChange: (patch: Partial<CncSettings>) => void;
  onPreset: (preset: CncPreset) => void;
  artworkHeightMm: number | null;
  disabled?: boolean;
}

export default function CncControls({ settings, onChange, onPreset, artworkHeightMm, disabled }: Props) {
  const { t } = useTranslation('cncDxf');
  const [advanced, setAdvanced] = useState(false);
  const stencil = CNC_PRESETS[settings.preset].mode === 'STENCIL';
  const shapes: Array<{ id: CncCutShape; label: string }> = [
    { id: 'NONE', label: t('shapeNone') }, { id: 'RECT', label: t('shapeRect') }, { id: 'OVAL', label: t('shapeOval') }, { id: 'SILHOUETTE', label: t('shapeSilhouette') },
  ];
  // toFixed avoids float noise in the labels (0.30000000000000004); the server rounds again anyway.
  const round = (v: number, step: number) => Number((Math.round(v / step) * step).toFixed(2));
  const [widthText, setWidthText] = useState(String(settings.widthMm));
  useEffect(() => { setWidthText(String(settings.widthMm)); }, [settings.widthMm]);
  // Typing is free ("1", "15", "150"); the value is clamped and sent on blur or Enter, never per keystroke.
  const commitWidth = () => {
    const value = Math.min(600, Math.max(20, Math.round(Number(widthText)) || 20));
    setWidthText(String(value));
    if (value !== settings.widthMm) onChange({ widthMm: value });
  };

  return (
    <fieldset disabled={disabled} className="space-y-5 border-0 p-0 m-0">
      <div>
        <legend className="mb-2 text-sm font-black text-slate-900 dark:text-white">{t('materialLabel')}</legend>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t('materialLabel')}>
          {(Object.keys(CNC_PRESETS) as CncPreset[]).map((id) => {
            const Icon = PRESET_ICONS[id];
            return (
              <button key={id} type="button" role="radio" aria-checked={settings.preset === id} onClick={() => onPreset(id)} data-testid={`cnc-preset-${id}`}
                className={`rounded-xl border-2 p-3 text-left transition ${settings.preset === id ? 'border-cyan-500 bg-cyan-50 dark:bg-cyan-950/30' : 'border-slate-200 dark:border-slate-700 hover:border-cyan-300'}`}>
                <span className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white"><Icon className="h-4 w-4 text-cyan-600" aria-hidden />{t(`preset${PRESET_KEYS[id]}`)}</span>
                <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{t(`preset${PRESET_KEYS[id]}Hint`)}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label htmlFor="cnc-width" className={labelClass}><span>{t('widthLabel')}</span>{artworkHeightMm !== null && <span className="font-normal text-slate-500">{t('heightLabel', { mm: Math.round(artworkHeightMm) })}</span>}</label>
        <input id="cnc-width" type="number" min={20} max={600} step={1} value={widthText} onChange={(e) => setWidthText(e.target.value)} onBlur={commitWidth} onKeyDown={(e) => { if (e.key === 'Enter') commitWidth(); }} data-testid="cnc-width"
          className="w-32 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
      </div>

      <Slider id="cnc-detail" label={t('detailLabel')} value={settings.detail} min={1} max={10} onChange={(detail) => onChange({ detail })} />
      <Slider id="cnc-smooth" label={t('smoothingLabel')} value={settings.smoothing} min={0} max={10} onChange={(smoothing) => onChange({ smoothing })} />
      {stencil && (
        <div>
          <Slider id="cnc-bridge" label={t('bridgeLabel')} value={settings.bridgeMm} min={CNC_PRESETS[settings.preset].minBridgeMm} max={5} step={0.1} onChange={(v) => onChange({ bridgeMm: round(v, 0.1) })} />
          <p className="mt-1 text-xs text-slate-500">{t('bridgeHint', { mm: CNC_PRESETS[settings.preset].minBridgeMm })}</p>
        </div>
      )}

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
        {settings.cutShape !== 'NONE' && (
          <div className="mt-3"><Slider id="cnc-offset" label={t('offsetLabel')} value={settings.offsetMm} min={0.5} max={30} step={0.5} suffix=" mm" onChange={(v) => onChange({ offsetMm: round(v, 0.5) })} hint={t('offsetHint')} /></div>
        )}
      </div>

      <label className="flex items-start gap-2 rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-sm">
        <input type="checkbox" className="mt-1" checked={settings.mirror} onChange={(e) => onChange({ mirror: e.target.checked })} data-testid="cnc-mirror" />
        <span>
          <span className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white"><FlipHorizontal2 className="h-4 w-4 text-cyan-600" aria-hidden />{t('mirrorLabel')}</span>
          <span className="block text-xs text-slate-500">{t('mirrorHint')}</span>
        </span>
      </label>

      <div>
        <button type="button" onClick={() => setAdvanced((v) => !v)} aria-expanded={advanced} className="flex items-center gap-1 text-xs font-bold text-cyan-700 dark:text-cyan-300">
          <ChevronDown className={`h-4 w-4 transition ${advanced ? 'rotate-180' : ''}`} aria-hidden />{t('advancedLabel')}
        </button>
        {advanced && (
          <div className="mt-3 space-y-4">
            <Slider id="cnc-speckle" label={t('speckleLabel')} value={settings.minSpeckleMm2} min={0} max={25} step={0.1} suffix=" mm²" onChange={(v) => onChange({ minSpeckleMm2: round(v, 0.1) })} hint={t('speckleHint')} />
            <Slider id="cnc-tolerance" label={t('toleranceLabel')} value={settings.toleranceMm} min={0.01} max={0.5} step={0.01} suffix=" mm" onChange={(v) => onChange({ toleranceMm: Math.round(v * 100) / 100 })} hint={t('toleranceHint')} />
          </div>
        )}
      </div>
    </fieldset>
  );
}
