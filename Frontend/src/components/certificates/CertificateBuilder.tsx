// Educator Hub → Certificates tab. Builds printable certificates entirely in
// the browser: the teacher picks one of several designs, gets one
// A4-landscape page per student with a live preview, and prints or saves as
// PDF through the browser's Print dialog.
// Why client-side: the original version POSTed to /api/certificates/generate,
// a route that never existed; no backend or storage is needed for a printable sheet.
// Designs: ./templates/ (registry in templates/index.ts); dispatcher: CertificateSheet.tsx.
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import CertificateSheet, {
  CertificateContent,
  CertificateType,
  SHEET_HEIGHT_MM,
  SHEET_WIDTH_MM,
  TemplateId,
} from '@/src/components/certificates/CertificateSheet';
import { CERTIFICATE_TEMPLATES, DEFAULT_TEMPLATE, getTemplate } from '@/src/components/certificates/templates';

const PRINT_ROOT_ID = 'cert-print-root';
const MM_TO_PX = 96 / 25.4; // CSS px per mm
const PREVIEW_SCALE = 0.42; // generated pages
const THUMB_SCALE = 0.2; // template picker cards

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

// Browsers' Intl data for Georgian is unreliable (some builds print English
// month names), so Georgian dates are formatted by hand.
const KA_MONTHS = ['იანვარი', 'თებერვალი', 'მარტი', 'აპრილი', 'მაისი', 'ივნისი', 'ივლისი', 'აგვისტო', 'სექტემბერი', 'ოქტომბერი', 'ნოემბერი', 'დეკემბერი'];

function formatDate(iso: string, locale: string): string {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  if (locale.startsWith('ka')) return `${d.getDate()} ${KA_MONTHS[d.getMonth()]}, ${d.getFullYear()}`;
  try {
    return d.toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' });
  } catch {
    return iso;
  }
}

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** An A4 sheet shrunk with a CSS transform inside a box of the scaled size. */
function ScaledSheet({ scale, template, content }: { scale: number; template: TemplateId; content: CertificateContent }) {
  return (
    <div style={{ width: SHEET_WIDTH_MM * MM_TO_PX * scale, height: SHEET_HEIGHT_MM * MM_TO_PX * scale, overflow: 'hidden' }}>
      <div style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }}>
        <CertificateSheet template={template} {...content} />
      </div>
    </div>
  );
}

export default function CertificateBuilder() {
  const { t, i18n } = useTranslation('educatorHub');
  const { locale: routerLocale } = useRouter();
  const locale = routerLocale || i18n.language || 'ka';

  const [template, setTemplate] = useState<TemplateId>(DEFAULT_TEMPLATE);
  const [studentNames, setStudentNames] = useState('');
  const [certificateType, setCertificateType] = useState<CertificateType>('COURSE_COMPLETION');
  const [customNomination, setCustomNomination] = useState('');
  const [school, setSchool] = useState('');
  const [course, setCourse] = useState('');
  const [teacher, setTeacher] = useState('');
  const [date, setDate] = useState('');
  const [generatedNames, setGeneratedNames] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [mounted, setMounted] = useState(false);

  // Portals need document.body; today's date is set client-side to avoid a
  // server/client mismatch around midnight.
  useEffect(() => {
    setMounted(true);
    setDate(todayIso());
  }, []);

  const formattedDate = useMemo(() => formatDate(date, locale), [date, locale]);

  // For CUSTOM the nomination is the highlighted line; otherwise the optional course / event.
  const detail = certificateType === 'CUSTOM' ? customNomination.trim() : course.trim();

  const contentFor = (name: string, tpl: TemplateId): CertificateContent => ({
    heading: getTemplate(tpl).diplomaHeading ? t('certHeadingDiploma') : t('certHeading'),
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

  const firstName = studentNames.split('\n').map((n) => n.trim()).find(Boolean) || t('certSampleName');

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

  const inputCls = 'w-full px-3 py-2 border rounded-lg bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700';

  return (
    <div>
      {/* Raw HTML: as a text child React escapes ">" on the server, which breaks hydration.
          PRINT_CSS is a constant, never user input. */}
      <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />

      {/* Design picker: live thumbnails with the teacher's current inputs */}
      <div className="mb-6">
        <label className="block text-sm font-bold mb-2">{t('certTemplateLabel')}</label>
        <div className="flex flex-wrap gap-3" role="radiogroup" aria-label={t('certTemplateLabel')}>
          {CERTIFICATE_TEMPLATES.map((tpl) => {
            const selected = tpl.id === template;
            return (
              <button
                key={tpl.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setTemplate(tpl.id)}
                className={`rounded-xl p-1.5 text-left transition border-2 ${
                  selected ? 'border-violet-600 ring-2 ring-violet-200' : 'border-slate-200 dark:border-slate-700 hover:border-violet-300'
                }`}
              >
                <div className="pointer-events-none rounded-md overflow-hidden shadow-sm">
                  <ScaledSheet scale={THUMB_SCALE} template={tpl.id} content={contentFor(firstName, tpl.id)} />
                </div>
                <div className={`mt-1.5 text-xs font-semibold text-center ${selected ? 'text-violet-700 dark:text-violet-300' : 'text-slate-600 dark:text-slate-300'}`}>
                  {t(`certTemplate_${tpl.id}`)}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mb-4">
        <label className="block text-sm font-bold mb-2">{t('certificateTypeLabel')}</label>
        <select value={certificateType} onChange={(e) => setCertificateType(e.target.value as CertificateType)} className={inputCls}>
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

      <button type="button" onClick={handleGenerateCertificates} className="bg-blue-500 text-white px-4 py-2 rounded-lg hover:bg-blue-600">
        {t('generateCertificates')}
      </button>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      {generatedNames.length > 0 && (
        <div className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
            <h3 className="text-lg font-bold">{t('certPreviewHeading', { count: generatedNames.length })}</h3>
            <button type="button" onClick={() => window.print()} className="bg-violet-600 text-white px-4 py-2 rounded-lg hover:bg-violet-700">
              {t('certPrintButton')}
            </button>
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">{t('certPrintHint')}</p>
          <div className="flex flex-wrap gap-4">
            {generatedNames.map((name, i) => (
              <div key={`${name}-${i}`} className="shadow-md border border-slate-200 dark:border-slate-700">
                <ScaledSheet scale={PREVIEW_SCALE} template={template} content={contentFor(name, template)} />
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
              <CertificateSheet key={`${name}-${i}`} template={template} {...contentFor(name, template)} />
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
