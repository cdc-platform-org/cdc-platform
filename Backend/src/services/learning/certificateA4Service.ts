/**
 * Service (courses, live trainings & certificates): the 2-page A4 certificate (European "Youthpass" structure).
 * Exports: CertificateLang, CertificateA4Data, CERT_SIGNER, parseCertificateLang, generateCertificateA4Pdf.
 *
 * Page 1 - the official certificate: CDC brand band with the logo, a short description of the platform, the person's
 *   name, the course, the dates, "About the course", an electronic-signature block, the unique certificate ID, the
 *   verification link and a QR code.
 * Page 2 - the course details and the verified competences: format, hours / modules, teaching language, the skills and
 *   the full list of modules passed, again with the ID and QR code.
 * Language (chosen by the person, no extra AI cost: every text is a fixed phrase or data already stored on the course):
 *   'ka' Georgian only, 'en' English only, 'both' Georgian with English beneath. The older landscape certificate stays in
 *   certificateService.ts (generateCertificatePdf).
 * Drawing is pure pdf-lib: vector shapes plus one embedded logo image (public/templates/cdc-certificate-logo.png, cut from the
 * repo's CDC logo with soft edges so it melts into the navy band) and the QR code.
 */
import { PDFDocument, PDFFont, PDFImage, PDFPage, StandardFonts, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import QRCode from 'qrcode';
import fs from 'fs';
import path from 'path';
import {
  GEORGIAN_FONT_BOLD_PATH, GEORGIAN_FONT_REGULAR_PATH, getVerificationUrl, splitScriptRuns, widthOfMixedText, drawMixedScriptText,
  type MixedFontPair, type ScriptRun,
} from './certificateService';

export type CertificateLang = 'ka' | 'en' | 'both';

export function parseCertificateLang(raw: unknown): CertificateLang {
  return raw === 'ka' || raw === 'en' ? raw : 'both';
}

/** The signatory printed on the certificate (owner decision 2026-11-29). */
export const CERT_SIGNER = {
  ka: { name: 'ია თავდიშვილი', role: 'დირექტორი, ციფრული კარიერის ცენტრი (CDC)' },
  en: { name: 'Ia Tavdishvili', role: 'Director, Center of Digital Careers (CDC)' },
} as const;

export interface CertificateA4Data {
  studentName: string;
  studentNameEn?: string | null;
  courseTitle: string;
  courseTitleEn?: string | null;
  description?: string | null;
  descriptionEn?: string | null;
  /** The skills the course teaches (Course.skillsTaught). */
  skills?: string[];
  /** Modules (sections) in order, with their English titles when set. */
  modules?: Array<{ title: string; titleEn?: string | null }>;
  lessonCount?: number;
  totalSeconds?: number;
  courseLanguage?: 'GEORGIAN' | 'ENGLISH' | 'BOTH' | null;
  startDate?: Date | null;
  issueDate: Date;
  verificationCode: string;
}

const LOGO_PATH = path.join(__dirname, '..', '..', '..', 'public', 'templates', 'cdc-certificate-logo.png');

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 48;

const C = {
  navy: rgb(23 / 255, 14 / 255, 70 / 255), // the logo's own background, so its soft edges disappear into the band
  ink: rgb(0.07, 0.09, 0.16),
  slate: rgb(0.38, 0.42, 0.5),
  violet: rgb(0.43, 0.16, 0.85),
  cyan: rgb(0.02, 0.71, 0.83),
  line: rgb(0.86, 0.88, 0.92),
  soft: rgb(0.96, 0.95, 1),
  white: rgb(1, 1, 1),
};

type Copy = {
  certificate: string; certifies: string; completed: string; about: string; platform: string; started: string; finished: string;
  signedOn: string; certId: string; verify: string; scan: string; page: string;
  p2Title: string; format: string; formatValue: string; duration: string; modules: string; lessons: string; language: string;
  skills: string; moduleList: string; hours: (h: string) => string; more: (n: number) => string; none: string;
  languages: Record<'GEORGIAN' | 'ENGLISH' | 'BOTH', string>; locale: string;
};

const COPY: Record<'ka' | 'en', Copy> = {
  ka: {
    certificate: 'სერტიფიკატი', certifies: 'ამით დასტურდება, რომ', completed: 'წარმატებით დაასრულა კურსი', about: 'კურსის შესახებ',
    platform: 'ციფრული კარიერის ცენტრი (CDC) არის ქართული ონლაინ პლატფორმა პრაქტიკული ციფრული უნარებისა და AI ინსტრუმენტებისთვის.',
    started: 'კურსის დაწყება', finished: 'დასრულება', signedOn: 'ელექტრონულად ხელმოწერილია', certId: 'სერტიფიკატის ID', verify: 'გადამოწმება',
    scan: 'დაასკანერე გადასამოწმებლად', page: 'გვერდი',
    p2Title: 'კურსის დეტალები და დადასტურებული კომპეტენციები', format: 'ფორმატი', formatValue: 'ონლაინ კურსი, საკუთარი ტემპით', duration: 'ხანგრძლივობა',
    modules: 'მოდულები', lessons: 'გაკვეთილები', language: 'სწავლების ენა', skills: 'დადასტურებული უნარები', moduleList: 'გავლილი მოდულები',
    hours: (h) => `${h} საათი`, more: (n) => `და კიდევ ${n}`, none: '—',
    languages: { GEORGIAN: 'ქართული', ENGLISH: 'ინგლისური', BOTH: 'ქართული და ინგლისური' }, locale: 'ka-GE',
  },
  en: {
    certificate: 'Certificate of Completion', certifies: 'This is to certify that', completed: 'has successfully completed the course', about: 'About the course',
    platform: 'The Center of Digital Careers (CDC) is a Georgian online platform for practical digital skills and AI tools.',
    started: 'Course started', finished: 'Completed', signedOn: 'Electronically signed on', certId: 'Certificate ID', verify: 'Verify',
    scan: 'Scan to verify', page: 'Page',
    p2Title: 'Course details and verified competences', format: 'Format', formatValue: 'Online course, self-paced', duration: 'Duration',
    modules: 'Modules', lessons: 'Lessons', language: 'Language of instruction', skills: 'Verified skills', moduleList: 'Modules passed',
    hours: (h) => `${h} hours`, more: (n) => `and ${n} more`, none: '—',
    languages: { GEORGIAN: 'Georgian', ENGLISH: 'English', BOTH: 'Georgian and English' }, locale: 'en-GB',
  },
};

interface Fonts { bold: MixedFontPair; regular: MixedFontPair; italic: PDFFont }

function formatDate(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Tbilisi' }).format(date);
}

const langsOf = (lang: CertificateLang): Array<'ka' | 'en'> => (lang === 'both' ? ['ka', 'en'] : [lang]);

class Canvas {
  constructor(readonly page: PDFPage, readonly fonts: Fonts) {}

  width(text: string, size: number, bold = false, spacing = 0): number {
    return widthOfMixedText(splitScriptRuns(text), size, bold ? this.fonts.bold : this.fonts.regular, spacing);
  }

  /** Draws text starting at x (left) or centred on x; returns the width drawn. */
  text(text: string, x: number, y: number, size: number, opts: { bold?: boolean; color?: ReturnType<typeof rgb>; align?: 'left' | 'center' | 'right'; spacing?: number } = {}): number {
    const w = this.width(text, size, opts.bold, opts.spacing ?? 0);
    const centerX = opts.align === 'center' ? x : opts.align === 'right' ? x - w / 2 : x + w / 2;
    const runs: ScriptRun[] = splitScriptRuns(text);
    drawMixedScriptText(this.page, runs, { centerX, y, size, color: opts.color ?? C.ink, fonts: opts.bold ? this.fonts.bold : this.fonts.regular, letterSpacing: opts.spacing ?? 0 });
    return w;
  }

  /** Largest size (down to `min`) at which the text fits `maxWidth`. */
  fit(text: string, maxWidth: number, start: number, min: number, bold = false, spacing = 0): number {
    let size = start;
    while (size > min && this.width(text, size, bold, spacing) > maxWidth) size -= 0.5;
    return size;
  }

  /** Word-wraps to at most `maxLines` lines (the last one ends with "..." when cut). */
  wrap(text: string, maxWidth: number, size: number, maxLines: number, bold = false): string[] {
    const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    const lines: string[] = [];
    let current = '';
    for (let i = 0; i < words.length; i += 1) {
      const next = current ? `${current} ${words[i]}` : words[i];
      if (this.width(next, size, bold) <= maxWidth || !current) { current = next; continue; }
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines) { current = ''; break; }
    }
    if (current && lines.length < maxLines) lines.push(current);
    const truncated = words.length > 0 && lines.join(' ').split(' ').length < words.length;
    if (truncated && lines.length) {
      let last = lines[lines.length - 1];
      while (last.length > 1 && this.width(`${last}...`, size, bold) > maxWidth) last = last.slice(0, -1).trimEnd();
      lines[lines.length - 1] = `${last}...`;
    }
    return lines;
  }
}

