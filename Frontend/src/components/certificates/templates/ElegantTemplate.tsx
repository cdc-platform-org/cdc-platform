// "Elegant" certificate: deep navy page, fine gold double frame, gold
// heading and laurel branches around the name. Shared pieces: ./shared.tsx.
// Note: dark backgrounds print only with "Background graphics" on; the
// .cert-sheet print-color-adjust:exact asks the browser for that.
import React from 'react';
import { CertificateContent, Divider, FONT_DISPLAY, FONT_SERIF, LaurelBranch, Sheet, SignatureLine, nameSize } from './shared';

const GOLD = '#d4af37';
const GOLD_SOFT = '#e9d48b';

export default function ElegantTemplate(c: CertificateContent) {
  return (
    <Sheet background="radial-gradient(ellipse at 50% 35%, #1e2a5a 0%, #131a3d 55%, #0b1029 100%)" color="#f8fafc">
      <div style={{ position: 'absolute', inset: '8mm', border: `0.7mm solid ${GOLD}` }} />
      <div style={{ position: 'absolute', inset: '10.5mm', border: `0.25mm solid ${GOLD}` }} />
      {/* Small gold squares on the frame corners */}
      {[
        { top: '6.6mm', left: '6.6mm' },
        { top: '6.6mm', right: '6.6mm' },
        { bottom: '6.6mm', left: '6.6mm' },
        { bottom: '6.6mm', right: '6.6mm' },
      ].map((pos, i) => (
        <div key={i} style={{ position: 'absolute', width: '3.5mm', height: '3.5mm', background: GOLD, transform: 'rotate(45deg)', ...pos }} />
      ))}

      <div style={{ position: 'absolute', inset: '22mm 36mm 18mm', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
        <div style={{ fontSize: '4.2mm', letterSpacing: '1.2mm', color: GOLD_SOFT, minHeight: '5mm' }}>{c.school || ''}</div>
        <div style={{ fontFamily: FONT_DISPLAY, fontSize: '17mm', letterSpacing: '2.4mm', color: GOLD, lineHeight: 1.1, marginTop: '3mm' }}>
          {c.heading}
        </div>
        <div style={{ marginTop: '4mm' }}>
          <Divider color={GOLD} widthMm={70} />
        </div>
        {/* Middle block, centred in the free space between heading and signatures */}
        <div style={{ margin: 'auto 0', width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <div style={{ fontSize: '4.8mm', color: '#cbd5e1', marginTop: '7mm', letterSpacing: '0.3mm' }}>{c.presentedTo}</div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '4mm', marginTop: '2mm' }}>
            <LaurelBranch color={GOLD} sizeMm={22} />
            <div
              style={{
                fontFamily: FONT_SERIF,
                fontSize: nameSize(16, c.studentName),
                fontWeight: 700,
                lineHeight: 1.15,
                color: '#ffffff',
                maxWidth: '170mm',
                wordBreak: 'break-word',
              }}
            >
              {c.studentName}
            </div>
            <div style={{ transform: 'scaleX(-1)' }}>
              <LaurelBranch color={GOLD} sizeMm={22} />
            </div>
          </div>

          <div style={{ fontSize: '4.8mm', color: '#cbd5e1', marginTop: '4mm' }}>{c.reason}</div>
          {c.detail && <div style={{ fontSize: '6.5mm', color: GOLD, marginTop: '2.5mm', letterSpacing: '0.4mm' }}>{c.detail}</div>}
        </div>
        <div style={{ marginTop: 0, width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <SignatureLine label={c.dateLabel} value={c.date} lineColor={GOLD} labelColor={GOLD_SOFT} />
          <SignatureLine label={c.teacherLabel} value={c.teacher} lineColor={GOLD} labelColor={GOLD_SOFT} />
        </div>
      </div>
    </Sheet>
  );
}
