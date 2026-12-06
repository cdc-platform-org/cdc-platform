/**
 * Service (courses, live trainings & certificates): the 2-page A4 CDC certificate, laid out along the structure of
 * European recognition documents (Youthpass, Europass Certificate Supplement) without claiming to be one of them.
 * Exports: CertificateLang, CertificateA4Data, CERT_SIGNER, parseCertificateLang, generateCertificateA4Pdf.
 *
 * Page 1 - the certificate: CDC brand band with the logo, what CDC is, the person's name, the course, the dates,
 *   "About the course", the signature block (CDC seal, the director's electronic signature, the instructor), the
 *   unique certificate ID, the verification link and a QR code.
 * Page 2 (certificateA4PageTwo.ts) - course details, competences developed, modules completed, assessment and the
 *   issuing body / status of the certificate, again with the ID and QR code.
 * Shared wording, palette, canvas and footer: certificateA4Kit.ts. The older landscape certificate stays in
 * certificateService.ts (generateCertificatePdf), which also owns the Georgian/Latin mixed-script text helpers.
 * Language (chosen by the person, no AI cost): 'ka' Georgian only, 'en' English only. 'both' (Georgian with English beneath) is
 * still drawn by the layout code but no route or UI asks for it any more: certificates are single-language.
 * The logo is public/templates/cdc-certificate-logo.png, cut from the repo's CDC logo with soft edges so it melts into
 * the navy band.
 */
import { PDFDocument, PDFImage, degrees } from 'pdf-lib';
import fs from 'fs';
import path from 'path';
import { C, CERT_LANGS, COPY, Canvas, MARGIN, PAGE_H, PAGE_W, band, drawFooter, formatDate, langsOf, loadFonts, type CertificateA4Data, type CertificateLang } from './certificateA4Kit';
import { pageTwo } from './certificateA4PageTwo';
import { transliterateGeorgian } from '../../utils/georgianTransliteration';

export type { CertificateA4Data, CertificateLang, CertificateAssessment } from './certificateA4Kit';

/** Certificates are single-language, in any of the platform's 9 languages; anything else (incl. the retired 'both') is Georgian. */
export function parseCertificateLang(raw: unknown): CertificateLang {
  return CERT_LANGS.find((code) => code === raw) ?? 'ka';
}

/** The signatory printed on the certificate (owner decision 2026-11-29). */
export const CERT_SIGNER = {
  ka: { name: 'ია თავდიშვილი', role: COPY.ka.signerRole },
  en: { name: 'Ia Tavdishvili', role: COPY.en.signerRole },
} as const;
/** The director's name is Georgian on the Georgian certificate and Latin (as in the passport) on every other one. */
const signerOf = (code: keyof typeof COPY) => ({ name: code === 'ka' ? CERT_SIGNER.ka.name : CERT_SIGNER.en.name, role: COPY[code].signerRole });
const SEAL_TEXT = 'CENTER OF DIGITAL PROFESSIONS';

const LOGO_PATH = path.join(__dirname, '..', '..', '..', 'public', 'templates', 'cdc-certificate-logo.png');

// Placeholder instructor names some flows store when nobody is set; printing them as a signatory would mean nothing.
const NO_INSTRUCTOR = new Set(['', 'cdc faculty', 'cdc']);

function instructorOf(data: CertificateA4Data): string | null {
  const name = data.instructorName?.trim() ?? '';
  if (NO_INSTRUCTOR.has(name.toLowerCase())) return null;
  if (name === CERT_SIGNER.ka.name || name === CERT_SIGNER.en.name) return null; // already signs as director
  return name;
}

