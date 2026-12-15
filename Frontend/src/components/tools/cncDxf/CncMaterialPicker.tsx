// CNC studio: the four material presets (wood / plywood, leather / acrylic, metal / plasma, CNC router), shared by
// the photo controls (CncControls.tsx) and the text / drawing tabs. Copy: public/locales/<lang>/cncDxf.json (preset*).
import { useTranslation } from 'next-i18next';
import { Anvil, Drill, Layers, TreePine } from 'lucide-react';
import { CNC_PRESETS, type CncPreset } from '../../../services/cncDxfService';

const PRESET_ICONS: Record<CncPreset, typeof TreePine> = { WOOD_CUT: TreePine, LEATHER_ACRYLIC: Layers, METAL_PLASMA: Anvil, CNC_VCARVE: Drill };
const PRESET_KEYS: Record<CncPreset, string> = { WOOD_CUT: 'Wood', LEATHER_ACRYLIC: 'Leather', METAL_PLASMA: 'Metal', CNC_VCARVE: 'Router' };

export default function CncMaterialPicker({ value, onChange }: { value: CncPreset; onChange: (preset: CncPreset) => void }) {
  const { t } = useTranslation('cncDxf');
  return (
    <div>
      <p className="mb-2 text-sm font-black text-slate-900 dark:text-white">{t('materialLabel')}</p>
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t('materialLabel')}>
        {(Object.keys(CNC_PRESETS) as CncPreset[]).map((id) => {
          const Icon = PRESET_ICONS[id];
          return (
            <button key={id} type="button" role="radio" aria-checked={value === id} onClick={() => onChange(id)} data-testid={`cnc-preset-${id}`}
              className={`rounded-xl border-2 p-3 text-left transition ${value === id ? 'border-cyan-500 bg-cyan-50 dark:bg-cyan-950/30' : 'border-slate-200 dark:border-slate-700 hover:border-cyan-300'}`}>
              <span className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white"><Icon className="h-4 w-4 text-cyan-600" aria-hidden />{t(`preset${PRESET_KEYS[id]}`)}</span>
              <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{t(`preset${PRESET_KEYS[id]}Hint`)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