async function loadFonts(doc: PDFDocument): Promise<Fonts> {
  doc.registerFontkit(fontkit);
  const latinBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const latinRegular = await doc.embedFont(StandardFonts.Helvetica);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);
  const georgianBold = await doc.embedFont(fs.readFileSync(GEORGIAN_FONT_BOLD_PATH), { subset: true });
  const georgianRegular = await doc.embedFont(fs.readFileSync(GEORGIAN_FONT_REGULAR_PATH), { subset: true });
  return { bold: { georgian: georgianBold, latin: latinBold }, regular: { georgian: georgianRegular, latin: latinRegular }, italic };
}

function band(page: PDFPage, height: number): void {
  page.drawRectangle({ x: 0, y: PAGE_H - height, width: PAGE_W, height, color: C.navy });
  page.drawRectangle({ x: 0, y: PAGE_H - height - 4, width: PAGE_W / 2, height: 4, color: C.violet });
  page.drawRectangle({ x: PAGE_W / 2, y: PAGE_H - height - 4, width: PAGE_W / 2, height: 4, color: C.cyan });
}

async function drawFooter(doc: PDFDocument, canvas: Canvas, data: CertificateA4Data, lang: CertificateLang, pageNo: number, qrSize: number): Promise<void> {
  const { page } = canvas;
  const url = getVerificationUrl(data.verificationCode);
  const qr = await doc.embedPng(await QRCode.toBuffer(url, { margin: 1, width: 512, errorCorrectionLevel: 'M' }));
  const qrX = PAGE_W - MARGIN - qrSize;
  const top = 44 + qrSize;
  page.drawRectangle({ x: qrX - 5, y: 44 - 5, width: qrSize + 10, height: qrSize + 10, color: C.white, borderColor: C.line, borderWidth: 1 });
  page.drawImage(qr, { x: qrX, y: 44, width: qrSize, height: qrSize });
  // ID, link and the "scan" hint, one block per language
  let y = top - 12;
  for (const code of langsOf(lang)) {
    const copy = COPY[code];
    canvas.text(`${copy.certId}: ${data.verificationCode}`, MARGIN, y, 9, { bold: true });
    y -= 13;
    canvas.text(`${copy.verify}: ${url}`, MARGIN, y, 8, { color: C.slate });
    y -= 13;
    canvas.text(copy.scan, MARGIN, y, 7.5, { color: C.slate });
    y -= 17;
  }
  page.drawRectangle({ x: 0, y: 0, width: PAGE_W / 2, height: 5, color: C.violet });
  page.drawRectangle({ x: PAGE_W / 2, y: 0, width: PAGE_W / 2, height: 5, color: C.cyan });
  canvas.text(`cdc.org.ge  ·  ${COPY.en.page} ${pageNo} / 2`, qrX + qrSize / 2, 20, 7.5, { align: 'center', color: C.slate });
}