/** A round CDC seal drawn in vector: two rings, the centre's name set around the ring, "CDC" and the year inside. */
function drawSeal(canvas: Canvas, cx: number, cy: number, r: number, year: number): void {
  const { page } = canvas;
  const font = canvas.fonts.bold[0].pdf; // the Latin face: the seal ring is English on every certificate
  page.drawCircle({ x: cx, y: cy, size: r, borderColor: C.violet, borderWidth: 1.8, color: C.white });
  page.drawCircle({ x: cx, y: cy, size: r - 12, borderColor: C.cyan, borderWidth: 0.8 });
  // Ring text, clockwise from the top: each glyph is centred on its arc position and turned to follow the circle.
  const phrase = SEAL_TEXT;
  const ring = `${phrase}  •  CDC  •  `;
  const size = 5.6;
  const baseR = r - 8.6;
  const widths = Array.from(ring).map((ch) => font.widthOfTextAtSize(ch, size));
  const total = widths.reduce((a, b) => a + b, 0);
  const stretch = (2 * Math.PI * baseR) / total; // spread the text evenly round the whole ring
  // Start half the phrase before the top, so the centre's name sits centred over the seal.
  let s = -(font.widthOfTextAtSize(phrase, size) * stretch) / 2;
  Array.from(ring).forEach((ch, i) => {
    const w = widths[i] * stretch;
    const theta = (s + w / 2) / baseR;
    s += w;
    if (ch === ' ') return;
    const half = widths[i] / 2;
    const px = cx + baseR * Math.sin(theta) - half * Math.cos(theta);
    const py = cy + baseR * Math.cos(theta) + half * Math.sin(theta);
    page.drawText(ch, { x: px, y: py, size, font, color: C.violet, rotate: degrees((-theta * 180) / Math.PI) });
  });
  page.drawLine({ start: { x: cx - 6, y: cy + 12 }, end: { x: cx - 2, y: cy + 8 }, thickness: 1.5, color: C.cyan });
  page.drawLine({ start: { x: cx - 2, y: cy + 8 }, end: { x: cx + 7, y: cy + 16 }, thickness: 1.5, color: C.cyan });
  canvas.text('CDC', cx, cy - 4.5, 13, { bold: true, align: 'center', color: C.violet });
  canvas.text(String(year), cx, cy - 13.5, 6, { bold: true, align: 'center', color: C.cyan, spacing: 0.6 });
}

/** Seal, the director's electronic signature and (when known) the instructor, side by side in one framed block. */
function drawSignatures(canvas: Canvas, data: CertificateA4Data, lang: CertificateLang, top: number): void {
  const { page } = canvas;
  const both = lang === 'both';
  const langs = langsOf(lang);
  const instructor = instructorOf(data);
  const boxW = PAGE_W - MARGIN * 2;
  const boxH = both ? 100 : 84;
  const y0 = top - boxH;
  page.drawRectangle({ x: MARGIN, y: y0, width: boxW, height: boxH, color: C.soft, borderColor: C.violet, borderWidth: 0.8 });
  drawSeal(canvas, MARGIN + 44, y0 + boxH / 2, 33, data.issueDate.getUTCFullYear());

  const colX = MARGIN + 96;
  const colW = instructor ? (MARGIN + boxW - 14 - colX) / 2 - 8 : MARGIN + boxW - 14 - colX;
  const ruleY = y0 + (both ? 44 : 36);

  // Director: the date of the electronic signature, the name on the line, the role under it
  const first = COPY[langs[0]];
  canvas.line(`${first.signedOn} ${formatDate(data.issueDate, first.locale)}`, colX, ruleY + 30, colW, 8, 6.5, { color: C.slate });
  canvas.line(signerOf(langs[0]).name, colX, ruleY + 6, colW, 15, 10, { bold: true, color: C.violet });
  page.drawLine({ start: { x: colX, y: ruleY }, end: { x: colX + colW, y: ruleY }, thickness: 0.7, color: C.slate });
  canvas.line(signerOf(langs[0]).role, colX, ruleY - 12, colW, 8, 6.5, { color: C.ink });
  if (both) canvas.line(`${CERT_SIGNER.en.name}, ${CERT_SIGNER.en.role}`, colX, ruleY - 24, colW, 7.5, 6, { color: C.slate });

  // Instructor: name on the line, role caption under it
  if (instructor) {
    const x = colX + colW + 16;
    canvas.line(instructor, x, ruleY + 6, colW, 13, 9, { bold: true, color: C.ink });
    page.drawLine({ start: { x, y: ruleY }, end: { x: x + colW, y: ruleY }, thickness: 0.7, color: C.slate });
    canvas.line(COPY[langs[0]].instructor, x, ruleY - 12, colW, 8, 6.5, { color: C.ink });
    if (both) canvas.line(COPY.en.instructor, x, ruleY - 24, colW, 7.5, 6, { color: C.slate });
  }
}

