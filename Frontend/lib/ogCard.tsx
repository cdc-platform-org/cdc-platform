// Shared renderer for 1200x630 social-share cards (pages/api/og/*). Every card keeps ALL content inside a
// centered 580px safe column (x 310..890): mobile Facebook/LinkedIn center-crop 1200x630 to a 630x630 square
// (x 285..915) in comment threads, so nothing important may sit outside it. Only the background runs edge to edge.
// Lives elsewhere: per-page card copy in lib/ogPages.ts; product/course data in lib/ogEntityMeta.ts.
import { ImageResponse } from 'next/og';
import { promises as fs } from 'fs';
import path from 'path';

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

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://cdc.org.ge').replace(/\/+$/, '');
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
    const png = await sharp(buffer).resize({ width: box, height: box, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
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

export interface CardSpec {
  title: string;
  /** Second line under the title (tagline / category). */
  subtitle?: string;
  /** Small pill below the text, e.g. "Created on CDC" or a price. */
  badge?: string;
  /** PNG data URL of a logo drawn above the title (brand cards). */
  logo?: string | null;
  /** PNG data URL of a cover drawn in a framed 400x300 box, object-contain (cover cards). */
  cover?: string | null;
  /** Accent for the badge and the title underline. */
  accent?: string;
  /** CSS background of the full-bleed card. */
  background?: string;
  ink?: string;
  /** Light text for dark backgrounds (subtitle + footer). */
  dark?: boolean;
}

export const BRAND_BACKGROUND = 'linear-gradient(135deg,#f4f0ff 0%,#e6f7fb 100%)';

export async function renderCard(spec: CardSpec): Promise<Buffer> {
  const accent = spec.accent ?? '#6d28d9';
  const ink = spec.ink ?? (spec.dark ? '#ffffff' : '#1e1b4b');
  const muted = spec.dark ? '#cbd5e1' : '#475569';
  const faint = spec.dark ? '#94a3b8' : '#64748b';
  // Title size steps down with length so 45-70 Georgian characters still fit in three lines.
  const len = spec.title.length;
  const hasVisual = !!(spec.cover || spec.logo);
  const base = hasVisual ? 34 : 46;
  const titleSize = len > 60 ? base - 8 : len > 40 ? base - 4 : base;
  const image = new ImageResponse(
    (
      <div style={{ width: OG_WIDTH, height: OG_HEIGHT, display: 'flex', justifyContent: 'center', background: spec.background ?? BRAND_BACKGROUND, fontFamily: BODY_FONT }}>
        <div style={{ width: OG_SAFE_WIDTH, height: OG_HEIGHT, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '20px 0' }}>
          {spec.cover ? (
            <div style={{ width: 400, height: 280, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 18, border: '6px solid #ffffff', background: '#ffffff', boxShadow: '0 18px 44px rgba(30,27,75,0.3)', overflow: 'hidden', marginBottom: 24 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={spec.cover} width={388} height={268} style={{ objectFit: 'contain' }} alt="" />
            </div>
          ) : spec.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={spec.logo} height={200} style={{ objectFit: 'contain', maxWidth: OG_SAFE_WIDTH, marginBottom: 22 }} alt="" />
          ) : null}
          <div style={{ width: OG_SAFE_WIDTH, display: 'flex', justifyContent: 'center', textAlign: 'center', fontFamily: TITLE_FONT, fontWeight: 700, fontSize: titleSize, lineHeight: 1.25, color: ink, lineClamp: 3, wordBreak: 'break-word', overflowWrap: 'break-word' }}>{spec.title}</div>
          {spec.subtitle ? (
            <div style={{ width: OG_SAFE_WIDTH, marginTop: 14, display: 'flex', justifyContent: 'center', textAlign: 'center', fontSize: 26, lineHeight: 1.3, color: muted, lineClamp: 3 }}>{spec.subtitle}</div>
          ) : null}
          {spec.badge ? (
            <div style={{ marginTop: 20, display: 'flex', padding: '8px 24px', borderRadius: 999, background: accent, color: '#ffffff', fontSize: 22 }}>{spec.badge}</div>
          ) : null}
          <div style={{ marginTop: 14, fontSize: 20, color: faint, display: 'flex' }}>cdc.org.ge</div>
        </div>
      </div>
    ),
    { width: OG_WIDTH, height: OG_HEIGHT, fonts: await loadFonts() },
  );
  return Buffer.from(await image.arrayBuffer());
}