function drawSealAndSignature(canvas: Canvas, data: CertificateA4Data, lang: CertificateLang, top: number): void {
  const { page } = canvas;
  const boxW = PAGE_W - MARGIN * 2;
  const boxH = lang === 'both' ? 92 : 72;
  const y0 = top - boxH;
  page.drawRectangle({ x: MARGIN, y: y0, width: boxW, height: boxH, color: C.soft, borderColor: C.violet, borderWidth: 1 });
  // electronic-seal icon: a ring with a check mark
  const cx = MARGIN + 38;
  const cy = y0 + boxH / 2;
  page.drawCircle({ x: cx, y: cy, size: 22, borderColor: C.violet, borderWidth: 2, color: C.white });
  page.drawLine({ start: { x: cx - 10, y: cy }, end: { x: cx - 3, y: cy - 8 }, thickness: 2.4, color: C.cyan });
  page.drawLine({ start: { x: cx - 3, y: cy - 8 }, end: { x: cx + 11, y: cy + 9 }, thickness: 2.4, color: C.cyan });
  let y = y0 + boxH - 20;
  for (const code of langsOf(lang)) {
    const copy = COPY[code];
    const signer = CERT_SIGNER[code];
    const stamp = `${copy.signedOn} ${formatDate(data.issueDate, copy.locale)}`;
    canvas.text(stamp, MARGIN + 74, y, 8.5, { color: C.slate });
    canvas.text(signer.name, MARGIN + 74, y - 17, 15, { bold: true, color: C.violet });
    canvas.text(signer.role, MARGIN + 74, y - 31, 8.5, { color: C.ink });
    y -= lang === 'both' ? 0 : 0;
    if (lang === 'both') break; // both languages: the Georgian name block, the English role line follows below
  }
  if (lang === 'both') {
    canvas.text(`${CERT_SIGNER.en.name}  -  ${CERT_SIGNER.en.role}`, MARGIN + 74, y0 + 10, 8, { color: C.slate });
  }
}

