// CNC studio, tab "Drawing & AI sketch". Two ways in:
//  freehand   DrawingBoard (brush size, eraser, undo, clear); the server smooths the hand-shake into curves and adds
//             the same one-click plate / keychain ring as the text tab (a child's drawing or a signature as a keychain);
//  AI sketch  CncSketchPanel: a description in Georgian or English -> AI stencil -> DXF (the AI price).
// Copy: public/locales/<lang>/cncDxf.json (draw*, sketch*).
import { useMemo, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Brush, Eraser, PenLine, Sparkles, Trash2, Undo2 } from 'lucide-react';
import DrawingBoard from './DrawingBoard';
import CncMaterialPicker from './CncMaterialPicker';
import CncFinishingControls from './CncFinishingControls';
import CncDesignOutput from './CncDesignOutput';
import CncSketchPanel from './CncSketchPanel';
import { Slider } from './CncControls';
import { useDesignRunner, type useCncAccess } from './useCncStudio';
import { DEFAULT_CNC_SETTINGS, applyPreset, type CncSettings } from '../../../services/cncDxfService';
import { DEFAULT_FINISHING, type CncDrawDesign, type CncStroke } from '../../../services/cncDesignService';

type Mode = 'freehand' | 'ai';

// `active`: only the visible tab re-traces live (all tabs stay mounted to keep their state).
export default function CncDrawStudio({ access, active }: { access: ReturnType<typeof useCncAccess>; active: boolean }) {
  const { t } = useTranslation('cncDxf');
  const [mode, setMode] = useState<Mode>('freehand');
  const modes: Array<{ id: Mode; icon: typeof PenLine; label: string }> = [
    { id: 'freehand', icon: PenLine, label: t('drawModeFreehand') },
    { id: 'ai', icon: Sparkles, label: t('drawModeAi') },
  ];
  return (
    <div className="space-y-5">
      <div className="inline-flex rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-1" role="radiogroup" aria-label={t('drawModeLabel')}>
        {modes.map(({ id, icon: Icon, label }) => (
          <button key={id} type="button" role="radio" aria-checked={mode === id} onClick={() => setMode(id)} data-testid={`cnc-draw-mode-${id}`}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold ${mode === id ? 'bg-cyan-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}>
            <Icon className="h-4 w-4" aria-hidden />{label}
          </button>
        ))}
      </div>
      {/* Both stay mounted: switching back keeps the drawing and the AI result. */}
      <div hidden={mode !== 'freehand'}><Freehand access={access} active={active && mode === 'freehand'} /></div>
      <div hidden={mode !== 'ai'}><CncSketchPanel access={access} /></div>
    </div>
  );
}

function Freehand({ access, active }: { access: ReturnType<typeof useCncAccess>; active: boolean }) {
  const { t } = useTranslation('cncDxf');
  const [design, setDesign] = useState<CncDrawDesign>({ ...DEFAULT_FINISHING, strokes: [], widthMm: 80, smoothing: 5 });
  const [settings, setSettings] = useState<CncSettings>(DEFAULT_CNC_SETTINGS);
  const [brush, setBrush] = useState(14);
  const [erase, setErase] = useState(false);
  const change = (patch: Partial<CncDrawDesign>) => setDesign((d) => ({ ...d, ...patch }));
  const ready = useMemo(() => design.strokes.some((s) => !s.erase), [design.strokes]);
  const run = useDesignRunner('draw', design, settings, ready && active, access);
  const add = (stroke: CncStroke) => setDesign((d) => ({ ...d, strokes: [...d.strokes, stroke].slice(-400) }));

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,460px)_1fr]">
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-5">
        <div>
          <p className="mb-1 text-sm font-black text-slate-900 dark:text-white">{t('drawTitle')}</p>
          <p className="mb-3 text-xs text-slate-500">{t('drawHint')}</p>
          <DrawingBoard strokes={design.strokes} onAdd={add} width={brush} erase={erase} label={t('drawTitle')} />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setErase(false)} aria-pressed={!erase} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold ${!erase ? 'border-cyan-500 bg-cyan-50 text-cyan-800 dark:bg-cyan-950/30 dark:text-cyan-200' : 'border-slate-300 dark:border-slate-700'}`} data-testid="cnc-draw-brush"><Brush className="h-3.5 w-3.5" aria-hidden />{t('drawBrush')}</button>
            <button type="button" onClick={() => setErase(true)} aria-pressed={erase} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold ${erase ? 'border-cyan-500 bg-cyan-50 text-cyan-800 dark:bg-cyan-950/30 dark:text-cyan-200' : 'border-slate-300 dark:border-slate-700'}`} data-testid="cnc-draw-eraser"><Eraser className="h-3.5 w-3.5" aria-hidden />{t('drawEraser')}</button>
            <button type="button" onClick={() => change({ strokes: design.strokes.slice(0, -1) })} disabled={!design.strokes.length} className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold disabled:opacity-40" data-testid="cnc-draw-undo"><Undo2 className="h-3.5 w-3.5" aria-hidden />{t('drawUndo')}</button>
            <button type="button" onClick={() => change({ strokes: [] })} disabled={!design.strokes.length} className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold disabled:opacity-40" data-testid="cnc-draw-clear"><Trash2 className="h-3.5 w-3.5" aria-hidden />{t('drawClear')}</button>
          </div>
        </div>
        <Slider id="cnc-brush" label={t('drawBrushSize')} value={brush} min={2} max={60} onChange={setBrush} />
        <Slider id="cnc-draw-smooth" label={t('drawSmoothing')} value={design.smoothing} min={0} max={10} onChange={(smoothing) => change({ smoothing })} hint={t('drawSmoothingHint')} />
        <div>
          <label htmlFor="cnc-draw-width" className="mb-1 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
            <span>{t('widthLabel')}</span>
            {run.preview && <span className="font-normal text-slate-500">{t('heightLabel', { mm: Math.round(run.preview.artworkHeightMm) })}</span>}
          </label>
          <input id="cnc-draw-width" type="number" min={20} max={600} value={design.widthMm}
            onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 20 && v <= 600) change({ widthMm: v }); }}
            className="w-32 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
        </div>
        <CncMaterialPicker value={settings.preset} onChange={(preset) => setSettings((s) => applyPreset(s, preset))} />
        <CncFinishingControls value={design} preset={settings.preset} onChange={change} />
      </section>

      <CncDesignOutput
        preview={run.preview} files={run.files} preset={settings.preset} previewBusy={run.previewBusy}
        demo={access.demo} demoUsed={run.demoUsed} canPreview={ready} onDemoPreview={() => void run.runPreview()}
        busy={run.busy} onGenerate={() => void run.generate()} metered={access.metered} creditStatus={access.credits.status}
        error={run.error} empty={t('drawEmpty')}
      />
    </div>
  );
}
