// CNC studio Pre-Flight views (PreFlightPanel.tsx): the plain CAM lines (CUT red, ENGRAVE blue on white) and the
// "realistic mockup" - how the piece looks after the machine: the material (plywood / walnut grain, glossy black
// acrylic) with a drop shadow under the cut-out part, laser-burnt cut edges, and engraving sunk into the surface.
// Everything is SVG (feTurbulence grain, feDropShadow, an inner-shadow filter); no image files. The geometry is
// numbers-only path data from our own API (Backend svgWriter.toLayerGeometry). `children` are drawn last inside the
// y-up millimetre group (the clean-up editor's selection, ContourEditor.tsx).
import { useId, type ReactNode } from 'react';
import type { CncGeometry } from '../../../services/cncDxfService';

export type MockupMaterial = 'PLYWOOD' | 'WALNUT' | 'ACRYLIC';

const LOOK: Record<MockupMaterial, { base: string; grain: string; grainFreq: string; engrave: string; engraveOpacity: number; edge: string; burn: string; table: [string, string] }> = {
  PLYWOOD: { base: '#e3c393', grain: '#b88a55', grainFreq: '0.006 0.09', engrave: '#4a2c14', engraveOpacity: 0.82, edge: '#2a170a', burn: '#6b3d17', table: ['#f1f5f9', '#cbd5e1'] },
  WALNUT: { base: '#6b4329', grain: '#3f2617', grainFreq: '0.005 0.07', engrave: '#1f130b', engraveOpacity: 0.8, edge: '#0d0805', burn: '#24140a', table: ['#f1f5f9', '#cbd5e1'] },
  ACRYLIC: { base: '#0b0b0d', grain: '#26262b', grainFreq: '0.002 0.002', engrave: '#f1f5f9', engraveOpacity: 0.72, edge: '#e2e8f0', burn: '#94a3b8', table: ['#f8fafc', '#e2e8f0'] },
};

/** Splits SVG path data into its closed (ends with Z) and open subpaths. */
function split(d: string): { closed: string; open: string; closedParts: string[] } {
  const parts = d.split(/(?=M)/).filter(Boolean);
  const closedParts = parts.filter((p) => /Z\s*$/i.test(p));
  return { closed: closedParts.join(''), open: parts.filter((p) => !/Z\s*$/i.test(p)).join(''), closedParts };
}

/** True when one closed loop spans (almost) the whole design: the outline of a part (plate, cut-out letters). */
function hasOuterLoop(closedParts: string[], w: number, h: number): boolean {
  return closedParts.some((p) => {
    // Our path data is absolute M/L/C/Z with x y pairs, so every number pair is a point on the loop.
    const n = (p.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);
    let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
    for (let i = 0; i + 1 < n.length; i += 2) { minX = Math.min(minX, n[i]); maxX = Math.max(maxX, n[i]); minY = Math.min(minY, n[i + 1]); maxY = Math.max(maxY, n[i + 1]); }
    return maxX - minX >= w * 0.9 && maxY - minY >= h * 0.9;
  });
}

export function CamLines({ geometry, children }: { geometry: CncGeometry; children?: ReactNode }) {
  const { widthMm: w, heightMm: h } = geometry;
  const pad = Math.max(3, w * 0.03);
  const hair = Math.max(0.2, w / 500);
  return (
    <svg viewBox={`${-pad} ${-pad} ${w + pad * 2} ${h + pad * 2}`} className="max-h-[520px] w-full" role="img" data-testid="cnc-preflight-svg">
      <rect x={-pad} y={-pad} width={w + pad * 2} height={h + pad * 2} fill="#ffffff" />
      <g transform={`translate(0 ${h.toFixed(3)}) scale(1 -1)`} fill="none" strokeWidth={hair} strokeLinejoin="round" strokeLinecap="round">
        <path d={geometry.engraveLine ?? ''} stroke="#00B8D9" />
        <path d={geometry.engrave} stroke="#0000FF" />
        <path d={geometry.cut} stroke="#FF0000" />
        {children}
      </g>
    </svg>
  );
}

