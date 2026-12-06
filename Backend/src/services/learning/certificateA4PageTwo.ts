/**
 * Page 2 of the A4 CDC certificate - the "supplement" page, following the order of the Europass Certificate
 * Supplement / Youthpass learning-outcomes page: 1 course details, 2 competences developed, 3 modules completed,
 * 4 assessment, 5 issuing body and status of the certificate. Sections 4-5 are anchored above the footer; the lists
 * fill the space in between and wrap into two columns (or "and N more") so the certificate always stays two pages.
 * Exports: pageTwo. Page 1, the seal and the PDF assembly: certificateA4Service.ts; shared pieces: certificateA4Kit.ts.
 */
import type { PDFImage } from 'pdf-lib';
import { C, COPY, Canvas, MARGIN, PAGE_H, PAGE_W, band, formatDate, langsOf, type CertificateA4Data, type CertificateLang, type Copy } from './certificateA4Kit';

const CONTENT_W = PAGE_W - MARGIN * 2;

function heading(canvas: Canvas, locale: string, no: number, text: string, y: number): number {
  canvas.page.drawRectangle({ x: MARGIN, y: y - 3, width: 15, height: 13, color: C.violet });
  canvas.text(String(no), MARGIN + 7.5, y, 8, { bold: true, align: 'center', color: C.white });
  canvas.line(text.toLocaleUpperCase(locale), MARGIN + 22, y, CONTENT_W - 22, 8, 6.5, { bold: true, color: C.violet, spacing: 0.6 });
  canvas.page.drawRectangle({ x: MARGIN, y: y - 7, width: CONTENT_W, height: 0.8, color: C.line });
  return y - 22;
}

function headingText(lang: CertificateLang, pick: (c: Copy) => string): string {
  return lang === 'both' ? `${pick(COPY.ka)} / ${pick(COPY.en)}` : pick(COPY[lang]);
}

function volume(copy: Copy, seconds?: number): string | null {
  if (!seconds || seconds <= 0) return null;
  if (seconds < 3600) return copy.videoMinutes(String(Math.max(1, Math.round(seconds / 60))));
  const hours = Math.round((seconds / 3600) * 2) / 2; // to the half hour, so 10 minutes of video never reads as "1 h"
  return copy.videoHours(hours.toLocaleString(copy.locale));
}

function facts(data: CertificateA4Data, copy: Copy): Array<[string, string]> {
  const rows: Array<[string, string]> = [];
  if (data.format) rows.push([copy.format, copy.formats[data.format]]);
  const vol = volume(copy, data.totalSeconds);
  if (vol) rows.push([copy.volume, vol]);
  if (data.modules?.length) rows.push([copy.modules, String(data.modules.length)]);
  if (data.lessonCount) rows.push([copy.lessons, String(data.lessonCount)]);
  if (data.courseLanguage) rows.push([copy.language, copy.languages[data.courseLanguage]]);
  const period = data.startDate
    ? `${formatDate(data.startDate, copy.locale)} – ${formatDate(data.issueDate, copy.locale)}`
    : formatDate(data.issueDate, copy.locale);
  rows.push([copy.period, period]);
  return rows;
}

function assessmentLine(data: CertificateA4Data, copy: Copy): string | null {
  const a = data.assessment;
  if (!a) return null;
  if (a.kind === 'EXAM') return copy.examPassed(String(Math.round(a.score)), String(a.passingScore), formatDate(a.date, copy.locale));
  return a.kind === 'LIVE_COMPLETION' ? copy.liveCompletion : copy.courseCompletion;
}

