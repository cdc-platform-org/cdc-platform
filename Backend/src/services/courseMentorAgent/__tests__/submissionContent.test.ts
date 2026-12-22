/**
 * readSubmissionFile — every accepted student upload format, with the real
 * extractors (jszip, cheerio, mammoth). Only the OCR model is mocked, so no
 * network or AI calls happen. Format detection, ZIP caps and the 422
 * UNREADABLE_FILE refusals are covered here.
 */
import JSZip from 'jszip';
import { readSubmissionFile, MAX_ZIP_DOCUMENTS } from '../submissionContent';

const mockOcrScannedPdf = jest.fn().mockResolvedValue({ text: 'OCR TEXT FROM SCAN', pages: 1, truncated: false });
const mockOcrImage = jest.fn().mockResolvedValue('OCR IMAGE TEXT');
jest.mock('../sources/ocr', () => ({
  ocrImage: (...a: unknown[]) => mockOcrImage(...a),
  ocrScannedPdf: (...a: unknown[]) => mockOcrScannedPdf(...a),
}));
jest.mock('../../ai/aiAgentService', () => ({ ...jest.requireActual('../../ai/aiAgentService'), callTextModel: jest.fn() }));

const file = (buffer: Buffer, originalname: string, mimetype = 'application/octet-stream') => ({ buffer, originalname, mimetype });