function pageOne(canvas: Canvas, logo: PDFImage, data: CertificateA4Data, lang: CertificateLang, footerTop: number): void {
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
    for (const l of canvas.wrap(COPY[code].platform, inner + 20, 7.6, 2)) { canvas.text(l, cx, y, 7.6, { align: 'center', color: C.slate }); y -= 10; }
  }
  y -= both ? 16 : 26;

  // Title
  for (const code of langs) {
    const copy = COPY[code];
    const primary = code === langs[0];
    const label = code === 'ka' ? copy.certificate : copy.certificate.toLocaleUpperCase(copy.locale);
    const spacing = code === 'ka' ? 0 : 2; // tracked capitals for the Latin/Cyrillic/Armenian titles
    const size = canvas.fit(label, inner, primary ? (both ? 26 : 30) : 14, 12, primary, spacing);
    canvas.text(label, cx, y, size, { bold: primary, align: 'center', color: primary ? C.violet : C.slate, spacing });
    y -= primary && both ? 22 : 26;
  }
  y -= both ? 4 : 10;

  // The person
  const nameKa = data.studentName;
  const nameEn = data.studentNameEn?.trim() || null;
  const nameLines: Array<{ text: string; size: number; bold: boolean; color: typeof C.ink }> = [];
  if (lang === 'ka') nameLines.push({ text: nameKa, size: 30, bold: true, color: C.ink });
  else if (lang !== 'both') nameLines.push({ text: nameEn ?? nameKa, size: 30, bold: true, color: C.ink });
  else {
    nameLines.push({ text: nameKa, size: 26, bold: true, color: C.ink });
    if (nameEn) nameLines.push({ text: nameEn, size: 17, bold: false, color: C.slate });
  }
  canvas.text(COPY[langs[0]].certifies, cx, y, 10, { align: 'center', color: C.slate });
  if (both) { y -= 12; canvas.text(COPY.en.certifies, cx, y, 8.5, { align: 'center', color: C.slate }); }
  y -= both ? 26 : 34;
  for (const line of nameLines) {
    const size = canvas.fit(line.text, inner, line.size, 14, line.bold);
    canvas.text(line.text, cx, y, size, { bold: line.bold, align: 'center', color: line.color });
    y -= size + 5;
  }
  page.drawRectangle({ x: cx - 40, y: y + 1, width: 80, height: 2, color: C.brightCyan });
  y -= both ? 18 : 26;

  // The course
  canvas.text(COPY[langs[0]].completed, cx, y, 10, { align: 'center', color: C.slate });
  y -= 13;
  if (both) { canvas.text(COPY.en.completed, cx, y, 8.5, { align: 'center', color: C.slate }); y -= 14; }
  y -= both ? 8 : 16;
  const titleEn = data.courseTitleEn?.trim() || null;
  const titles: string[] = lang === 'ka' ? [data.courseTitle] : lang === 'both' ? [data.courseTitle, ...(titleEn && titleEn !== data.courseTitle ? [titleEn] : [])] : [titleEn || data.courseTitle]; // other languages: English title, else the original
  titles.forEach((title, i) => {
    const primary = i === 0;
    const start = primary ? (both ? 19 : 22) : 13;
    const size = canvas.fit(title, inner * 1.7, start, 11, primary);
    for (const l of canvas.wrap(title, inner, size, 2, primary)) {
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

  // The signature block sits just above the footer; "About the course" fills what is left between it and the dates.
  const signTop = footerTop + (both ? 112 : 104) + 12;
  const boxW = PAGE_W - MARGIN * 2;
  const size = both ? 8 : 9.5;
  // Box = 8pt padding + per language a 20pt heading/gap + its lines; the height left above the signature block is
  // shared out as lines: each language gets what it needs up to an even share, and any slack goes to the others.
  let budget = Math.floor((y - signTop - 12 - 8 - langs.length * 20) / (size + 4));
  const texts = langs.map((code) => (code !== 'ka' ? data.descriptionEn?.trim() || data.description : data.description?.trim() || data.descriptionEn)?.trim() ?? '');
  const needs = texts.map((t) => (t ? canvas.wrap(t, boxW - 28, size, 50).length : 0));
  const allowed = needs.map(() => 0);
  for (let i = 0; i < langs.length; i += 1) {
    const share = Math.floor(budget / (langs.length - i));
    allowed[i] = Math.max(texts[i] ? 1 : 0, Math.min(needs[i], share, both ? 4 : 7));
    budget -= allowed[i];
  }
  // a second pass hands the slack left by short texts back to the ones that were cut
  for (let i = 0; i < langs.length && budget > 0; i += 1) {
    const extra = Math.min(budget, Math.min(needs[i], both ? 4 : 7) - allowed[i]);
    if (extra > 0) { allowed[i] += extra; budget -= extra; }
  }
  const blocks = langs.map((code, i) => ({ heading: COPY[code].about, lines: texts[i] ? canvas.wrap(texts[i], boxW - 28, size, allowed[i]) : [], size }));
  if (blocks.some((b) => b.lines.length)) {
    const boxH = blocks.reduce((h, b) => h + 14 + b.lines.length * (b.size + 4) + 6, 0) + 8;
    page.drawRectangle({ x: MARGIN, y: y - boxH, width: boxW, height: boxH, color: C.white, borderColor: C.line, borderWidth: 1 });
    page.drawRectangle({ x: MARGIN, y: y - boxH, width: 3, height: boxH, color: C.cyan });
    let by = y - 15;
    for (const b of blocks) {
      canvas.text(b.heading.toUpperCase(), MARGIN + 14, by, 7.5, { bold: true, color: C.violet, spacing: 0.8 });
      by -= 13;
      for (const line of b.lines) { canvas.text(line, MARGIN + 14, by, b.size, { color: C.ink }); by -= b.size + 4; }
      by -= 6;
    }
  }

  drawSignatures(canvas, data, lang, signTop);
}

export async function generateCertificateA4Pdf(input: CertificateA4Data, lang: CertificateLang = 'ka'): Promise<Buffer> {
  // Every version but the Georgian one must not print Georgian letters: without an English name in the profile the
  // Georgian one is transliterated (owner decision 2026-12-06); the student can correct it before downloading.
  const data = lang !== 'ka' && lang !== 'both'
    ? {
        ...input,
        studentNameEn: input.studentNameEn?.trim() || transliterateGeorgian(input.studentName),
        instructorName: input.instructorName ? transliterateGeorgian(input.instructorName) : input.instructorName,
      }
    : input;
  const doc = await PDFDocument.create();
  doc.setTitle(`CDC Certificate ${data.verificationCode}`);
  doc.setAuthor('Center of Digital Professions (CDC)');
  doc.setSubject((lang !== 'ka' && data.courseTitleEn?.trim()) || data.courseTitle);
  const fonts = await loadFonts(doc);
  const logo = await doc.embedPng(fs.readFileSync(LOGO_PATH));

  const c1 = new Canvas(doc.addPage([PAGE_W, PAGE_H]), fonts);
  const footer1 = await drawFooter(doc, c1, data, lang, 1, 84);
  pageOne(c1, logo, data, lang, footer1);

  const c2 = new Canvas(doc.addPage([PAGE_W, PAGE_H]), fonts);
  const footer2 = await drawFooter(doc, c2, data, lang, 2, 70);
  pageTwo(c2, logo, data, lang, footer2);

  return Buffer.from(await doc.save());
}
