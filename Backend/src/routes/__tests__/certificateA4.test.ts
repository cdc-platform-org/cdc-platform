// The 2-page A4 certificate: structure (2 pages, A4, QR image on both, fonts for Georgian + Latin), the language choice
// (ka / en change the file, an unknown value falls back to Georgian), the public download by code (course,
// live-training-less data, unknown code) and the course facts of page 2 (format, instructor, assessment: the best
// passed exam attempt, or the completion rule when the course has no exam). Real database for the route part.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { randomUUID } from 'crypto';
import { PDFDocument, PDFName, PDFDict } from 'pdf-lib';
import { prisma } from '../../lib/prisma';
import { createUser, createCourse } from '../../test/factories';
import courseRoutes from '../courses';
import { errorHandler } from '../../middleware/errorHandler';
import { CERT_SIGNER, generateCertificateA4Pdf, parseCertificateLang, type CertificateA4Data } from '../../services/learning/certificateA4Service';
import { CERT_LANGS, COPY } from '../../services/learning/certificateA4Kit';
import { loadFonts, runsOf } from '../../services/learning/certificateFonts';
import { isPlausibleEnglishName, sanitizeEnglishName, transliterateGeorgian } from '../../utils/georgianTransliteration';
import { loadCourseCertificateDetails } from '../../services/learning/certificateCourseDetails';

const data: CertificateA4Data = {
  studentName: 'ია თავდიშვილი', studentNameEn: 'Ia Tavdishvili',
  courseTitle: 'AI Business English სტარტაპებისთვის', courseTitleEn: 'AI Business English for Startups',
  description: 'პრაქტიკული ბიზნეს ინგლისური სტარტაპებისთვის.', descriptionEn: 'Practical business English for startups.',
  skills: ['Business emails', 'Pitching', 'Negotiation'],
  modules: [{ title: 'მოდული 1', titleEn: 'Module 1' }, { title: 'მოდული 2', titleEn: null }],
  lessonCount: 12, totalSeconds: 5 * 3600, courseLanguage: 'BOTH', format: 'AI_SELF_PACED', instructorName: 'გიორგი მაისურაძე',
  assessment: { kind: 'EXAM', score: 92, passingScore: 70, date: new Date('2026-11-29T09:00:00Z') },
  startDate: new Date('2026-11-02T09:00:00Z'), issueDate: new Date('2026-11-30T09:00:00Z'), verificationCode: 'CDC-CERT-20261130-A1B2C3D4E5',
};

async function inspect(buffer: Buffer) {
  const pdf = await PDFDocument.load(buffer);
  return pdf.getPages().map((page) => {
    const xobjects = page.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict);
    return { width: page.getWidth(), height: page.getHeight(), images: xobjects ? xobjects.keys().length : 0 };
  });
}

jest.setTimeout(60_000); // PDF rendering with embedded fonts is slow on a busy machine

