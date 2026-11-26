// Building blocks shared by every certificate template: the A4 page shell,
// content type, fonts, name auto-sizing, and SVG ornaments (seal, laurel,
// star). Each template file composes these; the registry is in ./index.ts.
// Everything is sized in mm and styled inline so the printed page is exact
// and does not depend on Tailwind or on the app-shell font variables (the
// print copy is portalled to <body>, outside the app wrapper).
import React from 'react';

export const SHEET_WIDTH_MM = 297;
export const SHEET_HEIGHT_MM = 210;

/** Text a template renders; all of it is already translated / formatted. */
export interface CertificateContent {
  heading: string;
  presentedTo: string;
  studentName: string;
  reason: string;
  /** Course / event / nomination line (optional). */
  detail?: string;
  school?: string;
  teacher?: string;
  teacherLabel: string;
  date?: string;
  dateLabel: string;
}

// Globally loaded faces (styles/globals.css @font-face + fontsource on :root).
export const FONT_DISPLAY = "'BPG SuperSquare Mtavruli', 'Noto Sans Georgian', 'Segoe UI', sans-serif";
export const FONT_BODY = "'Noto Sans Georgian', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
export const FONT_SERIF = "Sylfaen, 'Noto Serif Georgian', Georgia, 'Times New Roman', serif";

/** Shrinks long names so they stay on one or two lines. */
export function nameSize(baseMm: number, name: string): string {
  const n = name.length;
  if (n > 40) return `${baseMm * 0.6}mm`;
  if (n > 28) return `${baseMm * 0.75}mm`;
  return `${baseMm}mm`;
}

/** The A4-landscape page; `.cert-sheet` is what the print CSS paginates. */
export function Sheet({ background, color, children }: { background: string; color: string; children: React.ReactNode }) {
  return (
    <div
      className="cert-sheet"
      style={{
        width: `${SHEET_WIDTH_MM}mm`,
        height: `${SHEET_HEIGHT_MM}mm`,
        boxSizing: 'border-box',
        position: 'relative',
        overflow: 'hidden',
        background,
        color,
        fontFamily: FONT_BODY,
        // Keep backgrounds and colours when the browser prints.
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact',
      }}
    >
      {children}
    </div>
  );
}

export function SignatureLine({
  label,
  value,
  lineColor,
  labelColor,
  align = 'center',
  widthMm = 72,
}: {
  label: string;
  value?: string;
  lineColor: string;
  labelColor: string;
  align?: 'center' | 'left';
  widthMm?: number;
}) {
  return (
    <div style={{ width: `${widthMm}mm`, textAlign: align }}>
      <div style={{ fontSize: '4.6mm', minHeight: '6mm', borderBottom: `0.35mm solid ${lineColor}`, paddingBottom: '1.5mm' }}>
        {value || ' '}
      </div>
      <div style={{ fontSize: '3.4mm', color: labelColor, marginTop: '1.5mm', letterSpacing: '0.3mm' }}>{label}</div>
    </div>
  );
}

/** Points of an n-pointed star / starburst polygon centred at (cx, cy). */
export function starPoints(cx: number, cy: number, outer: number, inner: number, points: number, rotateDeg = -90): string {
  const out: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = ((rotateDeg + (i * 180) / points) * Math.PI) / 180;
    out.push(`${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`);
  }
  return out.join(' ');
}

/** Round award seal with ribbons and a star; sized by the parent box. */
export function Seal({ main, dark, light, sizeMm }: { main: string; dark: string; light: string; sizeMm: number }) {
  return (
    <svg viewBox="0 0 100 120" style={{ width: `${sizeMm}mm`, height: `${sizeMm * 1.2}mm`, display: 'block' }} aria-hidden>
      <polygon points="30,62 18,116 34,104 44,118 50,70" fill={dark} />
      <polygon points="70,62 82,116 66,104 56,118 50,70" fill={dark} />
      <polygon points={starPoints(50, 50, 48, 42, 24)} fill={main} />
      <circle cx="50" cy="50" r="36" fill={dark} />
      <circle cx="50" cy="50" r="32" fill="none" stroke={light} strokeWidth="1.2" strokeDasharray="2 2" />
      <polygon points={starPoints(50, 50, 20, 8.5, 5)} fill={light} />
    </svg>
  );
}

/**
 * Left half of a laurel wreath, a "(" shape; mirror it with scaleX(-1) for
 * the right half. Leaves sit in pairs on both sides of an arc stem
 * (angles 100°→250° of a circle, i.e. bottom-left up to top-left).
 */
export function LaurelBranch({ color, sizeMm }: { color: string; sizeMm: number }) {
  const R = 36;
  const leaves = Array.from({ length: 16 }, (_, i) => {
    const step = Math.floor(i / 2);
    const side = i % 2 === 0 ? 1 : -1; // outside / inside of the stem
    const deg = 112 + step * 18;
    const a = (deg * Math.PI) / 180;
    const r = R + side * 5;
    return { x: 50 + r * Math.cos(a), y: 50 + r * Math.sin(a), rot: deg + side * 28 };
  });
  const p = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    return `${(50 + R * Math.cos(a)).toFixed(2)} ${(50 + R * Math.sin(a)).toFixed(2)}`;
  };
  return (
    <svg viewBox="0 0 100 100" style={{ width: `${sizeMm}mm`, height: `${sizeMm}mm`, display: 'block' }} aria-hidden>
      <path d={`M ${p(100)} A ${R} ${R} 0 0 1 ${p(256)}`} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      {leaves.map((l, i) => (
        <ellipse key={i} cx={l.x.toFixed(2)} cy={l.y.toFixed(2)} rx="3" ry="7.2" fill={color} transform={`rotate(${l.rot.toFixed(1)} ${l.x.toFixed(2)} ${l.y.toFixed(2)})`} />
      ))}
    </svg>
  );
}

/** Small decorative divider: line – diamond – line. */
export function Divider({ color, widthMm }: { color: string; widthMm: number }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '3mm', width: `${widthMm}mm`, margin: '0 auto' }}>
      <div style={{ flex: 1, height: '0.35mm', background: color }} />
      <div style={{ width: '2.6mm', height: '2.6mm', background: color, transform: 'rotate(45deg)' }} />
      <div style={{ flex: 1, height: '0.35mm', background: color }} />
    </div>
  );
}
