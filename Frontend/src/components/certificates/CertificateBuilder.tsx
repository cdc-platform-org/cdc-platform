// Educator Hub → Certificates tab. Builds printable certificates entirely in
// the browser: one A4-landscape page per student, live preview, and the
// browser's Print dialog for paper or "Save as PDF".
// Why client-side: the old version POSTed to /api/certificates/generate, a
// route that never existed (404, error swallowed), so the button did nothing.
// No backend or storage is needed for a printable sheet.
// The page layout itself lives in CertificateSheet.tsx.
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'next-i18next';
import CertificateSheet, {
  CertificateType,
  SHEET_HEIGHT_MM,
  SHEET_WIDTH_MM,
} from '@/src/components/certificates/CertificateSheet';

const PRINT_ROOT_ID = 'cert-print-root';
// 1mm = 96/25.4 CSS px; the preview shows each sheet at this fraction of size.
const PREVIEW_SCALE = 0.42;
const MM_TO_PX = 96 / 25.4;

// While printing, hide the whole app and show only the portal with the sheets.
const PRINT_CSS = `
#${PRINT_ROOT_ID} { display: none; }
@media print {
  @page { size: A4 landscape; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
  body > *:not(#${PRINT_ROOT_ID}) { display: none !important; }
  #${PRINT_ROOT_ID} { display: block !important; }
  #${PRINT_ROOT_ID} .cert-sheet { page-break-after: always; break-after: page; }
  #${PRINT_ROOT_ID} .cert-sheet:last-child { page-break-after: auto; break-after: auto; }
}`;

const todayIso = () => new Date().toISOString().slice(0, 10);

export default function CertificateBuilder() {
  const { t, i18n } = useTranslation('educatorHub');
  const [studentNames, setStudentNames] = useState('');
  const [certificateType, setCertificateType] = useState<CertificateType>('COURSE_COMPLETION');
  const [customNomination, setCustomNomination] = useState('');
  const [school, setSchool] = useState('');
  const [course, setCourse] = useState('');
  const [teacher, setTeacher] = useState('');
  const [date, setDate] = useState(todayIso);
  const [generatedNames, setGeneratedNames] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [mounted, setMounted] = useState(false);

  // Portals need document.body, which only exists after hydration.
  useEffect(() => setMounted(true), []);

  const formattedDate = useMemo(() => {
    if (!date) return '';
    const d = new Date(`${date}T00:00:00`);
    if (Number.isNaN(d.getTime())) return date;
    try {
      return d.toLocaleDateString(i18n.language || undefined, { year: 'numeric', month: 'long', day: 'numeric' });
    } catch {
      return date;
    }
  }, [date, i18n.language]);

  // For CUSTOM the nomination is the highlighted line; otherwise the optional
  // course / event name is.
  const detail = certificateType === 'CUSTOM' ? customNomination.trim() : course.trim();

  const handleGenerateCertificates = () => {
    const names = studentNames.split('\n').map((n) => n.trim()).filter(Boolean);
    if (names.length === 0) {
      setError(t('certNoNames'));
      setGeneratedNames([]);
      return;
    }
    setError('');
    setGeneratedNames(names);
  };

  const sheetProps = (name: string) => ({
    heading: t('certHeading'),
    presentedTo: t('certPresentedTo'),
    studentName: name,
    reason: t(`certReason_${certificateType}`),
    detail: detail || undefined,
    school: school.trim() || undefined,
    teacher: teacher.trim() || undefined,
    teacherLabel: t('certTeacherSignature'),
    date: formattedDate || undefined,
    dateLabel: t('certDate'),
  });

  const inputCls =
    'w-full px-3 py-2 border rounded-lg bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700';

  return (
    <div>
      {/* Raw HTML: as a text child React escapes ">" on the server, which breaks hydration.
          PRINT_CSS is a constant, never user input. */}
      <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />

      <div className="mb-4">
        <label className="block text-sm font-bold mb-2">{t('certificateTypeLabel')}</label>
        <select
          value={certificateType}
          onChange={(e) => setCertificateType(e.target.value as CertificateType)}
          className={inputCls}
        >
          <option value="WEEKLY_STAR">{t('certificateTypeWeeklyStar')}</option>
          <option value="COURSE_COMPLETION">{t('certificateTypeCourseCompletion')}</option>
          <option value="OLYMPIAD_WINNER">{t('certificateTypeOlympiadWinner')}</option>
          <option value="CUSTOM">{t('certificateTypeCustom')}</option>
        </select>
        {certificateType === 'CUSTOM' && (
          <input
            type="text"
            value={customNomination}
            onChange={(e) => setCustomNomination(e.target.value)}
            placeholder={t('customNominationPlaceholder')}
            className={`${inputCls} mt-2`}
          />
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 mb-4">
        <div>
          <label className="block text-sm font-bold mb-2">{t('certSchoolLabel')}</label>
          <input type="text" value={school} onChange={(e) => setSchool(e.target.value)} placeholder={t('certSchoolPlaceholder')} className={inputCls} />
        </div>
        {certificateType !== 'CUSTOM' && (
          <div>
            <label className="block text-sm font-bold mb-2">{t('certCourseLabel')}</label>
            <input type="text" value={course} onChange={(e) => setCourse(e.target.value)} placeholder={t('certCoursePlaceholder')} className={inputCls} />
          </div>
        )}
        <div>
          <label className="block text-sm font-bold mb-2">{t('certTeacherLabel')}</label>
          <input type="text" value={teacher} onChange={(e) => setTeacher(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className="block text-sm font-bold mb-2">{t('certDateLabel')}</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
        </div>
      </div>

      <div className="mb-4">
        <label className="block text-sm font-bold mb-2">{t('studentNamesLabel')}</label>
        <textarea
          value={studentNames}
          onChange={(e) => setStudentNames(e.target.value)}
          placeholder={t('studentNamesPlaceholder')}
          rows={5}
          className={inputCls}
        />
      </div>

      <button
        type="button"
        onClick={handleGenerateCertificates}
        className="bg-blue-500 text-white px-4 py-2 rounded-lg hover:bg-blue-600 disabled:opacity-50"
      >
        {t('generateCertificates')}
      </button>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      {generatedNames.length > 0 && (
        <div className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
            <h3 className="text-lg font-bold">{t('certPreviewHeading', { count: generatedNames.length })}</h3>
            <button
              type="button"
              onClick={() => window.print()}
              className="bg-violet-600 text-white px-4 py-2 rounded-lg hover:bg-violet-700"
            >
              {t('certPrintButton')}
            </button>
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">{t('certPrintHint')}</p>
          <div className="flex flex-wrap gap-4">
            {generatedNames.map((name, i) => (
              <div
                key={`${name}-${i}`}
                className="shadow-md border border-slate-200 dark:border-slate-700 overflow-hidden"
                style={{
                  width: SHEET_WIDTH_MM * MM_TO_PX * PREVIEW_SCALE,
                  height: SHEET_HEIGHT_MM * MM_TO_PX * PREVIEW_SCALE,
                }}
              >
                <div style={{ transform: `scale(${PREVIEW_SCALE})`, transformOrigin: 'top left' }}>
                  <CertificateSheet {...sheetProps(name)} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {mounted &&
        generatedNames.length > 0 &&
        createPortal(
          <div id={PRINT_ROOT_ID}>
            {generatedNames.map((name, i) => (
              <CertificateSheet key={`${name}-${i}`} {...sheetProps(name)} />
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
