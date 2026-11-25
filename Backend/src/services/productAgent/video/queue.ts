/**
 * Product preview video — background queue: after a product's mockups are
 * saved, render a square (1080×1080) and a portrait (1080×1350) MP4,
 * upload them next to the product images and store the URLs.
 * Exports: VideoUpdate, enqueueProductVideo, isVideoEnabled, videoQueueLength.
 *
 * Own serial chain (one render at a time, ffmpeg limited to 2 threads), so
 * it never blocks the product agent's image chain. Time-boxed; a failure
 * is logged and reported as a FAILED video step — the product itself is
 * never failed. $0 API cost: ffmpeg only. Renderer: ./render.ts.
 */
import crypto from 'crypto';
import { prisma } from '../../../lib/prisma';
import { uploadImage } from '../../integrations/imageStorage';
import { VIDEO_SIZES } from './filterGraph';
import { renderPreviewVideo } from './render';

const TIMEBOX_MS = 6 * 60_000;

export interface VideoUpdate {
  status: 'RUNNING' | 'DONE' | 'FAILED';
  squareUrl?: string;
  portraitUrl?: string;
  error?: string;
}

export function isVideoEnabled(): boolean {
  return process.env.PRODUCT_VIDEO_ENABLED !== 'false';
}

let chain: Promise<void> = Promise.resolve();
let queued = 0;

export function videoQueueLength(): number {
  return queued;
}

async function processVideo(productId: string, images: Buffer[], onUpdate?: (u: VideoUpdate) => void | Promise<void>, etsyImages?: Buffer[]): Promise<void> {
  const started = Date.now();
  await onUpdate?.({ status: 'RUNNING' });
  try {
    const urls: Record<string, string> = {};
    for (const size of VIDEO_SIZES) {
      const left = TIMEBOX_MS - (Date.now() - started);
      if (left < 20_000) throw new Error('Video time box exceeded.');
      const { mp4 } = await renderPreviewVideo(images, size, { timeoutMs: Math.min(240_000, left) });
      urls[size.id] = await uploadImage({ buffer: mp4, mimetype: 'video/mp4', folderName: 'product-videos', filename: `product-${productId}-${size.id}-${crypto.randomUUID()}.mp4` });
    }
    await prisma.digitalProduct.update({ where: { id: productId }, data: { previewVideoPortraitUrl: urls.portrait } });
    // Never overwrite a demo video an admin set by hand.
    await prisma.digitalProduct.updateMany({ where: { id: productId, previewVideoUrl: null }, data: { previewVideoUrl: urls.square } });
    // English-only portrait video for Etsy, from the en image set (no Georgian on screen).
    if (etsyImages?.length && TIMEBOX_MS - (Date.now() - started) > 30_000) {
      const portrait = VIDEO_SIZES.find((s) => s.id === 'portrait')!;
      const { mp4 } = await renderPreviewVideo(etsyImages, portrait, { timeoutMs: Math.min(240_000, TIMEBOX_MS - (Date.now() - started)) });
      const url = await uploadImage({ buffer: mp4, mimetype: 'video/mp4', folderName: 'product-videos', filename: `product-${productId}-etsy-en-${crypto.randomUUID()}.mp4` });
      const p = await prisma.digitalProduct.findUnique({ where: { id: productId }, select: { etsyAssets: true } });
      if (p?.etsyAssets && typeof p.etsyAssets === 'object') {
        await prisma.digitalProduct.update({ where: { id: productId }, data: { etsyAssets: { ...(p.etsyAssets as Record<string, unknown>), videoUrl: url } } });
      }
    }
    console.log(`[product-video] ${productId} ready in ${Math.round((Date.now() - started) / 1000)} s`);
    await onUpdate?.({ status: 'DONE', squareUrl: urls.square, portraitUrl: urls.portrait });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[product-video] ${productId} failed:`, message);
    await Promise.resolve(onUpdate?.({ status: 'FAILED', error: message.slice(0, 500) })).catch(() => undefined);
  }
}

/** Queues the preview video for a saved product; returns at once. */
export function enqueueProductVideo(productId: string, images: Buffer[], onUpdate?: (u: VideoUpdate) => void | Promise<void>, etsyImages?: Buffer[]): Promise<void> {
  queued += 1;
  const p = chain.then(() => processVideo(productId, images.slice(0, 7), onUpdate, etsyImages?.slice(0, 7))).finally(() => {
    queued -= 1;
  });
  chain = p.catch(() => undefined);
  return p;
}
