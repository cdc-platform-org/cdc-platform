// CNC studio: one-click finishing for the text and drawing tabs - backing plate (0 / +3 / +5 / +8 mm), keychain ring
// (top or left) or cake-topper stick, letter bridges (stencil materials only) and Auto-Weld. The server builds them
// (Backend services/cncDxf/designs.ts); this is the form. Copy: public/locales/<lang>/cncDxf.json (finish*).
import { useTranslation } from 'next-i18next';
import { Cake, KeyRound, Link2, Square, SquareDashed } from 'lucide-react';
import { CNC_PRESETS, type CncPreset } from '../../../services/cncDxfService';
import type { CncAttachment, CncBacking, CncFinishing } from '../../../services/cncDesignService';

const chip = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold ${on ? 'border-cyan-500 bg-cyan-50 text-cyan-800 dark:bg-cyan-950/30 dark:text-cyan-200' : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`;

interface Props {
  value: CncFinishing;
  preset: CncPreset;
  onChange: (patch: Partial<CncFinishing>) => void;
  /** Auto-Weld toggle (shown by default). */
  showWeld?: boolean;
}

export default function CncFinishingControls({ value, preset, onChange, showWeld = true }: Props) {
  const { t } = useTranslation('cncDxf');
  const stencil = CNC_PRESETS[preset].mode === 'STENCIL';
  const backings: CncBacking[] = [0, 3, 5, 8];
  const attachments: Array<{ id: CncAttachment; icon: typeof KeyRound; label: string }> = [
    { id: 'NONE', icon: SquareDashed, label: t('finishNone') },
    { id: 'RING_TOP', icon: KeyRound, label: t('finishRingTop') },
    { id: 'RING_LEFT', icon: KeyRound, label: t('finishRingLeft') },
    { id: 'STICK', icon: Cake, label: t('finishStick') },
  ];
  // Without a plate a ring or stick welds to the letters: the whole thing becomes one part, so bridges do not apply.
  const partOnly = value.backingMm === 0 && value.attachment !== 'NONE';

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 dark:border-slate-700 p-4" data-testid="cnc-finishing">
      <p className="text-sm font-black text-slate-900 dark:text-white">{t('finishTitle')}</p>
      <div>
        <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200"><Square className="h-3.5 w-3.5 text-cyan-600" aria-hidden />{t('finishBacking')}</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('finishBacking')}>
          {backings.map((mm) => (
            <button key={mm} type="button" role="radio" aria-checked={value.backingMm === mm} onClick={() => onChange({ backingMm: mm })} className={chip(value.backingMm === mm)} data-testid={`cnc-backing-${mm}`}>
              {mm === 0 ? t('finishBackingNone') : `+${mm} ${t('mm')}`}
            </button>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-slate-500">{t(stencil ? 'finishBackingHintStencil' : 'finishBackingHintEngrave')}</p>
      </div>
      <div>
        <p className="mb-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">{t('finishAttachment')}</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('finishAttachment')}>
          {attachments.map(({ id, icon: Icon, label }) => (
            <button key={id} type="button" role="radio" aria-checked={value.attachment === id} onClick={() => onChange({ attachment: id })} className={chip(value.attachment === id)} data-testid={`cnc-attach-${id}`}>
              <Icon className={`h-3.5 w-3.5 ${id === 'RING_LEFT' ? '-rotate-90' : ''}`} aria-hidden />{label}
            </button>
          ))}
        </div>
      </div>
      {stencil && (
        <label className={`flex items-start gap-2 text-xs ${partOnly ? 'opacity-60' : ''}`}>
          <input type="checkbox" className="mt-0.5" checked={value.bridges && !partOnly} disabled={partOnly} onChange={(e) => onChange({ bridges: e.target.checked })} data-testid="cnc-letter-bridges" />
          <span><span className="font-bold text-slate-800 dark:text-slate-100">{t('finishBridges')}</span><span className="block text-slate-500">{t(partOnly ? 'finishBridgesPart' : 'finishBridgesHint')}</span></span>
        </label>
      )}
      {showWeld && (
        <label className="flex items-start gap-2 text-xs">
          <input type="checkbox" className="mt-0.5" checked={value.weld} onChange={(e) => onChange({ weld: e.target.checked })} data-testid="cnc-weld" />
          <span><span className="flex items-center gap-1 font-bold text-slate-800 dark:text-slate-100"><Link2 className="h-3.5 w-3.5 text-cyan-600" aria-hidden />{t('finishWeld')}</span><span className="block text-slate-500">{t('finishWeldHint')}</span></span>
        </label>
      )}
    </div>
  );
}