export function pageTwo(canvas: Canvas, logo: PDFImage, data: CertificateA4Data, lang: CertificateLang, footerTop: number): void {
  const { page } = canvas;
  const langs = langsOf(lang);
  const both = lang === 'both';
  const locale = COPY[langs[0]].locale; // for upper-casing (Turkish/Azerbaijani dotted i)

  band(page, 92);
  const logoH = 80;
  page.drawImage(logo, { x: MARGIN - 10, y: PAGE_H - 92 + 6, width: (logo.width / logo.height) * logoH, height: logoH });
  let ty = PAGE_H - 36;
  for (const code of langs) {
    const x = MARGIN + 110;
    const primary = code === langs[0];
    canvas.line(COPY[code].p2Title, x, ty, PAGE_W - x - MARGIN, primary ? 13 : 10, 8, { bold: primary, color: primary ? C.white : C.bandText });
    ty -= 18;
  }

  // Holder and course
  let y = PAGE_H - 92 - 36;
  const name = lang === 'ka' || lang === 'both' ? data.studentName : data.studentNameEn?.trim() || data.studentName;
  canvas.line(both && data.studentNameEn?.trim() ? `${name} / ${data.studentNameEn.trim()}` : name, MARGIN, y, CONTENT_W, 15, 10, { bold: true });
  y -= 16;
  const titleEn = data.courseTitleEn?.trim() || null;
  const title = lang === 'ka' || lang === 'both' ? data.courseTitle : titleEn || data.courseTitle; // other languages: English title, else the original
  for (const l of canvas.wrap(title, CONTENT_W, 11, 2, true)) { canvas.text(l, MARGIN, y, 11, { bold: true, color: C.violet }); y -= 14; }
  if (both && titleEn && titleEn !== data.courseTitle) { canvas.line(titleEn, MARGIN, y, CONTENT_W, 9, 7, { color: C.slate }); y -= 13; }
  y -= 10;

  // 1. Course details: a two-column grid of soft cards
  let sectionNo = 0;
  y = heading(canvas, locale, ++sectionNo, headingText(lang, (c) => c.details), y);
  const rows = facts(data, COPY[langs[0]]);
  const rowsEn = both ? facts(data, COPY.en) : null;
  const colW = CONTENT_W / 2;
  const rowH = both ? 38 : 30;
  rows.forEach((row, i) => {
    const x = MARGIN + (i % 2) * colW;
    const rowY = y - Math.floor(i / 2) * rowH;
    page.drawRectangle({ x, y: rowY - (both ? 26 : 18), width: colW - 8, height: both ? 35 : 27, color: C.soft });
    canvas.line(row[0].toLocaleUpperCase(locale), x + 8, rowY, colW - 24, 6.8, 5.5, { bold: true, color: C.violet, spacing: 0.4 });
    canvas.line(row[1], x + 8, rowY - 11, colW - 24, 9.5, 7, { bold: true });
    if (rowsEn) canvas.line(`${rowsEn[i][0]}: ${rowsEn[i][1]}`, x + 8, rowY - 22, colW - 24, 7, 5.5, { color: C.slate });
  });
  y -= Math.ceil(rows.length / 2) * rowH + 8;

  // 4-5. Assessment and issuer, laid out bottom-up from the footer so the lists above know how much room they have
  const textSize = both ? 7.3 : 8.3;
  const issuerLines = langs.flatMap((code) => canvas.wrap(COPY[code].issuerText, CONTENT_W, textSize, 3));
  const assessLines = langs.map((code) => assessmentLine(data, COPY[code])).filter((l): l is string => Boolean(l));
  const lineH = textSize + 3.5;
  const issuerH = 22 + issuerLines.length * lineH;
  const assessH = assessLines.length ? 22 + assessLines.length * lineH + 8 : 0;
  const listsBottom = footerTop + 14 + issuerH + assessH;

  // 2-3. Competences developed and modules completed
  const skills = (data.skills ?? []).map((s) => s.trim()).filter(Boolean);
  const modules = (data.modules ?? []).filter((m) => m.title?.trim());
  const list = (items: Array<{ main: string; sub?: string | null }>, numbered: boolean, reserveBelow: number) => {
    const rowStep = both && items.some((it) => it.sub) ? 21 : 14;
    // 24pt stays free under the rows for the "and N more" line and the gap to the next section
    const rowsPerColumn = Math.max(1, Math.floor((y - listsBottom - reserveBelow - 24) / rowStep));
    const columns = items.length > rowsPerColumn ? 2 : 1;
    const visible = Math.min(items.length, rowsPerColumn * columns);
    const shown = visible < items.length ? visible - 1 : visible; // keep a row for "and N more"
    const perColumn = Math.max(1, Math.ceil(shown / columns));
    const width = CONTENT_W / columns - 16;
    for (let i = 0; i < shown; i += 1) {
      const x = MARGIN + Math.floor(i / perColumn) * (CONTENT_W / columns);
      const rowY = y - (i % perColumn) * rowStep;
      if (numbered) canvas.text(`${i + 1}.`, x, rowY, 8.5, { bold: true, color: C.cyan });
      else page.drawCircle({ x: x + 3, y: rowY + 3, size: 2.2, color: C.cyan });
      canvas.line(items[i].main, x + (numbered ? 16 : 12), rowY, width - 12, 9, 6.5);
      if (both && items[i].sub) canvas.line(items[i].sub!, x + (numbered ? 16 : 12), rowY - 9, width - 12, 7, 5.5, { color: C.slate });
    }
    y -= perColumn * rowStep;
    if (shown < items.length) { canvas.text(COPY[langs[0]].more(items.length - shown), MARGIN + 12, y, 8, { color: C.slate }); y -= 14; }
    y -= 10;
  };

  if (skills.length) {
    y = heading(canvas, locale, ++sectionNo, headingText(lang, (c) => c.skills), y);
    for (const code of langs) {
      canvas.line(COPY[code].skillsIntro, MARGIN, y, CONTENT_W, both && code === 'en' ? 7.5 : 8.5, 6, { color: code === langs[0] ? C.ink : C.slate });
      y -= both && code === 'ka' ? 11 : 15;
    }
    if (both) y -= 4;
    // When modules follow, leave them what they need (heading + two columns of rows), but at most half the room and
    // never less than three rows, so two long lists share the page instead of the first one taking it all.
    const moduleStep = both ? 21 : 14;
    const modulesNeed = modules.length ? 22 + Math.ceil(modules.length / 2) * moduleStep + 24 : 0;
    const reserve = modules.length ? Math.max(22 + 3 * moduleStep + 24, Math.min(modulesNeed, (y - listsBottom) / 2)) : 0;
    list(skills.map((main) => ({ main })), false, reserve);
  }
  if (modules.length) {
    y = heading(canvas, locale, ++sectionNo, headingText(lang, (c) => c.moduleList), y);
    list(modules.map((m) => {
      const ka = m.title.trim();
      const en = m.titleEn?.trim() || null;
      if (lang !== 'ka' && lang !== 'both') return { main: en || ka };
      return { main: ka, sub: en && en !== ka ? en : null };
    }), true, 0);
  }

  // 4. Assessment, 5. issuing body (bottom-up positions computed above)
  // With no lists to show (e.g. a live training) the two blocks follow the details instead of hugging the footer.
  let by = skills.length || modules.length ? footerTop + 14 + issuerH + assessH : y;
  if (assessLines.length) {
    by = heading(canvas, locale, ++sectionNo, headingText(lang, (c) => c.assessment), by);
    assessLines.forEach((l, i) => { canvas.line(l, MARGIN, by, CONTENT_W, textSize + 0.7, 6, { bold: i === 0, color: i === 0 ? C.ink : C.slate }); by -= lineH; });
    by -= 8;
  }
  by = heading(canvas, locale, ++sectionNo, headingText(lang, (c) => c.issuer), by);
  const kaCount = both ? canvas.wrap(COPY.ka.issuerText, CONTENT_W, textSize, 3).length : issuerLines.length;
  issuerLines.forEach((l, i) => { canvas.text(l, MARGIN, by, textSize, { color: i < kaCount ? C.ink : C.slate }); by -= lineH; });
}
