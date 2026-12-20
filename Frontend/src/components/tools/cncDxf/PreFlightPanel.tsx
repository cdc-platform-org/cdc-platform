// CNC studio: "Pre-Flight check", shared by every tab. A toggle between the plain CAM lines (CUT red, ENGRAVE blue)
// and the realistic mockup (plywood, walnut, black acrylic: MaterialMockup.tsx), then the CAM statistics before
// download: physical size (mm x mm), cut / engrave length (m), node count, the layer breakdown,
// what the cleanup removed, and the preset's speed / power guidance.
// The geometry is numbers-only path data from our own API (Backend svgWriter.toLayerGeometry), drawn as <path d>.
// With `editor` (a generated file set in the portrait tab) the preview is also the clean-up editor (ContourEditor.tsx):
// the caller then passes the edited geometry and statistics, and `sizeMm` (the edited file frame) for the size tile.
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'next-i18next';
import ZoomPanViewport from './ZoomPanViewport';
import { ClipboardCheck, Gauge, PenTool, Sparkles } from 'lucide-react';
import MaterialMockup, { CamLines, type MockupMaterial } from './MaterialMockup';
import { ContourEditLayer, ContourEditStatus, ContourToolbar } from './ContourEditor';
import type { ContourEditorState } from './useContourEditor';
import type { CncGeometry, CncPreset, CncStats } from '../../../services/cncDxfService';

const PRESET_GUIDE: Record<CncPreset, string> = { WOOD_CUT: 'guideWood', LEATHER_ACRYLIC: 'guideLeather', METAL_PLASMA: 'guideMetal', CNC_VCARVE: 'guideRouter' };

interface Props {
  geometry: CncGeometry;
  stats: CncStats;
  preset: CncPreset;
  editor?: ContourEditorState | null;
  sizeMm?: { widthMm: number; heightMm: number } | null;
}

