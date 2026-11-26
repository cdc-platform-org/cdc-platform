// "Kids" certificate: warm yellow page, rounded coral frame, scattered
// coloured stars/dots and a rainbow heading — for younger pupils.
// Shared pieces: ./shared.tsx.
import React from 'react';
import { CertificateContent, FONT_DISPLAY, Sheet, SignatureLine, nameSize, starPoints } from './shared';

const RAINBOW = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#6366f1', '#a855f7'];

// Fixed decoration layout (mm from top-left, size, colour) so every page is identical.
const STARS: Array<[number, number, number, string]> = [
  [20, 20, 13, '#f59e0b'], [262, 22, 11, '#ec4899'], [30, 160, 10, '#22c55e'], [255, 158, 14, '#6366f1'],
  [60, 40, 6, '#06b6d4'], [232, 50, 7, '#f97316'], [48, 120, 6, '#a855f7'], [244, 118, 6, '#ef4444'],
];
const DOTS: Array<[number, number, number, string]> = [
  [44, 24, 3, '#22c55e'], [250, 40, 3.5, '#06b6d4'], [24, 92, 4, '#ec4899'], [270, 92, 4, '#f59e0b'],
  [96, 191, 3, '#6366f1'], [198, 191, 3, '#22c55e'], [140, 186, 2.5, '#f97316'], [160, 18, 2.5, '#a855f7'],
];

function Star({ x, y, size, color }: { x: number; y: number; size: number; color: string }) {
  return (
    <svg viewBox="0 0 100 100" style={{ position: 'absolute', left: `${x}mm`, top: `${y}mm`, width: `${size}mm`, height: `${size}mm` }} aria-hidden>
      <polygon points={starPoints(50, 50, 48, 22, 5)} fill={color} stroke="#ffffff" strokeWidth="4" strokeLinejoin="round" />
    </svg>
  );
}

export default function KidsTemplate(c: CertificateContent) {
  // Rainbow heading: colour each visible character in turn.
  const letters = Array.from(c.heading);
  let colourIndex = 0;
  return (
    <Sheet background="linear-gradient(180deg, #fffbea 0%, #fff3c4 100%)" color="#3b0764">
      <div style={{ position: 'absolute', inset: '7mm', border: '2.4mm dashed #fb923c', borderRadius: '12mm' }} />
      <div style={{ position: 'absolute', inset: '12mm', border: '0.8mm solid #fdba74', borderRadius: '9mm', background: 'rgba(255,255,255,0.55)' }} />
      {STARS.map(([x, y, s, col], i) => <Star key={`s${i}`} x={x} y={y} size={s} color={col} />)}
      {DOTS.map(([x, y, s, col], i) => (
        <div key={`d${i}`} style={{ position: 'absolute', left: `${x}mm`, top: `${y}mm`, width: `${s}mm`, height: `${s}mm`, borderRadius: '50%', background: col }} />
      ))}

      <div style={{ position: 'absolute', inset: '22mm 40mm 20mm', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
        <div style={{ fontSize: '4.6mm', color: '#9a3412', fontWeight: 700, minHeight: '5mm' }}>{c.school || ''}</div>
        <div style={{ fontFamily: FONT_DISPLAY, fontSize: '19mm', lineHeight: 1.1, marginTop: '2mm', letterSpacing: '1mm' }}>
          {letters.map((ch, i) => {
            const color = ch.trim() ? RAINBOW[colourIndex++ % RAINBOW.length] : undefined;
            return <span key={i} style={{ color }}>{ch}</span>;
          })}
        </div>
        {/* Middle block, centred in the free space between heading and signatures */}
        <div style={{ margin: 'auto 0', width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <div style={{ fontSize: '5.2mm', color: '#7c2d12', marginTop: '7mm' }}>{c.presentedTo}</div>
          <div
            style={{
              marginTop: '4mm',
              padding: '2.5mm 12mm',
              borderRadius: '20mm',
              background: '#ffffff',
              border: '0.8mm solid #c4b5fd',
              fontSize: nameSize(15, c.studentName),
              fontWeight: 800,
              color: '#6d28d9',
              lineHeight: 1.2,
              maxWidth: '200mm',
              wordBreak: 'break-word',
            }}
          >
            {c.studentName}
          </div>
          <div style={{ fontSize: '5.2mm', color: '#7c2d12', marginTop: '6mm' }}>{c.reason}</div>
          {c.detail && <div style={{ fontSize: '7mm', fontWeight: 800, color: '#0e7490', marginTop: '2mm' }}>{c.detail}</div>}
        </div>
        <div style={{ marginTop: 0, width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <SignatureLine label={c.dateLabel} value={c.date} lineColor="#fb923c" labelColor="#9a3412" widthMm={66} />
          <SignatureLine label={c.teacherLabel} value={c.teacher} lineColor="#fb923c" labelColor="#9a3412" widthMm={66} />
        </div>
      </div>
    </Sheet>
  );
}