export default function MaterialMockup({ geometry, material, children }: { geometry: CncGeometry; material: MockupMaterial; children?: ReactNode }) {
  const { widthMm: w, heightMm: h } = geometry;
  const look = LOOK[material];
  // Unique per instance: every studio tab stays mounted with its own panel, and SVG ids are document-wide.
  const uid = useId().replace(/:/g, '');
  const id = `cnc-mock-${uid}-${material.toLowerCase()}`;
  const pad = Math.max(6, w * 0.08);
  const cut = split(geometry.cut);
  const engrave = split(geometry.engrave);
  // A part: its closed cut outlines are filled even-odd (holes and cut-through letters show the table) - either
  // every cut is closed (cut-out letters) or one loop spans the design (a plate; bridged stencil cuts inside it stay
  // burnt kerf lines). Otherwise (a bridged stencil with no plate, an engrave-only design) a whole sheet is shown.
  const asPart = !!cut.closed && (!cut.open || hasOuterLoop(cut.closedParts, w, h));
  const kerf = Math.max(0.25, w / 450);
  const shadow = Math.max(0.6, w / 160);
  const flip = `translate(0 ${h.toFixed(3)}) scale(1 -1)`;
  const sheet = `M${-pad * 0.45} ${-pad * 0.45}H${w + pad * 0.45}V${h + pad * 0.45}H${-pad * 0.45}Z`;
  const shape = asPart ? cut.closed : sheet;

  return (
    <svg viewBox={`${-pad} ${-pad} ${w + pad * 2} ${h + pad * 2}`} className="max-h-[520px] w-full" role="img" data-testid="cnc-preflight-svg" data-mockup={asPart ? 'part' : 'sheet'}>
      <defs>
        <linearGradient id={`${id}-table`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={look.table[0]} /><stop offset="1" stopColor={look.table[1]} /></linearGradient>
        <filter id={`${id}-grain`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency={look.grainFreq} numOctaves={3} seed={7} />
          {/* Noise red channel -> alpha: the grain colour shows through in streaks. */}
          <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.1 0 0 0 -0.25" result="noise" />
          <feComposite in="SourceGraphic" in2="noise" operator="in" />
        </filter>
        <filter id={`${id}-shadow`} x="-10%" y="-10%" width="125%" height="125%">
          <feDropShadow dx={shadow * 0.6} dy={-shadow} stdDeviation={shadow} floodColor="#0f172a" floodOpacity={0.38} />
        </filter>
        {/* Engraving sinks in: a soft dark band inside the upper-left edge of every engraved shape. */}
        <filter id={`${id}-recess`}>
          <feGaussianBlur in="SourceAlpha" stdDeviation={kerf * 1.2} result="blur" />
          <feOffset in="blur" dx={kerf} dy={-kerf} result="moved" />
          <feComposite in="SourceAlpha" in2="moved" operator="out" result="inner" />
          <feFlood floodColor="#000000" floodOpacity={material === 'ACRYLIC' ? 0.25 : 0.55} />
          <feComposite in2="inner" operator="in" result="shade" />
          <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="shade" /></feMerge>
        </filter>
        <filter id={`${id}-burn`}><feGaussianBlur stdDeviation={kerf * 1.4} /></filter>
        <linearGradient id={`${id}-sheen`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity={material === 'ACRYLIC' ? 0.18 : 0.08} />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="1" stopColor="#000000" stopOpacity="0.14" />
        </linearGradient>
      </defs>
      <rect x={-pad} y={-pad} width={w + pad * 2} height={h + pad * 2} fill={`url(#${id}-table)`} />
      <g transform={flip} strokeLinejoin="round" strokeLinecap="round">
        <g filter={`url(#${id}-shadow)`}><path d={shape} fill={look.base} fillRule="evenodd" /></g>
        <path d={shape} fill={look.grain} fillRule="evenodd" filter={`url(#${id}-grain)`} />
        <path d={shape} fill={`url(#${id}-sheen)`} fillRule="evenodd" />
        {/* Laser-darkened cut edges (a soft burn, then the crisp edge). Acrylic edges come out polished and light. */}
        {geometry.cut && <path d={geometry.cut} fill="none" stroke={look.burn} strokeOpacity={0.7} strokeWidth={kerf * 3} filter={`url(#${id}-burn)`} />}
        {geometry.cut && <path d={geometry.cut} fill="none" stroke={look.edge} strokeWidth={kerf} />}
        {engrave.closed && <path d={engrave.closed} fill={look.engrave} fillOpacity={look.engraveOpacity} fillRule="evenodd" filter={`url(#${id}-recess)`} />}
        {geometry.engraveLine && <path d={geometry.engraveLine} fill="none" stroke={look.engrave} strokeOpacity={look.engraveOpacity} strokeWidth={Math.max(0.35, w / 300)} filter={'url(#' + id + '-recess)'} />}
        {engrave.open && <path d={engrave.open} fill="none" stroke={look.engrave} strokeOpacity={look.engraveOpacity} strokeWidth={Math.max(0.35, w / 300)} filter={`url(#${id}-recess)`} />}
        {children}
      </g>
    </svg>
  );
}