async function docx(text: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function pptx(text: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('ppt/slides/slide1.xml', `<p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function xlsx(cells: string[]): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('xl/sharedStrings.xml', `<sst>${cells.map((c) => `<si><t>${c}</t></si>`).join('')}</sst>`);
  zip.file('xl/worksheets/sheet1.xml', `<worksheet><sheetData><row r="1">${cells.map((_, i) => `<c t="s"><v>${i}</v></c>`).join('')}</row></sheetData></worksheet>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

beforeEach(() => jest.clearAllMocks());

describe('readSubmissionFile — single files', () => {
  it('reads DOCX (by extension, even with a generic mimetype)', async () => {
    const out = await readSubmissionFile(file(await docx('My essay about photosynthesis'), 'essay.docx'));
    expect(out.text).toContain('[Attached file: essay.docx]');
    expect(out.text).toContain('My essay about photosynthesis');
  });

  it('reads PPTX slides', async () => {
    const out = await readSubmissionFile(file(await pptx('Slide about marketing funnels'), 'deck.pptx'));
    expect(out.text).toContain('Slide 1');
    expect(out.text).toContain('Slide about marketing funnels');
  });

  it('reads XLSX cells', async () => {
    const out = await readSubmissionFile(file(await xlsx(['Revenue', 'Q1', '1200']), 'budget.xlsx'));
    expect(out.text).toContain('Revenue | Q1 | 1200');
  });

  it('reads code files raw, including HTML source', async () => {
    const py = await readSubmissionFile(file(Buffer.from('def add(a, b):\n    return a + b\n'), 'main.py', 'application/octet-stream'));
    expect(py.text).toContain('return a + b');
    const html = await readSubmissionFile(file(Buffer.from('<h1 class="title">Hi</h1>'), 'index.html', 'text/html'));
    expect(html.text).toContain('<h1 class="title">Hi</h1>');
  });

  it('falls back to the mimetype when the name has no extension', async () => {
    const out = await readSubmissionFile(file(Buffer.from('plain answer'), 'answer', 'text/plain'));
    expect(out.text).toContain('plain answer');
  });

  it('sends images to vision, not OCR', async () => {
    const out = await readSubmissionFile(file(Buffer.from([1, 2, 3]), 'design.JPG', 'application/octet-stream'));
    expect(out.image).toEqual({ mimeType: 'image/jpeg', data: Buffer.from([1, 2, 3]).toString('base64') });
    expect(mockOcrImage).not.toHaveBeenCalled();
  });

  it('caps very long text', async () => {
    const out = await readSubmissionFile(file(Buffer.from('x'.repeat(40_000)), 'long.txt', 'text/plain'));
    expect(out.text!.length).toBeLessThan(16_200);
    expect(out.text).toContain('[...file truncated]');
  });
});

describe('readSubmissionFile — ZIP', () => {
  it('reads code and office files inside, skipping node_modules, images and binaries', async () => {
    const zip = new JSZip();
    zip.file('src/index.js', 'console.log("student code")');
    zip.file('README.md', '# My project');
    zip.file('report.docx', await docx('Report inside the zip'));
    zip.file('slides.pptx', await pptx('Slide inside the zip'));
    zip.file('node_modules/lib/index.js', 'SHOULD-NOT-APPEAR');
    zip.file('logo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0]));
    zip.file('notes.txt', Buffer.from([0x61, 0, 0x62]));
    const out = await readSubmissionFile(file(await zip.generateAsync({ type: 'nodebuffer' }), 'project.zip', 'application/x-zip-compressed'));
    expect(out.text).toContain('--- src/index.js ---');
    expect(out.text).toContain('student code');
    expect(out.text).toContain('# My project');
    expect(out.text).toContain('Report inside the zip');
    expect(out.text).toContain('Slide inside the zip');
    expect(out.text).not.toContain('SHOULD-NOT-APPEAR');
    expect(out.text).not.toContain('notes.txt');
    expect(mockOcrImage).not.toHaveBeenCalled();
  });

  it('reads at most MAX_ZIP_DOCUMENTS files', async () => {
    const zip = new JSZip();
    for (let i = 0; i < MAX_ZIP_DOCUMENTS + 10; i++) zip.file(`f${String(i).padStart(3, '0')}.txt`, `file number ${i}`);
    const out = await readSubmissionFile(file(await zip.generateAsync({ type: 'nodebuffer' }), 'many.zip'));
    expect((out.text!.match(/^--- /gm) ?? []).length).toBe(MAX_ZIP_DOCUMENTS);
  });

  it('skips a file inside the ZIP that is over the per-file size cap', async () => {
    const zip = new JSZip();
    zip.file('huge.txt', 'A'.repeat(600 * 1024));
    zip.file('small.txt', 'small and readable');
    const out = await readSubmissionFile(file(await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }), 'mixed.zip'));
    expect(out.text).toContain('small and readable');
    expect(out.text).not.toContain('huge.txt');
  });

  it('never runs OCR for a scanned-looking PDF inside a ZIP', async () => {
    const zip = new JSZip();
    zip.file('scan.pdf', Buffer.from('%PDF-1.4 not really a pdf'));
    zip.file('code.py', 'print(1)');
    const out = await readSubmissionFile(file(await zip.generateAsync({ type: 'nodebuffer' }), 'hw.zip'));
    expect(out.text).toContain('print(1)');
    expect(mockOcrScannedPdf).not.toHaveBeenCalled();
  });
});

describe('readSubmissionFile — refusals (422 UNREADABLE_FILE)', () => {
  const refused = { status: 422, code: 'UNREADABLE_FILE' };

  it('a broken or password-protected PDF', async () => {
    await expect(readSubmissionFile(file(Buffer.from('not a pdf'), 'a.pdf', 'application/pdf'))).rejects.toMatchObject(refused);
  });

  it('a ZIP with nothing readable, and a corrupt ZIP', async () => {
    const zip = new JSZip();
    zip.file('photo.bin', Buffer.from([0, 1, 2, 3]));
    await expect(readSubmissionFile(file(await zip.generateAsync({ type: 'nodebuffer' }), 'x.zip'))).rejects.toMatchObject(refused);
    await expect(readSubmissionFile(file(Buffer.from('PK nope'), 'y.zip'))).rejects.toMatchObject(refused);
  });

  it('empty or binary text files', async () => {
    await expect(readSubmissionFile(file(Buffer.from('   '), 'a.txt', 'text/plain'))).rejects.toMatchObject(refused);
    await expect(readSubmissionFile(file(Buffer.from([0x61, 0, 0x62]), 'b.txt', 'text/plain'))).rejects.toMatchObject(refused);
  });

  it('an empty DOCX', async () => {
    await expect(readSubmissionFile(file(await docx(''), 'empty.docx'))).rejects.toMatchObject(refused);
  });

  it('unsupported types, naming the extension', async () => {
    await expect(readSubmissionFile(file(Buffer.from('x'), 'clip.mp4', 'video/mp4'))).rejects.toMatchObject({ ...refused, message: expect.stringContaining('.mp4') });
  });
});
