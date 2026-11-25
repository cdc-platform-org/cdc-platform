/**
 * Etsy English-only guardrail — runs before every draft create/update.
 * Exports: EtsyGuardError, guardListingText, guardFiles, guardImagesVision, pdfHasGeorgian.
 *
 * 1. Text: title, description, tags, file names and every string the en
 *    renderers drew (manifest.texts) must contain no Georgian characters.
 * 2. Files: only the en manifest's files; PDFs are text-extracted and
 *    checked too; Georgian file names are refused.
 * 3. Images: a cheap gpt-4o-mini vision pass on the cover and slides 2–3
 *    ("any non-Latin text?"). If the vision call itself fails, the upload is
 *    blocked too (never upload something unchecked).
 * Errors carry a Georgian message for the admin/pipeline step.
 */
import sharp from 'sharp';
import { z } from 'zod';
import { PDFParse } from 'pdf-parse';
import { gatewayChat } from '../aiGateway';
import { georgianFields, hasGeorgian } from '../../utils/georgianText';

export class EtsyGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EtsyGuardError';
  }
}

export function guardListingText(fields: { title: string; description: string; tags: string[]; fileNames: string[]; texts: string[] }): void {
  const bad = georgianFields({ title: fields.title, description: fields.description, tags: fields.tags, fileNames: fields.fileNames, renderedTexts: fields.texts });
  if (bad.length) {
    const label: Record<string, string> = { title: 'სათაური', description: 'აღწერა', tags: 'ტეგები', fileNames: 'ფაილის სახელები', renderedTexts: 'სურათებში/PDF-ებში ჩაწერილი ტექსტი' };
    throw new EtsyGuardError(`Etsy-ზე ატვირთვა შეჩერდა: ქართული ტექსტია — ${bad.map((b) => label[b] ?? b).join(', ')}. Etsy-ზე მხოლოდ ინგლისური ვერსია იტვირთება.`);
  }
}

export async function pdfHasGeorgian(pdf: Buffer): Promise<boolean> {
  const parser = new PDFParse({ data: new Uint8Array(pdf) });
  try {
    const res = await parser.getText();
    return hasGeorgian(res.text);
  } finally {
    await parser.destroy();
  }
}

export async function guardFiles(files: Array<{ name: string; buffer: Buffer }>): Promise<void> {
  for (const f of files) {
    if (hasGeorgian(f.name)) throw new EtsyGuardError(`Etsy-ზე ატვირთვა შეჩერდა: ფაილის სახელი ქართულია („${f.name}“).`);
    if (/\.pdf$/i.test(f.name) && (await pdfHasGeorgian(f.buffer))) throw new EtsyGuardError(`Etsy-ზე ატვირთვა შეჩერდა: PDF ფაილში ქართული ტექსტია („${f.name}“).`);
  }
}

const verdictSchema = z.object({ nonLatin: z.boolean(), found: z.string().max(200).optional().default('') });

/** Vision check of up to 3 images (cover + slides 2–3). */
export async function guardImagesVision(images: Buffer[]): Promise<void> {
  for (let i = 0; i < Math.min(3, images.length); i++) {
    const small = await sharp(images[i]).resize(768, 768, { fit: 'inside' }).jpeg({ quality: 80 }).toBuffer();
    let verdict: z.infer<typeof verdictSchema>;
    try {
      const res = await gatewayChat({
        tier: 'mini',
        label: 'etsy:latin-check',
        jsonMode: true,
        temperature: 0,
        maxOutputTokens: 120,
        priority: 'pipeline',
        messages: [
          { role: 'system', content: 'You check product images for an English-only shop. Answer JSON {"nonLatin": boolean, "found": "short description"}. nonLatin = true if ANY text in the image uses a non-Latin script (Georgian, Cyrillic, Arabic, Chinese, ...). Latin letters, digits and symbols are fine.' },
          { role: 'user', content: [{ type: 'text', text: 'Is there any non-Latin text in this image?' }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${small.toString('base64')}`, detail: 'low' } }] },
        ],
      });
      verdict = verdictSchema.parse(JSON.parse(res.content));
    } catch (err) {
      throw new EtsyGuardError(`Etsy-ზე ატვირთვა შეჩერდა: სურათის შემოწმება ვერ მოხერხდა (${err instanceof Error ? err.message.slice(0, 120) : 'შეცდომა'}). სცადე თავიდან.`);
    }
    if (verdict.nonLatin) {
      throw new EtsyGuardError(`Etsy-ზე ატვირთვა შეჩერდა: სურათ ${i + 1}-ზე არალათინური (ქართული) ტექსტია${verdict.found ? ` — ${verdict.found}` : ''}.`);
    }
  }
}
