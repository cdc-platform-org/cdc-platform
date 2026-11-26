// "Diploma" template: ivory page with a guilloche-style green border band,
// formal layout and a seal inside a laurel wreath. The builder passes the
// "Diploma" heading for this template. Shared pieces: ./shared.tsx.
import React from 'react';
import { CertificateContent, Divider, FONT_DISPLAY, FONT_SERIF, LaurelBranch, Seal, Sheet, SignatureLine, nameSize } from './shared';

const GREEN = '#166534';
const GREEN_DARK = '#14532d';
const GOLD = '#b08427';

// Fine crossing stripes read as a security-print border.
const BAND =
  `repeating-linear-gradient(45deg, ${GREEN} 0 0.5mm, transparent 0.5mm 1.6mm),` +
  `repeating-linear-gradient(-45deg, ${GREEN} 0 0.5mm, #e7f2e9 0.5mm 1.6mm)`;

export default function DiplomaTemplate(c: CertificateContent) {
  return (
    <Sheet background="#fbfaf3" color="#1c1917">
      {/* Patterned band = outer box with pattern + inner ivory box on top */}
      <div style={{ position: 'absolute', inset: '6mm', background: BAND }} />
      <div style={{ position: 'absolute', inset: '12mm', background: '#fbfaf3', border: `0.6mm solid ${GREEN_DARK}` }} />
      <div style={{ position: 'absolute', inset: '14.5mm', border: `0.25mm solid ${GOLD}` }} />

      <div style={{ position: 'absolute', inset: '22mm 34mm 17mm', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
        <div style={{ fontSize: '4.6mm', letterSpacing: '0.8mm', color: GREEN_DARK, fontWeight: 700, minHeight: '5mm' }}>{c.school || ''}</div>
        <div style={{ fontFamily: FONT_DISPLAY, fontSize: '19mm', letterSpacing: '2.4mm', color: GREEN_DARK, lineHeight: 1.1, marginTop: '2mm' }}>
          {c.heading}
        </div>
        <div style={{ marginTop: '3mm' }}>
          <Divider color={GOLD} widthMm={80} />
        </div>
        {/* Middle block, centred in the free space between heading and signatures */}
        <div style={{ margin: 'auto 0', width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <div style={{ fontSize: '5mm', color: '#44403c', marginTop: '6mm' }}>{c.presentedTo}</div>
          <div
            style={{
              fontFamily: FONT_SERIF,
              fontSize: nameSize(16, c.studentName),
              fontWeight: 700,
              lineHeight: 1.15,
              marginTop: '3mm',
              maxWidth: '215mm',
              wordBreak: 'break-word',
              color: GREEN_DARK,
            }}
          >
            {c.studentName}
          </div>
          <div style={{ fontSize: '5mm', color: '#44403c', marginTop: '5mm' }}>{c.reason}</div>
          {c.detail && <div style={{ fontSize: '7mm', fontWeight: 700, color: GOLD, marginTop: '2mm' }}>{c.detail}</div>}
        </div>
        <div style={{ marginTop: 0, width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <SignatureLine label={c.dateLabel} value={c.date} lineColor={GREEN_DARK} labelColor="#57534e" />
          {/* Seal framed by two laurel branches */}
          <div style={{ position: 'relative', width: '46mm', height: '36mm', marginBottom: '-3mm' }}>
            <div style={{ position: 'absolute', left: 0, top: '2mm' }}>
              <LaurelBranch color={GREEN} sizeMm={26} />
            </div>
            <div style={{ position: 'absolute', right: 0, top: '2mm', transform: 'scaleX(-1)' }}>
              <LaurelBranch color={GREEN} sizeMm={26} />
            </div>
            <div style={{ position: 'absolute', left: '13mm', top: 0 }}>
              <Seal main={GOLD} dark={GREEN_DARK} light="#f5e7b8" sizeMm={20} />
            </div>
          </div>
          <SignatureLine label={c.teacherLabel} value={c.teacher} lineColor={GREEN_DARK} labelColor="#57534e" />
        </div>
      </div>
    </Sheet>
  );
}