export default function PreFlightPanel({ geometry, stats, preset, editor, sizeMm }: Props) {
  const { t } = useTranslation('cncDxf');
  const [view, setView] = useState<'CAM' | 'MOCKUP'>('MOCKUP');
  const [material, setMaterial] = useState<MockupMaterial>('PLYWOOD');
  const views = [{ id: 'CAM' as const, icon: PenTool, label: t('viewCam') }, { id: 'MOCKUP' as const, icon: Sparkles, label: t('viewMockup') }];
  const materials: Array<{ id: MockupMaterial; label: string }> = [
    { id: 'PLYWOOD', label: t('materialPlywood') }, { id: 'WALNUT', label: t('materialWalnut') }, { id: 'ACRYLIC', label: t('materialAcrylic') },
  ];
  const chip = (on: boolean) => `rounded-full border px-3 py-1 text-xs font-bold ${on ? 'border-cyan-500 bg-cyan-50 text-cyan-800 dark:bg-cyan-950/30 dark:text-cyan-200' : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`;
  const m = (mm: number) => (mm / 1000).toFixed(2);
  const saved = stats.rawPoints > 0 ? Math.max(0, Math.round((1 - stats.points / stats.rawPoints) * 100)) : 0;
  const rows = [
    { layer: 'CUT', color: '#FF0000', label: t('legendCut'), s: stats.layers.CUT },
    { layer: 'ENGRAVE', color: '#0000FF', label: t('legendEngrave'), s: stats.layers.ENGRAVE },
    { layer: 'ENGRAVE_LINE', color: '#00B8D9', label: t('legendEngraveLine'), s: stats.layers.ENGRAVE_LINE },
  ].flatMap((row) => (row.s && (row.layer !== 'ENGRAVE_LINE' || row.s.paths > 0) ? [{ ...row, s: row.s }] : []));
  const editing = editor?.enabled ? editor : null;
  const size = sizeMm ?? geometry;
  const drawView = (overlay: ReactNode) => (view === 'CAM' ? <CamLines geometry={geometry}>{overlay}</CamLines> : <MaterialMockup geometry={geometry} material={material}>{overlay}</MaterialMockup>);

  return (
    <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5" data-testid="cnc-preflight">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="inline-flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white"><ClipboardCheck className="h-4 w-4 text-cyan-600" aria-hidden />{t('preflightTitle')}</h2>
        <div className="inline-flex rounded-xl border border-slate-300 dark:border-slate-700 p-0.5" role="radiogroup" aria-label={t('preflightView')}>
          {views.map(({ id, icon: Icon, label }) => (
            <button key={id} type="button" role="radio" aria-checked={view === id} onClick={() => setView(id)} data-testid={`cnc-view-${id.toLowerCase()}`}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-bold ${view === id ? 'bg-cyan-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}>
              <Icon className="h-3.5 w-3.5" aria-hidden />{label}
            </button>
          ))}
        </div>
      </div>
      {view === 'MOCKUP' && (
        <div className="mb-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('preflightMaterial')}>
          {materials.map((x) => (
            <button key={x.id} type="button" role="radio" aria-checked={material === x.id} onClick={() => setMaterial(x.id)} className={chip(material === x.id)}>{x.label}</button>
          ))}
        </div>
      )}
      {editing ? (
        // Keys pressed on the preview or the toolbar reach the editor (Delete, Ctrl/Cmd+Z, Space to pan); nothing global.
        <div onKeyDown={editing.onKeyDown} onKeyUp={editing.onKeyUp} onBlur={editing.onBlur}>
          <ZoomPanViewport className="rounded-2xl bg-slate-100 dark:bg-slate-950 p-2" overlay={<ContourToolbar editor={editing} />}>
            <ContourEditLayer editor={editing} heightMm={geometry.heightMm} render={drawView} />
          </ZoomPanViewport>
          <ContourEditStatus editor={editing} />
        </div>
      ) : (
        <ZoomPanViewport className="rounded-2xl bg-slate-100 dark:bg-slate-950 p-2">{drawView(null)}</ZoomPanViewport>
      )}

      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="cnc-stats">
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3"><dt className="text-[11px] text-slate-500">{t('statSize')}</dt><dd className="text-sm font-black tabular-nums text-slate-900 dark:text-white">{size.widthMm.toFixed(1)} × {size.heightMm.toFixed(1)} {t('mm')}</dd></div>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3"><dt className="text-[11px] text-slate-500">{t('statCut')}</dt><dd className="text-sm font-black tabular-nums text-slate-900 dark:text-white">{m(stats.cutLengthMm)} {t('m')}</dd></div>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3"><dt className="text-[11px] text-slate-500">{t('statEngrave')}</dt><dd className="text-sm font-black tabular-nums text-slate-900 dark:text-white">{m(stats.engraveLengthMm)} {t('m')}</dd></div>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3"><dt className="text-[11px] text-slate-500">{t('statNodes')}</dt><dd className="text-sm font-black tabular-nums text-slate-900 dark:text-white">{stats.points.toLocaleString()}</dd></div>
      </dl>

      <table className="mt-4 w-full text-xs">
        <thead><tr className="text-left text-slate-500"><th className="py-1 font-semibold">{t('statLayer')}</th><th className="py-1 text-right font-semibold">{t('statPaths')}</th><th className="py-1 text-right font-semibold">{t('statNodes')}</th><th className="py-1 text-right font-semibold">{t('statLength')}</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.layer} className="border-t border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200">
              <td className="py-1.5"><i className="mr-1.5 inline-block h-2 w-4 rounded align-middle" style={{ backgroundColor: r.color }} /><span className="font-mono font-bold">{r.layer}</span> · {r.label}</td>
              <td className="py-1.5 text-right tabular-nums">{r.s.paths}</td>
              <td className="py-1.5 text-right tabular-nums">{r.s.nodes.toLocaleString()}</td>
              <td className="py-1.5 text-right tabular-nums">{m(r.s.lengthMm)} {t('m')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-slate-500">{t('cleanupLine', { raw: stats.rawPoints.toLocaleString(), nodes: stats.points.toLocaleString(), saved, specks: stats.specksRemoved, duplicates: stats.duplicatesRemoved, joined: stats.joinedSegments, bridges: stats.bridges })}</p>
      <p className="mt-3 flex items-start gap-1.5 rounded-xl bg-cyan-50 dark:bg-cyan-950/30 p-3 text-xs text-cyan-900 dark:text-cyan-200"><Gauge className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />{t(PRESET_GUIDE[preset])}</p>
    </div>
  );
}
