/** Marketing derivatives only. Original artwork, mockups and preview URLs are never changed. */
import sharp from 'sharp';
import { createHash } from 'crypto';
import { uploadToBunnyStorage } from '../integrations/bunnyStorage';
import { renderPreviewVideo } from '../productAgent/video/render';
import { outlinedText } from './typography';
// Circular with brandKit/product (it uses storeMedia/downloadImage); only used at call time.
import { buildCarouselSlides, renderReel, visualInput } from '../brandKit/product';
import { renderSlide } from '../brandKit/templates';

export const BRAND = { ink: '#17332F', paper: '#F5F2E9', accent: '#B99A66', name: 'CDC Studio' };
export const xml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]!));

export async function brandSlide(image: Buffer, label: string, width = 1080, height = 1350, detail = false): Promise<Buffer> {
  // Reserve a quiet footer for typography; no watermark over the artwork.
  const footer = Math.round(height * 0.18);
  const photo = await sharp(image, { limitInputPixels: 40_000_000 }).rotate()
    .resize(width, height - footer, { fit: detail ? 'cover' : 'contain', background: BRAND.paper }).jpeg().toBuffer();
  const overlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect y="${height - footer}" width="${width}" height="${footer}" fill="${BRAND.paper}"/>
    <rect x="48" y="${height - footer + 28}" width="70" height="3" fill="${BRAND.accent}"/>
    ${outlinedText(label.slice(0, 90), 48, height - footer + 88, width * 0.032, width - 96, BRAND.ink)}
    <g opacity="0.7">${outlinedText(BRAND.name, 48, height - 34, width * 0.022, width - 96, BRAND.ink)}</g>
  </svg>`);
  return sharp({ create: { width, height, channels: 3, background: BRAND.paper } })
    .composite([{ input: photo, top: 0, left: 0 }, { input: overlay }]).jpeg({ quality: 91 }).toBuffer();
}

export async function proportionsSlide(image: Buffer, locale: 'ka' | 'en' = 'en'): Promise<Buffer> {
  const base = await brandSlide(image, locale === 'ka' ? 'შეარჩიეთ პროპორცია თქვენი სივრცისთვის' : 'Choose a proportion for your wall');
  const diagram = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350">
    <rect x="40" y="760" width="1000" height="300" rx="12" fill="${BRAND.paper}" opacity="0.96"/>
    <g stroke="${BRAND.ink}" stroke-width="4" fill="none"><rect x="180" y="790" width="110" height="165"/><rect x="480" y="790" width="120" height="160"/><rect x="780" y="790" width="112" height="140"/></g>
    ${outlinedText('2:3', 205, 1005, 30, 120, BRAND.ink)}${outlinedText('3:4', 505, 1005, 30, 120, BRAND.ink)}${outlinedText('4:5', 800, 1005, 30, 120, BRAND.ink)}
    ${outlinedText(locale === 'ka' ? 'მაგალითები. ხელმისაწვდომი ზომები აღწერაში გადაამოწმეთ.' : 'Examples only. Check the listing for included sizes.', 100, 1040, 20, 880, BRAND.ink)}
  </svg>`);
  return sharp(base).composite([{ input: diagram }]).jpeg({ quality: 91 }).toBuffer();
}

export interface MarketingAssets { carousel: string[]; story: string; pin: string; education: string; reminder: string; reel?: string; locale?: 'ka' | 'en' }

// Bypass uploadImage's automatic WebP conversion: Instagram requires JPEG.
export async function storeMedia(buffer: Buffer, extension: 'jpg' | 'mp4'): Promise<string> {
  const hash = createHash('sha256').update(buffer).digest('hex');
  return uploadToBunnyStorage({ buffer, mimetype: extension === 'jpg' ? 'image/jpeg' : 'video/mp4',
    folderName: 'cmo', filename: `${hash}.${extension}` });
}

type BrandProduct = Parameters<typeof visualInput>[0];

/**
 * With the product (campaigns.ts passes it) the assets come from the brand
 * kit (services/brandKit/): 5-7 slide carousel incl. size guide and CTA,
 * story with IG safe zones, pin, and a Reels-safe 1080x1920 MP4 with an AAC
 * track and hook card. Without it, the original PR 88 slides are kept.
 */