function pageOne(doc: PDFDocument, canvas: Canvas, logo: PDFImage, data: CertificateA4Data, lang: CertificateLang): void {
  const { page } = canvas;
  const langs = langsOf(lang);
  const both = lang === 'both';
  const bandH = 132;
  band(page, bandH);
  const logoH = bandH - 14;
  const logoW = (logo.width / logo.height) * logoH;
  page.drawImage(logo, { x: (PAGE_W - logoW) / 2, y: PAGE_H - bandH + 7, width: logoW, height: logoH });

  const cx = PAGE_W / 2;
  const inner = PAGE_W - MARGIN * 2 - 20;
  let y = PAGE_H - bandH - 24;

  // What CDC is: one short sentence per language right under the brand band
  for (const code of langs) {
    const lines = canvas.wrap(COPY[code].platform, inner + 20, 7.6, 2);
    for (const l of lines) { canvas.text(l, cx, y, 7.6, { align: 'center', color: C.slate }); y -= 10; }
  }
  y -= both ? 16 : 26;

  // Title
  for (const code of langs) {
    const copy = COPY[code];
    const primary = code === langs[0];
    const label = code === 'en' ? copy.certificate.toUpperCase() : copy.certificate;
    const size = canvas.fit(label, inner, primary ? (both ? 26 : 30) : 14, 12, primary, code === 'en' ? 2 : 0);
    canvas.text(label, cx, y, size, { bold: primary, align: 'center', color: primary ? C.violet : C.slate, spacing: code === 'en' ? 2 : 0 });
    y -= primary && both ? 22 : 26;
  }
  y -= both ? 4 : 10;

  // The person
  const nameKa = data.studentName;
  const nameEn = data.studentNameEn?.trim() || null;
  const nameLines: Array<{ text: string; size: number; bold: boolean; color: ReturnType<typeof rgb> }> = [];
  if (lang === 'ka') nameLines.push({ text: nameKa, size: 30, bold: true, color: C.ink });
  else if (lang === 'en') nameLines.push({ text: nameEn ?? nameKa, size: 30, bold: true, color: C.ink });
  else {
    nameLines.push({ text: nameKa, size: 26, bold: true, color: C.ink });
    if (nameEn) nameLines.push({ text: nameEn, size: 17, bold: false, color: C.slate });
  }
  canvas.text(COPY[langs[0]].certifies, cx, y, 10, { align: 'center', color: C.slate });
  y -= both ? 28 : 34;
  for (const line of nameLines) {
    const size = canvas.fit(line.text, inner, line.size, 14, line.bold);
    canvas.text(line.text, cx, y, size, { bold: line.bold, align: 'center', color: line.color });
    y -= size + 5;
  }
  page.drawRectangle({ x: cx - 40, y: y + 1, width: 80, height: 2, color: C.cyan });
  y -= both ? 18 : 26;

  // The course
  canvas.text(COPY[langs[0]].completed, cx, y, 10, { align: 'center', color: C.slate });
  y -= 13;
  if (both) { canvas.text(COPY.en.completed, cx, y, 8.5, { align: 'center', color: C.slate }); y -= 14; }
  y -= both ? 8 : 16;
  const titles: string[] = lang === 'en' ? [data.courseTitleEn?.trim() || data.courseTitle] : lang === 'ka' ? [data.courseTitle] : [data.courseTitle, ...(data.courseTitleEn?.trim() ? [data.courseTitleEn.trim()] : [])];
  titles.forEach((title, i) => {
    const primary = i === 0;
    const start = primary ? (both ? 19 : 22) : 13;
    const size = canvas.fit(title, inner * 1.7, start, 11, primary);
    const lines = canvas.wrap(title, inner, size, 2, primary);
    for (const l of lines) {
      canvas.text(l, cx, y, Math.min(size, canvas.fit(l, inner, size, 9, primary)), { bold: primary, align: 'center', color: primary ? C.violet : C.slate });
      y -= size + 5;
    }
  });
  y -= both ? 6 : 12;

  // Dates
  langs.forEach((code, i) => {
    const copy = COPY[code];
    const parts: string[] = [];
    if (data.startDate) parts.push(`${copy.started}: ${formatDate(data.startDate, copy.locale)}`);
    parts.push(`${copy.finished}: ${formatDate(data.issueDate, copy.locale)}`);
    canvas.text(parts.join('   |   '), cx, y, i === 0 ? 9.5 : 8.5, { align: 'center', color: i === 0 ? C.ink : C.slate });
    y -= 13;
  });
  y -= 8;

  // About the course
  const boxLeft = MARGIN;
  const boxW = PAGE_W - MARGIN * 2;
  const blocks: Array<{ heading: string; lines: string[]; size: number }> = [];
  for (const code of langs) {
    const raw = (code === 'en' ? data.descriptionEn?.trim() || data.description : data.description?.trim() || data.descriptionEn)?.trim() ?? '';
    const size = both ? 8 : 9.5;
    blocks.push({ heading: COPY[code].about, lines: raw ? canvas.wrap(raw, boxW - 28, size, both ? 2 : 5) : [], size });
  }
  const content = blocks.reduce((h, b) => h + 14 + b.lines.length * (b.size + 4) + 6, 0);
  const boxH = Math.max(40, content + 8);
  page.drawRectangle({ x: boxLeft, y: y - boxH, width: boxW, height: boxH, color: C.white, borderColor: C.line, borderWidth: 1 });
  page.drawRectangle({ x: boxLeft, y: y - boxH, width: 3, height: boxH, color: C.cyan });
  let by = y - 15;
  for (const b of blocks) {
    canvas.text(b.heading.toUpperCase(), boxLeft + 14, by, 7.5, { bold: true, color: C.violet, spacing: 0.8 });
    by -= 13;
    for (const line of b.lines) { canvas.text(line, boxLeft + 14, by, b.size, { color: C.ink }); by -= b.size + 4; }
    by -= 6;
  }

  // The electronic signature sits just above the footer (ID, link, QR)
  drawSealAndSignature(canvas, data, lang, both ? 252 : 236);
}

