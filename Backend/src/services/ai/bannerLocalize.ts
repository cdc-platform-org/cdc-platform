/**
 * Service (AI images). Exports: BannerLocalizeError, resolveManagedImageUrl, pickEditSize, localizeBannerToEnglish.
 * Turns an existing Georgian banner into an English one: the Georgian image is the visual reference for gpt-image-2
 * (images/edits), so layout, colours and style stay and only the text changes to English. Optional Georgian texts are
 * translated first (translateFields) so the exact English wording is dictated to the model, not guessed from pixels.
 * Used by routes/admin/adminTranslate.ts (POST /banner). Nothing is saved to a record here: the caller gets a URL to review.
 * Not here: which record the URL belongs to, and any KA/EN field wiring (the admin forms do that).
 */
import crypto from 'crypto';
import sharp from 'sharp';
import { BACKEND_URL, BUNNY_CDN_URL } from '../../utils/env';
import { sniffImageMime } from '../storage/mediaSniff';
import { uploadImage } from '../integrations/imageStorage';
import { translateFields } from '../content/translateFields';
import { generateImage, isAzureImageConfigured } from './azureImageService';

export class BannerLocalizeError extends Error {
  constructor(public status: number, message: string) { super(message); this.name = 'BannerLocalizeError'; }
}

const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20_000;

/**
 * Only our own storage may be fetched (our CDN or our own /uploads), so an admin-supplied URL can never make the
 * server call an arbitrary host (SSRF). Returns the absolute URL, or null when it is not ours.
 */
export function resolveManagedImageUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value || /[\x00-\x20\\]/.test(value)) return null;
  const roots = [BUNNY_CDN_URL.replace(/\/$/, ''), `${BACKEND_URL}/uploads`].filter(Boolean);
  const absolute = value.startsWith('/uploads/') ? `${BACKEND_URL}${value}` : value;
  if (absolute.includes('..') || absolute.includes('@') || absolute.includes('?') || absolute.includes('#')) return null;
  return roots.some((root) => absolute.startsWith(`${root}/`)) ? absolute : null;
}

/** gpt-image-2 sizes closest to the source shape; the result is cropped back to the source ratio afterwards. */
export function pickEditSize(width: number, height: number): '1536x1024' | '1024x1024' | '1024x1536' {
  const ratio = width / height;
  if (ratio >= 1.25) return '1536x1024';
  if (ratio <= 0.8) return '1024x1536';
  return '1024x1024';
}

async function fetchSource(url: string): Promise<{ buffer: Buffer; mimeType: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    // redirect: 'error' - a managed URL must not bounce to another host.
    const response = await fetch(url, { signal: controller.signal, redirect: 'error' });
    if (!response.ok) throw new BannerLocalizeError(422, 'The Georgian banner could not be loaded.');
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length === 0 || buffer.length > MAX_SOURCE_BYTES) throw new BannerLocalizeError(422, 'The Georgian banner file is empty or larger than 10 MB.');
    // Stored files are re-encoded to WebP (imageStorage), which sniffImageMime knows; the type comes from the bytes, not the header.
    const mimeType = sniffImageMime(buffer);
    if (!mimeType) throw new BannerLocalizeError(422, 'The Georgian banner is not a PNG, JPEG or WebP image.');
    return { buffer, mimeType };
  } catch (err) {
    if (err instanceof BannerLocalizeError) throw err;
    throw new BannerLocalizeError(422, 'The Georgian banner could not be loaded.');
  } finally {
    clearTimeout(timer);
  }
}

function buildPrompt(texts: Record<string, string>): string {
  const lines = Object.values(texts).filter(Boolean).map((t) => `"${t.replace(/"/g, "'")}"`);
  const textRule = lines.length
    ? `Replace the text on the banner with exactly this English text (same reading order, spelling exact, no extra words): ${lines.join(' ; ')}.`
    : 'Translate every piece of Georgian text on the banner into natural English, keeping the same meaning and reading order.';
  return [
    'This is a Georgian website banner. Produce the English version of the same banner.',
    'Keep the composition, background, colours, illustrations, logos, badges and typographic style exactly as in the reference; do not add or remove elements.',
    textRule,
    'No Georgian letters may remain. Keep the text sharp, correctly spelled and inside the safe margins; keep logos and brand names unchanged.',
  ].join(' ');
}

export interface LocalizeBannerResult { url: string; texts: Record<string, string> }

/**
 * @param sourceUrl a banner on our own storage
 * @param texts optional Georgian texts printed on the banner (any keys); translated and dictated to the model
 */
export async function localizeBannerToEnglish(sourceUrl: string, texts: Record<string, string> = {}): Promise<LocalizeBannerResult> {
  if (!isAzureImageConfigured()) throw new BannerLocalizeError(503, 'English banner generation is not configured on this server.');
  const url = resolveManagedImageUrl(sourceUrl);
  if (!url) throw new BannerLocalizeError(400, 'The banner must be one of our own uploaded images.');

  const source = await fetchSource(url);
  const meta = await sharp(source.buffer, { failOn: 'none' }).metadata();
  if (!meta.width || !meta.height) throw new BannerLocalizeError(422, 'The Georgian banner could not be read.');

  const given = Object.fromEntries(Object.entries(texts).filter(([, v]) => v.trim()));
  let english: Record<string, string> = {};
  if (Object.keys(given).length) {
    // Best effort: without a translation the model translates from the pixels instead.
    english = await translateFields('en', given).catch((err) => {
      console.warn('[bannerLocalize] text translation failed:', err instanceof Error ? err.message : err);
      return {};
    });
  }

  const result = await generateImage({
    prompt: buildPrompt(english),
    referenceImages: [source],
    size: pickEditSize(meta.width, meta.height),
    quality: 'high',
    outputFormat: 'png',
  });
  if (!result.success) {
    console.error('[bannerLocalize] image edit failed:', result.errorClassification, result.httpStatus);
    throw new BannerLocalizeError(502, result.errorClassification === 'CONTENT_FILTER'
      ? 'The image service refused this banner. Try another image.'
      : 'English banner generation failed. Please try again.');
  }

  // Back to the Georgian banner's own shape so the card/hero crop stays identical.
  const targetWidth = Math.min(meta.width, 1920);
  const targetHeight = Math.max(1, Math.round((targetWidth * meta.height) / meta.width));
  const fitted = await sharp(result.buffer).resize(targetWidth, targetHeight, { fit: 'cover', position: 'centre' }).png().toBuffer();
  const stored = await uploadImage({ buffer: fitted, mimetype: 'image/png', folderName: 'banners-en', filename: `banner-en-${Date.now()}-${crypto.randomUUID()}.png` });
  return { url: stored, texts: english };
}
