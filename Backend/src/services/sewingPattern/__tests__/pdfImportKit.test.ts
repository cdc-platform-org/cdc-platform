// PDF import kit: the ZIP bundles the A4 home print, the plotter file, assembly maps, originals and the listing folder;
// the adhesive guide only when switched on; English listing copy and images never carry Georgian (Etsy guardrail).
import JSZip from 'jszip';

// pdf-parse (the PDF → PNG rasteriser) needs ESM flags jest does not set; here it returns a plain picture (as in kit.test.ts).
jest.mock('../../productAgent/files', () => ({
  renderPdfPages: async (_pdf: Buffer, count: number) => {
    const png = await require('sharp')({ create: { width: 2000, height: 1500, channels: 3, background: '#5b4bdb' }, limitInputPixels: false }).png().toBuffer();
    return Array.from({ length: count }, () => png);
  },
}));
import { PDFDocument } from 'pdf-lib';
import { assertEnglishOnly } from '../../productAgent/formats/etsyAssets';
import { buildPdfImportKit, pdfImportKitToDraft } from '../pdfImportKit';
import type { UploadedPdf } from '../tileUploadedPdf';

const mm = (v: number) => (v * 72) / 25.4;
async function makePdf(name: string, sizes: Array<[number, number]>): Promise<UploadedPdf> {
  const doc = await PDFDocument.create();
  for (const [w, h] of sizes) {
    const page = doc.addPage([mm(w), mm(h)]);
    page.drawRectangle({ x: 20, y: 20, width: mm(w) - 40, height: mm(h) - 40, borderWidth: 1 });
  }
  return { name, buffer: Buffer.from(await doc.save()) };
}

describe('buildPdfImportKit', () => {
  it('bundles home print, plotter, maps, originals and listing assets; no adhesive guide unless asked', async () => {
    const a0 = await makePdf('dress-a0.pdf', [[841, 1189]]);
    const a4 = await makePdf('dress-a4.pdf', [[210, 297]]);
    const kit = await buildPdfImportKit({ files: [a0, a4], meta: { title: 'Wrap Dress', titleKa: 'შემოსახვევი კაბა', garment: 'dress', sizeRange: 'XS–3XL' } });
    const zip = await JSZip.loadAsync(kit.zip);
    const names = Object.keys(zip.files);
    for (const suffix of ['_A4-home-print.pdf', '_plotter-full-size.pdf', '_assembly-maps.pdf']) expect(names.some((n) => n.endsWith(suffix))).toBe(true);
    expect(names.some((n) => n.endsWith('_A4-adhesive-guide.pdf'))).toBe(false);
    expect(names).toEqual(
      expect.arrayContaining([
        'originals/dress-a0.pdf',
        'originals/dress-a4.pdf',
        'README.txt',
        'etsy-listing/title.txt',
        'etsy-listing/title-ka.txt',
        'etsy-listing/tags.txt',
        'etsy-listing/description-en.txt',
        'etsy-listing/description-ka.txt',
        'etsy-listing/print-instructions-en.txt',
        'etsy-listing/print-instructions-ka.txt',
        'etsy-listing/cdc-store-draft.json',
        'etsy-listing/images/1-cover.jpg',
      ]),
    );
    // originals are byte for byte
    expect(Buffer.compare(await zip.file('originals/dress-a0.pdf')!.async('nodebuffer'), a0.buffer)).toBe(0);
    // A4: print check + 25 + 1 tiles + 1 map
    const home = names.find((n) => n.endsWith('_A4-home-print.pdf'))!;
    expect((await PDFDocument.load(await zip.file(home)!.async('nodebuffer'))).getPageCount()).toBe(28);

    expect(kit.listing.titleEn).toMatch(/Wrap Dress/);
    expect(kit.listing.titleEn).not.toMatch(/[\u10a0-\u10ff]/);
    expect(kit.listing.titleKa).toBe('შემოსახვევი კაბა');
    expect(kit.listing.tags.length).toBeLessThanOrEqual(13);
    expect(await zip.file('etsy-listing/print-instructions-en.txt')!.async('string')).toMatch(/100%/);
    const draftJson = JSON.parse(await zip.file('etsy-listing/cdc-store-draft.json')!.async('string'));
    expect(draftJson.attribution).toEqual({ studio: 'cdc.org.ge', creator: 'Mania Vashakidze', organization: 'Targo Mania' });

    const draft = pdfImportKitToDraft(kit);
    expect(draft.category).toBe('SEWING_PATTERN');
    expect(draft.files.map((f) => f.name.replace(`${kit.fileBase}_`, ''))).toEqual(['A4-home-print.pdf', 'plotter-full-size.pdf', 'assembly-maps.pdf']);
    expect(draft.etsy!.files.every((f) => f.meta?.format === 'PDF')).toBe(true);
    expect(() => assertEnglishOnly(draft.etsy!.texts, 'pdf import listing')).not.toThrow();
  }, 180_000);

  it('includes the adhesive guide in the ZIP only when adhesiveZones is on (and never in the store files)', async () => {
    const a3 = await makePdf('a3.pdf', [[297, 420]]);
    const kit = await buildPdfImportKit({ files: [a3], options: { adhesiveZones: true }, meta: { title: 'კაბა' } });
    const names = Object.keys((await JSZip.loadAsync(kit.zip)).files);
    expect(names.some((n) => n.endsWith('_A4-adhesive-guide.pdf'))).toBe(true);
    expect(pdfImportKitToDraft(kit).files.some((f) => f.name.includes('adhesive'))).toBe(false);
    // A Georgian-only title still gives an English Etsy title and image texts.
    expect(kit.listing.titleEn).not.toMatch(/[\u10a0-\u10ff]/);
    expect(() => assertEnglishOnly(kit.texts, 'pdf import images')).not.toThrow();
  }, 180_000);
});
