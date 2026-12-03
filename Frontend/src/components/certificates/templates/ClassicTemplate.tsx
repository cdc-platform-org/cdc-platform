// "Classic" certificate: cream paper, double gold frame with corner
// flourishes, gold award seal between the signatures. Shared pieces: ./shared.tsx.
import React from 'react';
import { CertificateContent, Divider, FONT_DISPLAY, FONT_SERIF, Seal, Sheet, SignatureLine, nameSize } from './shared';

const GOLD = '#b08427';
const GOLD_DARK = '#7a5a12';
const INK = '#2b2416';

function Corner({ rotate, pos }: { rotate: number; pos: React.CSSProperties }) {
  return (
    <svg viewBox="0 0 60 60" style={{ position: 'absolute', width: '24mm', height: '24mm', transform: `rotate(${rotate}deg)`, ...pos }} aria-hidden>
      <path d="M4 56 V4 H56" fill="none" stroke={GOLD} strokeWidth="2.2" />
      <path d="M10 50 V10 H50" fill="none" stroke={GOLD} strokeWidth="0.9" />
      <path d="M10 30 C 18 30, 30 18, 30 10" fill="none" stroke={GOLD} strokeWidth="1.2" />
      <path d="M16 36 C 26 34, 34 26, 36 16" fill="none" stroke={GOLD} strokeWidth="0.8" />
      <circle cx="10" cy="10" r="3.2" fill={GOLD} />
    </svg>
  );
}

export default function ClassicTemplate(c: CertificateContent) {
  return (
    <Sheet background="radial-gradient(ellipse at center, #fffdf6 0%, #fbf4e2 70%, #f3e7c8 100%)" color={INK}>
      {/* Frames */}
      <div style={{ position: 'absolute', inset: '7mm', border: `1.6mm solid ${GOLD}` }} />
      <div style={{ position: 'absolute', inset: '11mm', border: `0.4mm solid ${GOLD}` }} />
      <Corner rotate={0} pos={{ top: '12.5mm', left: '12.5mm' }} />
      <Corner rotate={90} pos={{ top: '12.5mm', right: '12.5mm' }} />
      <Corner rotate={180} pos={{ bottom: '12.5mm', right: '12.5mm' }} />
      <Corner rotate={270} pos={{ bottom: '12.5mm', left: '12.5mm' }} />

      <div
        style={{
          position: 'absolute',
          inset: '20mm 34mm 16mm',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
        }}
      >
        <div style={{ fontSize: '4.4mm', letterSpacing: '0.8mm', color: GOLD_DARK, minHeight: '5mm' }}>{c.school || ''}</div>
        <div style={{ fontFamily: FONT_DISPLAY, fontSize: '17mm', letterSpacing: '1.6mm', color: GOLD_DARK, lineHeight: 1.1, marginTop: '3mm' }}>
          {c.heading}
        </div>
        <div style={{ marginTop: '3.5mm' }}>
          <Divider color={GOLD} widthMm={90} />
        </div>
        {/* Middle block, centred in the free space between heading and signatures */}
        <div style={{ margin: 'auto 0', width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <div style={{ fontSize: '5mm', color: '#5b4a2a', marginTop: '7mm', fontStyle: 'italic' }}>{c.presentedTo}</div>
          <div
            style={{
              fontFamily: FONT_SERIF,
              fontSize: nameSize(16, c.studentName),
              fontWeight: 700,
              lineHeight: 1.15,
              marginTop: '4mm',
              maxWidth: '215mm',
              wordBreak: 'break-word',
            }}
          >
            {c.studentName}
          </div>
          <div style={{ width: '150mm', height: '0.35mm', background: GOLD, marginTop: '3mm' }} />
          <div style={{ fontSize: '5mm', color: '#5b4a2a', marginTop: '5mm' }}>{c.reason}</div>
          {c.detail && (
            <div style={{ fontFamily: FONT_DISPLAY, fontSize: '7mm', color: GOLD_DARK, marginTop: '2.5mm', letterSpacing: '0.4mm' }}>{c.detail}</div>
          )}
        </div>
        <div style={{ marginTop: 0, width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <SignatureLine label={c.dateLabel} value={c.date} lineColor={GOLD} labelColor="#7c6a46" />
          <div style={{ marginBottom: '-4mm' }}>
            <Seal main={GOLD} dark="#8a6514" light="#fff3cf" sizeMm={28} />
          </div>
          <SignatureLine label={c.teacherLabel} value={c.teacher} lineColor={GOLD} labelColor="#7c6a46" />
        </div>
      </div>
    </Sheet>
  );
}