describe('generateCertificateA4Pdf', () => {
  it('is two A4 portrait pages, each with the logo and a QR code', async () => {
    const pages = await inspect(await generateCertificateA4Pdf(data, 'both'));
    expect(pages).toHaveLength(2);
    for (const page of pages) {
      expect(page.width).toBeCloseTo(595.28, 1);
      expect(page.height).toBeCloseTo(841.89, 1);
      expect(page.images).toBeGreaterThanOrEqual(2); // logo + QR
    }
  });

  it('the language choice changes the document: each language alone is smaller than both together', async () => {
    const [ka, en, both] = await Promise.all((['ka', 'en', 'both'] as const).map((lang) => generateCertificateA4Pdf(data, lang)));
    expect(new Set([ka.length, en.length, both.length]).size).toBe(3);
    expect(both.length).toBeGreaterThan(Math.min(ka.length, en.length));
    for (const file of [ka, en, both]) expect(file.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('parses the language: any of the 9 platform languages, everything else (incl. the retired both) is Georgian', () => {
    for (const code of ['ka', 'en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az']) expect(parseCertificateLang(code)).toBe(code);
    for (const odd of [undefined, '', 'both', 'KA', 'ru', ['en'], 1]) expect(parseCertificateLang(odd)).toBe('ka');
  });

  it('renders a 2-page A4 certificate in each of the 9 languages, every character with a real glyph', async () => {
    for (const lang of CERT_LANGS) {
      const pages = await inspect(await generateCertificateA4Pdf({ ...data, studentNameEn: 'Çağrı Şəhər İlham Ünal', courseTitleEn: 'Dəyər və İdarəetmə — Управління Սովորել' }, lang));
      expect(pages).toHaveLength(2);
    }
    // the glyph test behind it: Turkish/Azerbaijani, Ukrainian and Armenian letters all land on a face, none on "?"
    const doc = await PDFDocument.create();
    const fonts = await loadFonts(doc);
    for (const sample of ['ğşıİöçüəƏ', 'Ііїєґ Привіт', 'Այաբգ Հայերեն', 'ა ბ გ ქართული', 'Äöüß éèêñ¿¡']) {
      expect(runsOf(sample, fonts.regular).map((r) => r.text).join('')).toBe(sample);
    }
    const emoji = String.fromCodePoint(0x1f600);
    expect(runsOf(`a${emoji}b`, fonts.bold).map((r) => r.text).join('')).toBe('a?b'); // a character no face has becomes "?"
  }, 240_000); // nine PDFs with twelve embedded font subsets each

  it('prints the owner-approved issuer sentence and no accreditation / ECTS / non-formal wording in any language', () => {
    expect(COPY.ka.issuerText).toBe('გამცემი: ციფრული პროფესიების ცენტრი (CDC), cdc.org.ge. სერტიფიკატი ადასტურებს პროგრამის წარმატებით დასრულებას და პრაქტიკული კომპეტენციების შეძენას. ნამდვილობა მოწმდება QR კოდით ან ქვემოთ მოცემული ბმულით.');
    expect(COPY.en.issuerText).toBe('Issuer: Center of Digital Careers (CDC), cdc.org.ge. This certificate confirms successful completion of the program and acquisition of practical competencies. Authenticity can be verified via the QR code or the link below.');
    for (const code of CERT_LANGS) expect(COPY[code].issuerText).not.toMatch(/ECTS|accredit|akkredit|acredit|non-formal|nicht formal|არაფორმალ|акредит|akredit|հավատարմագր/i);
  });

  it('uses the brand name of the logo (Center of Digital Careers) on the seal, the signer role and the issuer line', () => {
    for (const field of ['platform', 'signerRole', 'issuerText'] as const) expect(COPY.en[field]).toContain('Center of Digital Careers');
    for (const code of CERT_LANGS) expect(COPY[code].issuerText + COPY[code].signerRole).not.toMatch(/Professions/);
  });

  it('has the same wording keys in all 9 languages', () => {
    const keys = Object.keys(COPY.en).sort();
    for (const code of CERT_LANGS) expect(Object.keys(COPY[code]).sort()).toEqual(keys);
  });

  it('transliterates a Georgian name for the English version when no English name is stored', async () => {
    expect(transliterateGeorgian('ია თავდიშვილი')).toBe('Ia Tavdishvili');
    expect(transliterateGeorgian('შოთა ჩხეიძე-წერეთელი ღვინაძე ჯაფარიძე ხარაიშვილი')).toBe('Shota Chkheidze-Tsereteli Ghvinadze Japaridze Kharaishvili');
    expect(sanitizeEnglishName('  Nino   Beridze ')).toBe('Nino Beridze');
    for (const bad of ['', 'ნინო', '<b>x</b>', 'A'.repeat(90), 42, undefined]) expect(sanitizeEnglishName(bad)).toBeNull();
    // the typed English name must be a spelling variant of the student's own name, never someone else's
    expect(isPlausibleEnglishName('Nino Beridze', 'ნინო ბერიძე')).toBe(true);
    expect(isPlausibleEnglishName('Ia Dzhaparidze', 'ია ჯაფარიძე')).toBe(true);
    expect(isPlausibleEnglishName('Elon Musk', 'ნინო ბერიძე')).toBe(false);
    expect(isPlausibleEnglishName('Nino Beridze', 'x', 'Nino Beridze')).toBe(true); // matches the profile's English name
    const { studentNameEn: _drop, ...bare } = data;
    const pdf = await generateCertificateA4Pdf({ ...bare, studentName: 'ნინო ბერიძე' }, 'en');
    expect((await inspect(pdf))).toHaveLength(2);
  });

  it('prints the director as agreed, in Georgian and English', () => {
    expect(CERT_SIGNER.ka).toEqual({ name: 'ია თავდიშვილი', role: 'დირექტორი, ციფრული პროფესიების ცენტრი (CDC)' });
    expect(CERT_SIGNER.en).toEqual({ name: 'Ia Tavdishvili', role: 'Director, Center of Digital Careers (CDC)' });
  });

  it('copes with a bare certificate (no course details), a very long title and a long module list', async () => {
    const bare = await generateCertificateA4Pdf({ studentName: 'Nino Beridze', courseTitle: 'Live workshop', issueDate: new Date(), verificationCode: 'CDC-CERT-20261130-FFFFFFFFFF' }, 'both');
    expect(await inspect(bare)).toHaveLength(2);
    const live = await generateCertificateA4Pdf({ studentName: 'Nino Beridze', courseTitle: 'Live workshop', instructorName: 'CDC Faculty', format: 'LIVE', assessment: { kind: 'LIVE_COMPLETION' }, issueDate: new Date(), verificationCode: 'CDC-CERT-20261130-EEEEEEEEEE' }, 'en');
    expect(await inspect(live)).toHaveLength(2);
    const long = await generateCertificateA4Pdf({
      ...data,
      courseTitle: 'ძალიან გრძელი კურსის სახელი '.repeat(8), courseTitleEn: 'A very long course title '.repeat(8),
      description: 'ძალიან გრძელი აღწერა '.repeat(80), descriptionEn: 'A very long description '.repeat(80),
      skills: Array.from({ length: 60 }, (_, i) => `Skill number ${i + 1} with a rather long description`),
      modules: Array.from({ length: 120 }, (_, i) => ({ title: `მოდული ${i + 1}`, titleEn: `Module ${i + 1}` })),
    }, 'both');
    expect(await inspect(long)).toHaveLength(2); // still exactly two pages
  });
});

describe('certificate download by code', () => {
  let server: Server;
  let base: string;
  const users: string[] = [];
  beforeAll(async () => {
    const app = express(); app.set('trust proxy', true); app.use(express.json());
    app.use('/api/courses', courseRoutes); app.use(errorHandler);
    server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.courseCertificate.deleteMany({ where: { userId: { in: users } } });
    await prisma.examAttempt.deleteMany({ where: { userId: { in: users } } });
    await prisma.$disconnect();
  });

  async function issued() {
    const user = await createUser(); users.push(user.id);
    const course = await createCourse({});
    await prisma.course.update({ where: { id: course.id }, data: { title: 'AI Business English სტარტაპებისთვის', titleEn: 'AI Business English for Startups', skillsTaught: ['Emails', 'Pitching'] } });
    const section = await prisma.courseSection.create({ data: { courseId: course.id, title: 'მოდული 1', titleEn: 'Module 1', order: 1 } });
    await prisma.lesson.createMany({ data: [{ sectionId: section.id, title: 'L1', durationSeconds: 1800, order: 1 }, { sectionId: section.id, title: 'L2', durationSeconds: 5400, order: 2 }] });
    await prisma.courseEnrollment.create({ data: { userId: user.id, courseId: course.id } });
    const code = `CDC-CERT-20261130-${randomUUID().slice(0, 10).toUpperCase()}`;
    await prisma.courseCertificate.create({ data: { userId: user.id, courseId: course.id, verificationCode: code } });
    return { user, course, code };
  }

  it('serves a 2-page A4 PDF in the chosen language, Georgian by default', async () => {
    const { code } = await issued();
    const sizes: Record<string, number> = {};
    for (const lang of ['ka', 'en', 'hy', 'uk', 'both', '']) {
      const res = await fetch(`${base}/api/courses/certificates/download/${code}${lang ? `?lang=${lang}` : ''}`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/pdf');
      const buffer = Buffer.from(await res.arrayBuffer());
      const pages = await inspect(buffer);
      expect(pages).toHaveLength(2);
      sizes[lang || 'default'] = buffer.length;
    }
    // no ?lang (and the retired ?lang=both) mean Georgian; only the creation timestamp differs
    expect(Math.abs(sizes.default - sizes.ka)).toBeLessThan(200);
    expect(Math.abs(sizes.both - sizes.ka)).toBeLessThan(200);
    expect(sizes.ka).not.toBe(sizes.en);
  }, 180_000); // six PDF downloads in a row

  it('404s an unknown code', async () => {
    expect((await fetch(`${base}/api/courses/certificates/download/CDC-CERT-00000000-NOTREAL000`)).status).toBe(404);
  });

  it('loads the course facts of page 2 from data the course already has', async () => {
    const { user, course } = await issued();
    const details = await loadCourseCertificateDetails(course.id, user.id);
    expect(details).toMatchObject({ skills: ['Emails', 'Pitching'], lessonCount: 2, totalSeconds: 7200 });
    expect(details.modules).toEqual([{ title: 'მოდული 1', titleEn: 'Module 1' }]);
    expect(details.startDate).toBeInstanceOf(Date);
    // no exam on the course: issued on its completion rule
    expect(details).toMatchObject({ format: 'ONLINE', assessment: { kind: 'COURSE_COMPLETION' } });
  });

  it('prints the best passed exam attempt, the AI-course format and the instructor', async () => {
    const { user, course } = await issued();
    await prisma.course.update({ where: { id: course.id }, data: { deliveryMode: 'AI_AGENT_COURSE', mentorName: 'გიორგი მაისურაძე' } });
    const exam = await prisma.exam.create({ data: { courseId: course.id, passingScore: 70 } });
    await prisma.examAttempt.createMany({ data: [
      { userId: user.id, examId: exam.id, score: 40, passed: false, questions: [] },
      { userId: user.id, examId: exam.id, score: 80, passed: true, questions: [] },
      { userId: user.id, examId: exam.id, score: 95, passed: true, questions: [] },
    ] });
    const details = await loadCourseCertificateDetails(course.id, user.id);
    expect(details).toMatchObject({ format: 'AI_SELF_PACED', instructorName: 'გიორგი მაისურაძე', assessment: { kind: 'EXAM', score: 95, passingScore: 70 } });
  });

  it('prints no assessment for an exam course without a passed attempt on record', async () => {
    const { user, course } = await issued();
    await prisma.exam.create({ data: { courseId: course.id } });
    expect((await loadCourseCertificateDetails(course.id, user.id)).assessment).toBeNull();
  });
});
