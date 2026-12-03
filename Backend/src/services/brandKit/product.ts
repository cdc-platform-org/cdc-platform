/**
 * Product -> marketing visuals with the brand kit: carousel (5-7 JPEG slides,
 * all 1080x1350 4:5), story (1080x1920 JPEG), pin (1000x1500) and reel
 * (normalised 1080x1920 MP4 with hook overlay). Uploads go to the same public
 * Bunny CDN the publishers already use (cmo/media.ts storeMedia: JPEG/MP4,
 * never WebP, since Instagram requires JPEG).
 * Exports: MediaItem, VisualInput, visualInput, cleanTitle, buildCarouselSlides,
 * buildCarousel, buildStory, buildPin, buildReel, VisualDeps.
 * Templates: ./templates.ts · normaliser: ./reel.ts · callers: social/formatDrafts.ts, cmo/media.ts.
 */
import type { DigitalProduct } from '@prisma/client';
import { PORTRAIT_PRINT_SPECS } from '../productAgent/files';
import { printMeasurement } from '../productAgent/formats/measurements';
import { pairedPrintCopy } from '../productAgent/formats/printCopy';
import { DPI } from '../productAgent/formats/specs';
import { renderPreviewVideo } from '../productAgent/video/render';
import { normalizeProductCategory } from '../marketplace/productCategories';
import { downloadImage, downloadMedia, storeMedia } from '../cmo/media';
import { brandKit, COPY, Locale } from './config';
import { renderSlide, RenderedSlide, SizeEntry, SlideData } from './templates';
import { normaliseReel } from './reel';

export interface MediaItem {
  type: 'image' | 'video';
  url: string;
  width: number;
  height: number;
  durationSeconds?: number;
}

export interface VisualInput {
  title: string;
  priceLabel?: string;
  ctaLabel: string;
  shortUrl: string;
  sizes?: SizeEntry[];
}

type ProductLike = Pick<DigitalProduct, 'id' | 'title' | 'titleEn' | 'price' | 'category' | 'imageUrl' | 'previewImages' | 'etsyListingId'> &
  Partial<Pick<DigitalProduct, 'previewVideoPortraitUrl'>>;

/** "CDC Studio — Tropical Geometry | 3 prints" -> "Tropical Geometry". */
export function cleanTitle(title: string): string {
  const name = title
    .replace(/^\s*CDC Studio\s*[—–-]\s*/i, '')
    .split(/\s+[|]\s+/)[0]
    .trim();
  return pairedPrintCopy(name, 110);
}

export function visualInput(product: ProductLike, locale: Locale): VisualInput {
  const ka = locale === 'ka';
  const title = cleanTitle(ka ? product.title : product.titleEn || product.title);
  const wallArt = normalizeProductCategory(product.category, product.title) === 'wall-art';
  return {
    title,
    // Lari price only on the Georgian (CDC store) visuals; Etsy prices differ per market.
    priceLabel: ka && product.price > 0 ? `${(product.price / 100).toFixed(product.price % 100 ? 2 : 0)} ₾` : undefined,
    ctaLabel: ka ? COPY.ka.shopCta : product.etsyListingId ? COPY.en.shopEtsy : 'Shop at CDC Studio',
    shortUrl: brandKit().shortUrl[locale],
    sizes: wallArt
      ? PORTRAIT_PRINT_SPECS.map((s) => ({
          label: s.ratioLabel,
          ratio: s.heightPx / s.widthPx,
          // One complete example per carousel cell. The PDF lists every frame.
          fits: s.ratioId === 'ISO' ? 'A1–A5' : printMeasurement(locale, s.widthPx / DPI, s.heightPx / DPI),
        }))
      : undefined,
  };
}

/**
 * 5-7 slides, same 4:5 size: hero room mockup, detail close-up, size guide
 * (wall art), further mockups, CTA last. Short galleries are padded with
 * extra detail crops so a carousel always has at least 5 slides.
 */
