// Photo to CNC DXF: "Pre-Flight check". Draws the CUT and ENGRAVE layers over a realistic material (plywood, walnut,
// black acrylic; textures are SVG noise filters, no image files) or in plain CAM colours, and lists the CAM
// statistics before download: physical size (mm x mm), cut / engrave length (m), node count, the layer breakdown,
// what the cleanup removed, and the preset's speed / power guidance.
// The geometry is numbers-only path data from our own API (Backend svgWriter.toLayerGeometry), drawn as <path d>.
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import ZoomPanViewport from './ZoomPanViewport';
import { ClipboardCheck, Gauge } from 'lucide-react';
import type { CncGeometry, CncPreset, CncStats } from '../../../services/cncDxfService';

type Material = 'PLYWOOD' | 'WALNUT' | 'ACRYLIC' | 'CAM';

// Engraving / kerf look per material: burnt wood darkens, acrylic frosts white.
const LOOK: Record<Exclude<Material, 'CAM'>, { base: string; grain: string; grainFreq: string; engrave: string; engraveOpacity: number; cut: string }> = {
  PLYWOOD: { base: '#e3c393', grain: '#b88a55', grainFreq: '0.006 0.09', engrave: '#4a2c14', engraveOpacity: 0.78, cut: '#1c1008' },
  WALNUT: { base: '#6b4329', grain: '#3f2617', grainFreq: '0.005 0.07', engrave: '#1f130b', engraveOpacity: 0.75, cut: '#0d0805' },
  ACRYLIC: { base: '#0b0b0d', grain: '#26262b', grainFreq: '0.002 0.002', engrave: '#f1f5f9', engraveOpacity: 0.7, cut: '#cbd5e1' },
};

const PRESET_GUIDE: Record<CncPreset, string> = { WOOD_CUT: 'guideWood', LEATHER_ACRYLIC: 'guideLeather', METAL_PLASMA: 'guideMetal', CNC_VCARVE: 'guideRouter' };

function MaterialView({ geometry, material }: { geometry: CncGeometry; material: Material }) {
  const { widthMm: w, heightMm: h } = geometry;
  const pad = Math.max(3, w * 0.03);
  const flip = `translate(0 ${h.toFixed(3)}) scale(1 -1)`;
  const hair = Math.max(0.2, w / 500);
  if (material === 'CAM') {
    return (
      <svg viewBox={`${-pad} ${-pad} ${w + pad * 2} ${h + pad * 2}`} className="max-h-[520px] w-full" role="img" data-testid="cnc-preflight-svg">
        <rect x={-pad} y={-pad} width={w + pad * 2} height={h + pad * 2} fill="#ffffff" />
        <g transform={flip} fill="none" strokeWidth={hair} strokeLinejoin="round">
          <path d={geometry.engrave} stroke="#0000FF" />
          <path d={geometry.cut} stroke="#FF0000" />
        </g>
      </svg>
    );
  }
  const look = LOOK[material];
  const id = `cnc-${material.toLowerCase()}`;
  return (
    <svg viewBox={`${-pad} ${-pad} ${w + pad * 2} ${h + pad * 2}`} className="max-h-[520px] w-full" role="img" data-testid="cnc-preflight-svg">
      <defs>
        <filter id={`${id}-grain`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency={look.grainFreq} numOctaves={3} seed={7} />
          {/* Noise red channel -> alpha: the grain colour shows through in streaks. */}
          <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.1 0 0 0 -0.25" result="noise" />
          <feComposite in="SourceGraphic" in2="noise" operator="in" />
        </filter>
        <linearGradient id={`${id}-sheen`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity={material === 'ACRYLIC' ? 0.14 : 0.06} />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="1" stopColor="#000000" stopOpacity="0.12" />
        </linearGradient>
      </defs>
      <rect x={-pad} y={-pad} width={w + pad * 2} height={h + pad * 2} fill={look.base} />
      <rect x={-pad} y={-pad} width={w + pad * 2} height={h + pad * 2} fill={look.grain} filter={`url(#${id}-grain)`} />
      <rect x={-pad} y={-pad} width={w + pad * 2} height={h + pad * 2} fill={`url(#${id}-sheen)`} />
      <g transform={flip} strokeLinejoin="round">
        {/* Engraved areas: the closed outlines filled even-odd, so holes inside a shape stay unburnt. */}
        <path d={geometry.engrave} fill={look.engrave} fillOpacity={look.engraveOpacity} fillRule="evenodd" stroke="none" />
        <path d={geometry.cut} fill="none" stroke={look.cut} strokeWidth={Math.max(0.3, w / 350)} />
      </g>
    </svg>
  );
}

export default function PreFlightPanel({ geometry, stats, preset }: { geometry: CncGeometry; stats: CncStats; preset: CncPreset }) {
  const { t } = useTranslation('cncDxf');
  const [material, setMaterial] = useState<Material>('PLYWOOD');
  const materials: Array<{ id: Material; label: string }> = [
    { id: 'PLYWOOD', label: t('materialPlywood') }, { id: 'WALNUT', label: t('materialWalnut') }, { id: 'ACRYLIC', label: t('materialAcrylic') }, { id: 'CAM', label: t('materialCam') },
  ];
  const m = (mm: number) => (mm / 1000).toFixed(2);
  const saved = stats.rawPoints > 0 ? Math.max(0, Math.round((1 - stats.points / stats.rawPoints) * 100)) : 0;
  const rows = [
    { layer: 'CUT', color: '#FF0000', label: t('legendCut'), s: stats.layers.CUT },
    { layer: 'ENGRAVE', color: '#0000FF', label: t('legendEngrave'), s: stats.layers.ENGRAVE },
  ];

  return (
    <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5" data-testid="cnc-preflight">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="inline-flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white"><ClipboardCheck className="h-4 w-4 text-cyan-600" aria-hidden />{t('preflightTitle')}</h2>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('preflightMaterial')}>
          {materials.map((x) => (
            <button key={x.id} type="button" role="radio" aria-checked={material === x.id} onClick={() => setMaterial(x.id)}
              className={`rounded-full border px-3 py-1 text-xs font-bold ${material === x.id ? 'border-cyan-500 bg-cyan-50 text-cyan-800 dark:bg-cyan-950/30 dark:text-cyan-200' : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}>
              {x.label}
            </button>
          ))}
        </div>
      </div>
      <ZoomPanViewport className="rounded-2xl bg-slate-100 dark:bg-slate-950 p-2"><MaterialView geometry={geometry} material={material} /></ZoomPanViewport>

      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="cnc-stats">
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3"><dt className="text-[11px] text-slate-500">{t('statSize')}</dt><dd className="text-sm font-black tabular-nums text-slate-900 dark:text-white">{geometry.widthMm.toFixed(1)} × {geometry.heightMm.toFixed(1)} {t('mm')}</dd></div>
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
