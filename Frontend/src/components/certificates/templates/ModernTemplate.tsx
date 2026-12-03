// "Modern" certificate: white page with a violet→cyan side band (CDC brand
// colours), left-aligned text and a gradient accent bar. Shared pieces: ./shared.tsx.
import React from 'react';
import { CertificateContent, FONT_DISPLAY, Sheet, SignatureLine, nameSize, starPoints } from './shared';

const VIOLET = '#6d28d9';
const CYAN = '#06b6d4';
const INK = '#111827';

export default function ModernTemplate(c: CertificateContent) {
  return (
    <Sheet background="#ffffff" color={INK}>
      {/* Side band with soft circles and a large star */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: 0,
          width: '78mm',
          background: `linear-gradient(160deg, ${VIOLET} 0%, #7c3aed 45%, ${CYAN} 100%)`,
          overflow: 'hidden',
        }}
      >
        <div style={{ position: 'absolute', width: '90mm', height: '90mm', borderRadius: '50%', background: 'rgba(255,255,255,0.10)', top: '-30mm', left: '-25mm' }} />
        <div style={{ position: 'absolute', width: '60mm', height: '60mm', borderRadius: '50%', background: 'rgba(255,255,255,0.08)', bottom: '-12mm', right: '-20mm' }} />
        <div style={{ position: 'absolute', width: '22mm', height: '22mm', borderRadius: '50%', border: '0.6mm solid rgba(255,255,255,0.35)', bottom: '42mm', left: '12mm' }} />
        <svg viewBox="0 0 100 100" style={{ position: 'absolute', width: '44mm', height: '44mm', top: '78mm', left: '17mm' }} aria-hidden>
          <circle cx="50" cy="50" r="46" fill="rgba(255,255,255,0.16)" />
          <circle cx="50" cy="50" r="38" fill="none" stroke="rgba(255,255,255,0.7)" strokeWidth="1.5" />
          <polygon points={starPoints(50, 50, 26, 11, 5)} fill="#ffffff" />
        </svg>
      </div>
      {/* Thin accent at the right edge */}
      <div style={{ position: 'absolute', top: 0, bottom: 0, right: 0, width: '3mm', background: `linear-gradient(${VIOLET}, ${CYAN})` }} />

      <div style={{ position: 'absolute', top: '22mm', bottom: '18mm', left: '96mm', right: '22mm', display: 'flex', flexDirection: 'column' }}>
        <div style={{ fontSize: '4.2mm', letterSpacing: '1mm', color: CYAN, fontWeight: 700, textTransform: 'uppercase', minHeight: '5mm' }}>
          {c.school || ''}
        </div>
        <div style={{ fontFamily: FONT_DISPLAY, fontSize: '18mm', color: VIOLET, lineHeight: 1.05, marginTop: '3mm', letterSpacing: '0.6mm' }}>
          {c.heading}
        </div>
        {/* Middle block, centred in the free space between heading and signatures */}
        <div style={{ margin: 'auto 0', width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
          <div style={{ fontSize: '5mm', color: '#6b7280', marginTop: '10mm' }}>{c.presentedTo}</div>
          <div
            style={{
              fontSize: nameSize(16, c.studentName),
              fontWeight: 800,
              lineHeight: 1.15,
              marginTop: '3mm',
              wordBreak: 'break-word',
            }}
          >
            {c.studentName}
          </div>
          <div style={{ width: '38mm', height: '1.6mm', borderRadius: '1mm', background: `linear-gradient(90deg, ${VIOLET}, ${CYAN})`, marginTop: '5mm' }} />
          <div style={{ fontSize: '5mm', color: '#374151', marginTop: '6mm' }}>{c.reason}</div>
          {c.detail && <div style={{ fontSize: '6.5mm', fontWeight: 700, color: VIOLET, marginTop: '2mm' }}>{c.detail}</div>}
        </div>
        <div style={{ marginTop: 0, display: 'flex', gap: '20mm', alignItems: 'flex-end' }}>
          <SignatureLine label={c.dateLabel} value={c.date} lineColor="#9ca3af" labelColor="#6b7280" align="left" widthMm={70} />
          <SignatureLine label={c.teacherLabel} value={c.teacher} lineColor="#9ca3af" labelColor="#6b7280" align="left" widthMm={70} />
        </div>
      </div>
    </Sheet>
  );
}
