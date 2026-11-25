/**
 * Product agent — uploads a finished product's images/files and saves it as
 * a PENDING DigitalProduct flagged createdByAgent.
 * Exports: ProductDraft, DraftFile, publishDraft.
 *
 * Cover and gallery go through the same watermark/downscale step as admin
 * uploads (productImageProtection.ts); product files go to private blob
 * storage (cdcblob:// markers) and are only released after purchase.
 */
import crypto from 'crypto';
import { prisma } from '../../lib/prisma';
import { uploadImage } from '../integrations/imageStorage';
import { protectProductPreviewImage } from '../marketplace/productImageProtection';
import { uploadProductFile } from '../marketplace/productFileDelivery';
import { AGENT_CATEGORIES, AgentCategoryKey } from './categories';
import { upsertProductTemplate } from '../designs/designService';
import type { DesignTemplate } from '../../schemas/designTemplateSchemas';
import type { EtsyDraftAssets } from './formats/etsyAssets';
import { Prisma } from '@prisma/client';

export interface DraftFile {
  buffer: Buffer;
  name: string;
  mimetype: string;
}

export interface ProductDraft {
  category: AgentCategoryKey;
  titleKa: string;
  titleEn: string;
  descriptionKa: string;
  descriptionEn: string;
  priceGel: number;
  license: 'PERSONAL_USE' | 'COMMERCIAL_USE';
  cover: Buffer;
  gallery: Buffer[];
  files: DraftFile[];
  // Editable layout for the CDC design editor (ProductTemplate), already
  // validated by designService.parseTemplateOrThrow.
  editorTemplate?: DesignTemplate;
  // English-only (locale en) images/files for Etsy (formats/etsyAssets.ts).
  // The Georgian store fields above stay as they are.
  etsy?: EtsyDraftAssets;
}

async function uploadPreview(buffer: Buffer): Promise<string> {
  const protectedImage = await protectProductPreviewImage(buffer, 'image/jpeg');
  return uploadImage({
    buffer: protectedImage.buffer,
    mimetype: protectedImage.mimetype,
    folderName: 'product-images',
    filename: `product-${Date.now()}-${crypto.randomUUID()}.jpg`,
  });
}

export async function publishDraft(draft: ProductDraft): Promise<string> {
  if (!draft.files.length) throw new Error('A product needs at least one file.');
  const imageUrl = await uploadPreview(draft.cover);
  const previewImages: string[] = [];
  for (const g of draft.gallery.slice(0, 15)) previewImages.push(await uploadPreview(g));
  const uploaded: { url: string; name: string }[] = [];
  for (const f of draft.files.slice(0, 21)) uploaded.push({ url: await uploadProductFile(f.buffer, f.mimetype, f.name), name: f.name });
  const [main, ...rest] = uploaded;
  const product = await prisma.digitalProduct.create({
    data: {
      title: draft.titleKa.slice(0, 200),
      titleEn: draft.titleEn.slice(0, 200),
      description: draft.descriptionKa,
      descriptionEn: draft.descriptionEn,
      price: Math.round(draft.priceGel * 100),
      category: AGENT_CATEGORIES[draft.category].storeCategory,
      imageUrl,
      previewImages,
      fileUrl: main.url,
      fileName: main.name,
      additionalFiles: rest,
      licenseType: draft.license,
      // Never public until an admin approves it on the admin products page.
      status: 'PENDING',
      createdByAgent: true,
    },
    select: { id: true },
  });
  if (draft.editorTemplate) await upsertProductTemplate(product.id, draft.editorTemplate);
  if (draft.etsy) {
    const manifest = await uploadEtsyAssets(draft.etsy);
    await prisma.digitalProduct.update({ where: { id: product.id }, data: { etsyAssets: manifest as unknown as Prisma.InputJsonValue } });
  }
  return product.id;
}

export interface EtsyAssetManifest {
  locale: 'en';
  images: string[]; // public URLs, cover first
  files: Array<{ url: string; name: string; bytes: number; format?: string; widthPx?: number; heightPx?: number; dpi?: number }>;
  texts: string[];
  videoUrl?: string | null;
}

// Etsy images are clean mockups (no store watermark); files go to private
// storage like every product file.
export async function uploadEtsyAssets(a: EtsyDraftAssets): Promise<EtsyAssetManifest> {
  const images: string[] = [];
  for (const img of [a.cover, ...a.gallery].slice(0, 10)) {
    const jpg = await sharpJpeg(img);
    images.push(await uploadImage({ buffer: jpg, mimetype: 'image/jpeg', folderName: 'etsy-images', filename: `etsy-${Date.now()}-${crypto.randomUUID()}.jpg` }));
  }
  const files: EtsyAssetManifest['files'] = [];
  for (const f of a.files) {
    files.push({ url: await uploadProductFile(f.buffer, f.mimetype, f.name), name: f.name, bytes: f.buffer.length, ...(f.meta ?? {}) });
  }
  return { locale: 'en', images, files, texts: a.texts.slice(0, 400) };
}

async function sharpJpeg(b: Buffer): Promise<Buffer> {
  const { default: sharp } = await import('sharp');
  return sharp(b).flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
}
