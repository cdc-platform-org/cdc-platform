// One printable A4-landscape certificate (297mm x 210mm). Pure presentation:
// CertificateBuilder.tsx owns the form state, preview scaling and printing.
// Sized in mm so the printed page matches A4 exactly; the on-screen preview
// shrinks it with a CSS transform instead of re-laying it out.
import React from 'react';

export type CertificateType = 'WEEKLY_STAR' | 'COURSE_COMPLETION' | 'OLYMPIAD_WINNER' | 'CUSTOM';

export interface CertificateSheetProps {
  heading: string;
  presentedTo: string;
  studentName: string;
  reason: string;
  /** Course / event / nomination line under the reason (optional). */
  detail?: string;
  school?: string;
  teacher?: string;
  teacherLabel: string;
  date?: string;
  dateLabel: string;
}

export const SHEET_WIDTH_MM = 297;
export const SHEET_HEIGHT_MM = 210;

export default function CertificateSheet(p: CertificateSheetProps) {
  return (
    <div
      className="cert-sheet"
      style={{
        width: `${SHEET_WIDTH_MM}mm`,
        height: `${SHEET_HEIGHT_MM}mm`,
        boxSizing: 'border-box',
        padding: '10mm',
        background: '#ffffff',
        color: '#1e1b4b',
        fontFamily: "Georgia, 'Noto Serif Georgian', 'Times New Roman', serif",
        position: 'relative',
        overflow: 'hidden',
        // Keep the decorative colours when the browser prints.
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact',
      }}
    >
      <div
        style={{
          height: '100%',
          boxSizing: 'border-box',
          border: '3mm solid #6d28d9',
          outline: '0.6mm solid #06b6d4',
          outlineOffset: '-6mm',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '16mm 22mm 14mm',
          textAlign: 'center',
        }}
      >
        <div>
          {p.school && (
            <div style={{ fontSize: '5mm', letterSpacing: '0.4mm', color: '#4c1d95', marginBottom: '4mm' }}>
              {p.school}
            </div>
          )}
          <div style={{ fontSize: '15mm', fontWeight: 700, letterSpacing: '1.5mm', color: '#6d28d9', lineHeight: 1.1 }}>
            {p.heading}
          </div>
        </div>

        <div style={{ width: '100%' }}>
          <div style={{ fontSize: '5.5mm', color: '#475569', marginBottom: '5mm' }}>{p.presentedTo}</div>
          <div
            style={{
              fontSize: '13mm',
              fontWeight: 700,
              lineHeight: 1.15,
              borderBottom: '0.5mm solid #c4b5fd',
              paddingBottom: '3mm',
              margin: '0 auto',
              maxWidth: '220mm',
              wordBreak: 'break-word',
            }}
          >
            {p.studentName}
          </div>
          <div style={{ fontSize: '5.5mm', color: '#475569', marginTop: '6mm' }}>{p.reason}</div>
          {p.detail && (
            <div style={{ fontSize: '7mm', fontWeight: 700, color: '#0e7490', marginTop: '3mm' }}>{p.detail}</div>
          )}
        </div>

        <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <SignatureLine label={p.dateLabel} value={p.date} />
          <SignatureLine label={p.teacherLabel} value={p.teacher} />
        </div>
      </div>
    </div>
  );
}

function SignatureLine({ label, value }: { label: string; value?: string }) {
  return (
    <div style={{ width: '75mm', textAlign: 'center' }}>
      <div style={{ fontSize: '5mm', minHeight: '6mm', borderBottom: '0.4mm solid #64748b', paddingBottom: '1.5mm' }}>
        {value || ' '}
      </div>
      <div style={{ fontSize: '4mm', color: '#64748b', marginTop: '1.5mm' }}>{label}</div>
    </div>
  );
}