export async function buildCarouselSlides(images: Buffer[], input: VisualInput, locale: Locale): Promise<RenderedSlide[]> {
  if (!images.length) throw new Error('A carousel needs at least one product image.');
  const base: SlideData = { title: input.title, images, priceLabel: input.priceLabel, ctaLabel: input.ctaLabel, shortUrl: input.shortUrl, sizes: input.sizes };
  const slides: RenderedSlide[] = [];
  slides.push(await renderSlide('hero', { ...base, images: [images[0]] }, locale));
  slides.push(await renderSlide('detail', { ...base, images: [images[1] ?? images[0]], kicker: input.title }, locale));
  if (input.sizes?.length) slides.push(await renderSlide('sizeGuide', { ...base, images: [images[0], images[1] ?? images[0]] }, locale));
  const room = 6 - slides.length; // keep one place for the CTA, max 7 slides
  for (const img of images.slice(2, 2 + room)) slides.push(await renderSlide('mockup', { ...base, images: [img] }, locale));
  let pad = 0;
  while (slides.length < 4) {
    const img = images[(pad + 1) % images.length];
    slides.push(await renderSlide('detail', { ...base, images: [img], zoom: pad % 2 ? 0.9 : 0.45, kicker: input.title }, locale));
    pad++;
  }
  slides.push(await renderSlide('cta', { ...base, images: [images[0]] }, locale));
  return slides;
}

export interface VisualDeps {
  download?: (url: string) => Promise<Buffer>;
  downloadVideo?: (url: string) => Promise<Buffer>;
  store?: (buffer: Buffer, ext: 'jpg' | 'mp4') => Promise<string>;
}

export async function productImages(product: ProductLike, deps: VisualDeps = {}, max = 6): Promise<Buffer[]> {
  const urls = [...new Set([product.imageUrl, ...product.previewImages].filter(Boolean))].slice(0, max);
  const out: Buffer[] = [];
  for (const url of urls) out.push(await (deps.download ?? downloadImage)(url));
  if (!out.length) throw new Error('The product has no images.');
  return out;
}

const store = (deps: VisualDeps) => deps.store ?? storeMedia;

export async function buildCarousel(product: ProductLike, locale: Locale, deps: VisualDeps = {}, images?: Buffer[]): Promise<MediaItem[]> {
  const slides = await buildCarouselSlides(images ?? (await productImages(product, deps)), visualInput(product, locale), locale);
  const items: MediaItem[] = [];
  for (const s of slides) items.push({ type: 'image', url: await store(deps)(s.buffer, 'jpg'), width: s.width, height: s.height });
  return items;
}

export async function buildStory(product: ProductLike, locale: Locale, deps: VisualDeps = {}, images?: Buffer[]): Promise<MediaItem> {
  const imgs = images ?? (await productImages(product, deps, 2));
  const input = visualInput(product, locale);
  const s = await renderSlide('story', { title: input.title, images: [imgs[0]], shortUrl: input.shortUrl }, locale);
  return { type: 'image', url: await store(deps)(s.buffer, 'jpg'), width: s.width, height: s.height };
}

export async function buildPin(product: ProductLike, locale: Locale, deps: VisualDeps = {}, images?: Buffer[]): Promise<MediaItem> {
  const imgs = images ?? (await productImages(product, deps, 1));
  const input = visualInput(product, locale);
  const s = await renderSlide('pin', { title: input.title, images: [imgs[0]], shortUrl: input.shortUrl }, locale);
  return { type: 'image', url: await store(deps)(s.buffer, 'jpg'), width: s.width, height: s.height };
}

/**
 * Reel from the studio's portrait preview video when there is one, otherwise
 * a 12 s slideshow of the mockups (same renderer the studio uses), then
 * normalised to 1080x1920 with the brand frame and a hook card.
 */
export async function renderReel(product: ProductLike, locale: Locale, hook: string, deps: VisualDeps = {}, images?: Buffer[]): Promise<{ mp4: Buffer; durationSeconds: number }> {
  let source: Buffer;
  if (product.previewVideoPortraitUrl) {
    source = await (deps.downloadVideo ?? ((u: string) => downloadMedia(u, 'video')))(product.previewVideoPortraitUrl);
  } else {
    const imgs = images ?? (await productImages(product, deps));
    source = (await renderPreviewVideo(imgs.slice(0, 6), { id: 'portrait', width: 1080, height: 1350 }, { targetSeconds: 12 })).mp4;
  }
  const input = visualInput(product, locale);
  const framePng = (await renderSlide('reelFrame', { title: input.title, images: [], shortUrl: input.shortUrl }, locale)).buffer;
  const hookPng = (await renderSlide('reelHook', { title: input.title, images: [], hook: hook || input.title }, locale)).buffer;
  const { mp4, probe } = await normaliseReel(source, { framePng, hookPng });
  return { mp4, durationSeconds: probe.durationSeconds };
}

export async function buildReel(product: ProductLike, locale: Locale, hook: string, deps: VisualDeps = {}, images?: Buffer[]): Promise<MediaItem> {
  const { mp4, durationSeconds } = await renderReel(product, locale, hook, deps, images);
  return { type: 'video', url: await store(deps)(mp4, 'mp4'), width: 1080, height: 1920, durationSeconds };
}
