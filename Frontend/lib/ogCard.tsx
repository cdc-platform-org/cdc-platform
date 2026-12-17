// Shared renderer for 1200x630 social-share images (pages/api/og/*). Two kinds:
//  - renderCoverImage: a page whose tool / course / product / article has its own banner or cover photo is shared as that picture
//    alone, cropped to fill the whole 1200x630 frame (object-cover): no margins, no frame, no text - the link preview already
//    shows og:title under it.
//  - renderCard: pages without one get the dark CDC brand card (navy -> violet gradient, cyan/accent glows, big white title,
//    logo above it). Its content stays inside a centered 580px safe column (x 310..890): mobile Facebook/LinkedIn center-crop
//    1200x630 to a 630x630 square (x 285..915) in comment threads, so nothing important may sit outside it. Only the background
//    and its glows run edge to edge.
// Lives elsewhere: per-page card copy in lib/ogPages.ts; product/course/article data in lib/ogEntityMeta.ts; tool / AIA banners
// in lib/ogPageCovers.ts; the shared route handler of entity cards in lib/ogEntityRoute.ts.
import type { NextApiResponse } from 'next';
import { ImageResponse } from 'next/og';
import { promises as fs } from 'fs';
import path from 'path';
import { SITE_URL } from '../src/utils/seo';

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;
export const OG_SAFE_WIDTH = 580;

// satori reads TTF/OTF only. Noto Serif Georgian has no Latin glyphs, so the family list falls back to BPG Sans
// per glyph - that is what lets one title mix Georgian and English.
const FONTS = [
  { name: 'NotoSerifGeorgian', file: 'noto-serif-georgian-bold.ttf', weight: 700 as const },
  { name: 'BpgSans', file: 'bpg-sans.ttf', weight: 400 as const },
];
export const TITLE_FONT = 'NotoSerifGeorgian, BpgSans';
export const BODY_FONT = 'BpgSans';

const SITE = SITE_URL;
// A cover is at most 8 MiB compressed, but a tiny PNG can declare 16k x 16k pixels; refuse to decode more than ~40 MP
// (an 8K banner is 33 MP), so one request can never take a GiB of memory.
const MAX_INPUT_PIXELS = 40_000_000;
const cache = new Map<string, Promise<Buffer>>();

/** Reads a file of /public, falling back to the live site when the bundle has no public folder next to it. */
function readPublic(rel: string): Promise<Buffer> {
  let hit = cache.get(rel);
  if (!hit) {
    hit = (async () => {
      try {
        return await fs.readFile(path.join(process.cwd(), 'public', rel));
      } catch {
        const res = await fetch(`${SITE}/${rel}`);
        if (!res.ok) throw new Error(`public asset ${rel} unavailable`);
        return Buffer.from(await res.arrayBuffer());
      }
    })();
    hit.catch(() => cache.delete(rel));
    cache.set(rel, hit);
  }
  return hit;
}

async function loadFonts() {
  return Promise.all(
    FONTS.map(async (f) => {
      const buf = await readPublic(`fonts/cnc/${f.file}`);
      return { name: f.name, data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, weight: f.weight, style: 'normal' as const };
    }),
  );
}

/** PNG data URL of any image (webp/avif included - satori cannot draw them), shrunk to `box` px. Null on failure. */
export async function toPngDataUrl(buffer: Buffer, box = 900): Promise<string | null> {
  try {
    const sharp = (await import('sharp')).default;
    const png = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS }).resize({ width: box, height: box, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    return `data:image/png;base64,${png.toString('base64')}`;
  } catch {
    return null;
  }
}

export async function publicImageDataUrl(rel: string, box = 600): Promise<string | null> {
  try {
    return await toPngDataUrl(await readPublic(rel), box);
  } catch {
    return null;
  }
}

/** Deep navy -> indigo -> violet: the default background of every brand card. */
export const BRAND_BACKGROUND = 'linear-gradient(135deg,#060a1f 0%,#141a4a 48%,#3b0f6e 100%)';
const BRAND_CYAN = '#22d3ee';

/**
 * The banner / cover itself as the whole share image: scaled and center-cropped to exactly 1200x630 (object-cover), EXIF
 * rotation applied, transparency flattened onto the brand navy, JPEG. Null when sharp cannot decode the bytes - the caller
 * then falls back to renderCard.
 */
export async function renderCoverImage(buffer: Buffer): Promise<Buffer | null> {
  try {
    const sharp = (await import('sharp')).default;
    return await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize(OG_WIDTH, OG_HEIGHT, { fit: 'cover', position: 'centre' })
      .flatten({ background: '#060a1f' })
      .jpeg({ quality: 86, mozjpeg: true })
      .toBuffer();
  } catch {
    return null;
  }
}