export async function buildMarketingAssets(images: Buffer[], withVideo = true, locale: 'ka' | 'en' = 'en', product?: BrandProduct): Promise<MarketingAssets> {
  if (!images.length) throw new Error('At least one product image is required.');
  if (product) {
    const input = visualInput(product, locale);
    const slides = await buildCarouselSlides(images, input, locale);
    const carousel: string[] = [];
    for (const slide of slides) carousel.push(await storeMedia(slide.buffer, 'jpg'));
    const story = await storeMedia((await renderSlide('story', { title: input.title, images: [images[0]], shortUrl: input.shortUrl }, locale)).buffer, 'jpg');
    const pin = await storeMedia((await renderSlide('pin', { title: input.title, images: [images[0]], shortUrl: input.shortUrl }, locale)).buffer, 'jpg');
    // Day-4 "education" post = the size guide (or the detail slide), day-7 reminder = the CTA slide.
    const assets: MarketingAssets = { carousel, story, pin, education: carousel[2], reminder: carousel[carousel.length - 1], locale };
    if (withVideo) assets.reel = await storeMedia((await renderReel(product, locale, input.title, {}, images)).mp4, 'mp4');
    return assets;
  }
  const first = images[0];
  const ka = locale === 'ka';
  const slides = [
    await brandSlide(first, ka ? 'ახალი იდეა თქვენი სივრცისთვის' : 'Make space for something beautiful'),
    await brandSlide(images[1] || first, ka ? 'დეტალები ახლოდან' : 'A closer look', 1080, 1350, true),
    await brandSlide(images[2] || first, ka ? 'მარტივი ჩარჩო და მშვიდი ფერები' : 'Pair with a simple frame and a calm palette'),
    await proportionsSlide(first, locale),
    await brandSlide(first, ka ? 'სრული პროდუქტი — ბმული აღწერაში' : 'Explore the full product - link in caption'),
  ];
  const carousel: string[] = [];
  for (const slide of slides) carousel.push(await storeMedia(slide, 'jpg'));
  const education = await storeMedia(await brandSlide(first, ka ? 'ჩარჩო ოთახის ერთ ფერს შეუხამეთ' : 'Frame tip: repeat one colour from your room'), 'jpg');
  const story = await storeMedia(await brandSlide(first, ka ? 'სიახლე CDC Studio-ში — მოგვწერეთ LINK' : 'New in CDC Studio - send LINK for details', 1080, 1920), 'jpg');
  const pin = await storeMedia(await brandSlide(first, ka ? 'აღმოაჩინეთ ახალი შემოქმედებითი იდეა' : 'Find your next creative idea', 1000, 1500), 'jpg');
  const assets: MarketingAssets = { carousel, story, pin, education, reminder: carousel[4], locale };
  if (withVideo) {
    // A separate 9:16 / 12-second derivative; the existing 4:5 preview stays as-is.
    const { mp4 } = await renderPreviewVideo(slides, { id: 'portrait', width: 1080, height: 1920 }, { targetSeconds: 12 });
    assets.reel = await storeMedia(mp4, 'mp4');
  }
  return assets;
}

/** Only fetch managed CDN images. Redirects and unbounded downloads are refused. */
export async function downloadImage(url: string, fetchImpl: typeof fetch = fetch): Promise<Buffer> {
  return downloadMedia(url, 'image', fetchImpl);
}

/** Same guard for images and (preview) videos on the configured public media host. */
export async function downloadMedia(url: string, kind: 'image' | 'video', fetchImpl: typeof fetch = fetch): Promise<Buffer> {
  const parsed = new URL(url);
  const allowed = (process.env.CMO_MEDIA_HOSTS || process.env.BUNNY_CDN_URL || '').split(',')
    .filter(Boolean).map(s => new URL(s.includes('://') ? s.trim() : `https://${s.trim()}`).hostname);
  if (parsed.protocol !== 'https:' || !allowed.includes(parsed.hostname) || parsed.username || parsed.password || (parsed.port && parsed.port !== '443')) {
    throw new Error('Marketing source must be on a configured public media host.');
  }
  const response = await fetchImpl(parsed, { redirect: 'error', signal: AbortSignal.timeout(kind === 'video' ? 60_000 : 30_000) });
  if (!response.ok || !response.headers.get('content-type')?.startsWith(`${kind}/`)) throw new Error(`Product ${kind} download failed.`);
  const limit = (kind === 'video' ? 60 : 15) * 1024 * 1024;
  if (Number(response.headers.get('content-length')) > limit) throw new Error(`Product ${kind} too large.`);
  const reader = response.body?.getReader();
  if (!reader) throw new Error(`Missing ${kind} body.`);
  const chunks: Buffer[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) throw new Error(`Product ${kind} too large.`);
      chunks.push(Buffer.from(value));
    }
  } finally { await reader.cancel(); }
  return Buffer.concat(chunks);
}