function pageTwo(canvas: Canvas, logo: PDFImage, data: CertificateA4Data, lang: CertificateLang): void {
  const { page } = canvas;
  const langs = langsOf(lang);
  band(page, 92);
  const logoH = 80;
  page.drawImage(logo, { x: MARGIN - 10, y: PAGE_H - 92 + 6, width: (logo.width / logo.height) * logoH, height: logoH });
  let ty = PAGE_H - 36;
  for (const code of langs) {
    const text = COPY[code].p2Title;
    const x = MARGIN + 110;
    const size = canvas.fit(text, PAGE_W - x - MARGIN, code === langs[0] ? 13 : 10, 8, code === langs[0]);
    canvas.text(text, x, ty, size, { bold: code === langs[0], color: code === langs[0] ? C.white : rgb(0.78, 0.85, 1) });
    ty -= 18;
  }

  let y = PAGE_H - 92 - 38;
  // Who and which course
  canvas.text(lang === 'en' ? data.studentNameEn?.trim() || data.studentName : data.studentName, MARGIN, y, 15, { bold: true });
  y -= 16;
  const title = lang === 'en' ? data.courseTitleEn?.trim() || data.courseTitle : data.courseTitle;
  for (const l of canvas.wrap(title, PAGE_W - MARGIN * 2, 11, 2, true)) { canvas.text(l, MARGIN, y, 11, { bold: true, color: C.violet }); y -= 14; }
  y -= 8;

  // Facts grid
  const totalHours = data.totalSeconds && data.totalSeconds > 0 ? Math.max(1, Math.round(data.totalSeconds / 3600)) : null;
  const langCode = data.courseLanguage ?? 'GEORGIAN';
  const facts = (code: 'ka' | 'en'): Array<[string, string]> => {
    const copy = COPY[code];
    const rows: Array<[string, string]> = [[copy.format, copy.formatValue]];
    if (totalHours) rows.push([copy.duration, copy.hours(String(totalHours))]);
    if (data.modules?.length) rows.push([copy.modules, String(data.modules.length)]);
    if (data.lessonCount) rows.push([copy.lessons, String(data.lessonCount)]);
    rows.push([copy.language, copy.languages[langCode]]);
    return rows;
  };
  const colW = (PAGE_W - MARGIN * 2) / 2;
  const rows = facts(langs[0]);
  const rowsEn = lang === 'both' ? facts('en') : null;
  const gridTop = y;
  rows.forEach((row, i) => {
    const col = i % 2;
    const x = MARGIN + col * colW;
    const rowY = gridTop - Math.floor(i / 2) * (lang === 'both' ? 40 : 30);
    page.drawRectangle({ x: x, y: rowY - (lang === 'both' ? 28 : 18), width: colW - 8, height: lang === 'both' ? 36 : 26, color: C.soft });
    canvas.text(row[0].toUpperCase(), x + 8, rowY, 6.8, { bold: true, color: C.violet, spacing: 0.5 });
    canvas.text(row[1], x + 8, rowY - 12, 9.5, { bold: true });
    if (rowsEn) canvas.text(`${rowsEn[i][0]}: ${rowsEn[i][1]}`, x + 8, rowY - 24, 7.2, { color: C.slate });
  });
  y = gridTop - Math.ceil(rows.length / 2) * (lang === 'both' ? 40 : 30) - 14;

  // Skills and modules
  const bottomLimit = 44 + 92 + 20;
  const skills = (data.skills ?? []).filter(Boolean);
  const modules = (data.modules ?? []).map((m) => (lang === 'en' ? m.titleEn?.trim() || m.title : m.title)).filter(Boolean);
  const list = (heading: string, items: string[], numbered: boolean) => {
    canvas.text(heading.toUpperCase(), MARGIN, y, 8, { bold: true, color: C.violet, spacing: 0.8 });
    page.drawRectangle({ x: MARGIN, y: y - 5, width: PAGE_W - MARGIN * 2, height: 0.8, color: C.line });
    y -= 20;
    const rowsPerColumn = Math.max(1, Math.floor((y - bottomLimit - (numbered ? 0 : 60)) / 15));
    const columns = items.length > rowsPerColumn ? 2 : 1;
    const perColumn = Math.ceil(Math.min(items.length, rowsPerColumn * columns) / columns);
    const visible = Math.min(items.length, rowsPerColumn * columns);
    const width = (PAGE_W - MARGIN * 2) / columns - 14;
    for (let i = 0; i < visible; i += 1) {
      const col = Math.floor(i / perColumn);
      const x = MARGIN + col * ((PAGE_W - MARGIN * 2) / columns);
      const rowY = y - (i % perColumn) * 15;
      if (numbered) canvas.text(`${i + 1}.`, x, rowY, 8.5, { bold: true, color: C.cyan });
      else page.drawCircle({ x: x + 3, y: rowY + 3, size: 2.4, color: C.cyan });
      const text = items[i];
      canvas.text(text, x + (numbered ? 16 : 12), rowY, canvas.fit(text, width - 14, 9, 7, false), { color: C.ink });
    }
    y -= perColumn * 15;
    if (items.length > visible) { canvas.text(COPY[langs[0]].more(items.length - visible), MARGIN, y, 8, { color: C.slate }); y -= 14; }
    y -= 14;
  };
  if (skills.length) list(COPY[langs[0]].skills + (lang === 'both' ? ` / ${COPY.en.skills}` : ''), lang === 'en' ? skills : skills, false);
  if (modules.length) list(COPY[langs[0]].moduleList + (lang === 'both' ? ` / ${COPY.en.moduleList}` : ''), modules, true);
  if (!skills.length && !modules.length) canvas.text(COPY[langs[0]].none, MARGIN, y, 10, { color: C.slate });
}

export async function generateCertificateA4Pdf(data: CertificateA4Data, lang: CertificateLang = 'both'): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle(`CDC Certificate ${data.verificationCode}`);
  doc.setAuthor('Center of Digital Careers (CDC)');
  doc.setSubject(data.courseTitle);
  const fonts = await loadFonts(doc);
  const logo = await doc.embedPng(fs.readFileSync(LOGO_PATH));

  const first = doc.addPage([PAGE_W, PAGE_H]);
  const c1 = new Canvas(first, fonts);
  pageOne(doc, c1, logo, data, lang);
  await drawFooter(doc, c1, data, lang, 1, 84);

  const second = doc.addPage([PAGE_W, PAGE_H]);
  const c2 = new Canvas(second, fonts);
  pageTwo(c2, logo, data, lang);
  await drawFooter(doc, c2, data, lang, 2, 70);

  return Buffer.from(await doc.save());
}