export interface CardSpec {
  title: string;
  /** Second line under the title (tagline / category). */
  subtitle?: string;
  /** Small pill below the text, e.g. "Course on CDC". */
  badge?: string;
  /** PNG data URL of a logo drawn above the title. */
  logo?: string | null;
  /** Accent of the badge, the title underline and the lower glow. #rrggbb. */
  accent?: string;
  /** CSS background of the full-bleed card; defaults to BRAND_BACKGROUND. */
  background?: string;
}

/** rgba() of a #rrggbb colour; anything else falls back to the brand violet. */
function withAlpha(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  const [r, g, b] = m ? [m[1], m[2], m[3]].map((h) => parseInt(h, 16)) : [139, 92, 246];
  return `rgba(${r},${g},${b},${alpha})`;
}

export async function renderCard(spec: CardSpec): Promise<Buffer> {
  const accent = spec.accent ?? '#8b5cf6';
  // The title is the hero of the card; it steps down with length so 45-70 Georgian characters still fit in three lines.
  const len = spec.title.length;
  const titleSize = len > 60 ? 36 : len > 40 ? 42 : len > 18 ? 48 : 60;
  // Decoration only - a cyan glow top-left and an accent glow bottom-right, layered over the gradient on the root itself
  // (satori clips a radial gradient on a positioned child to a hard-edged box).
  const glows = `radial-gradient(circle at 8% 6%, ${withAlpha(BRAND_CYAN, 0.3)} 0%, ${withAlpha(BRAND_CYAN, 0)} 42%), radial-gradient(circle at 94% 100%, ${withAlpha(accent, 0.45)} 0%, ${withAlpha(accent, 0)} 48%)`;
  const image = new ImageResponse(
    (
      <div style={{ width: OG_WIDTH, height: OG_HEIGHT, position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundImage: `${glows}, ${spec.background ?? BRAND_BACKGROUND}`, fontFamily: BODY_FONT, overflow: 'hidden' }}>
        {/* Brand line along the top edge; like the glows it may be cropped away. */}
        <div style={{ position: 'absolute', left: 0, top: 0, width: OG_WIDTH, height: 8, display: 'flex', background: `linear-gradient(90deg,${BRAND_CYAN} 0%,#8b5cf6 55%,#ec4899 100%)` }} />
        <div style={{ width: OG_SAFE_WIDTH, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          {spec.logo ? (
            <div style={{ display: 'flex', borderRadius: 30, overflow: 'hidden', marginBottom: 30, border: '2px solid rgba(255,255,255,0.22)', boxShadow: `0 0 70px ${withAlpha(BRAND_CYAN, 0.45)}` }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={spec.logo} height={132} style={{ maxWidth: 380, objectFit: 'contain' }} alt="" />
            </div>
          ) : null}
          <div style={{ width: OG_SAFE_WIDTH, display: 'flex', justifyContent: 'center', textAlign: 'center', fontFamily: TITLE_FONT, fontWeight: 700, fontSize: titleSize, lineHeight: 1.18, color: '#ffffff', lineClamp: 3, wordBreak: 'break-word', overflowWrap: 'break-word' }}>{spec.title}</div>
          <div style={{ marginTop: 22, width: 96, height: 6, display: 'flex', borderRadius: 3, background: `linear-gradient(90deg,${BRAND_CYAN} 0%,${accent} 100%)` }} />
          {spec.subtitle ? (
            <div style={{ width: OG_SAFE_WIDTH, marginTop: 18, display: 'flex', justifyContent: 'center', textAlign: 'center', fontSize: 26, lineHeight: 1.3, color: '#c7d2fe', lineClamp: 2 }}>{spec.subtitle}</div>
          ) : null}
          {spec.badge ? (
            <div style={{ marginTop: 22, display: 'flex', padding: '8px 24px', borderRadius: 999, background: accent, color: '#ffffff', fontSize: 22, boxShadow: `0 8px 30px ${withAlpha(accent, 0.5)}` }}>{spec.badge}</div>
          ) : null}
          <div style={{ marginTop: 20, fontSize: 20, color: '#94a3b8', display: 'flex', letterSpacing: 1 }}>cdc.org.ge</div>
        </div>
      </div>
    ),
    { width: OG_WIDTH, height: OG_HEIGHT, fonts: await loadFonts() },
  );
  return Buffer.from(await image.arrayBuffer());
}

/** Writes a share image with its cache policy. */
export function sendOgImage(res: NextApiResponse, body: Buffer, type: 'image/png' | 'image/jpeg', cacheControl: string) {
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', cacheControl);
  return res.status(200).send(body);
}
