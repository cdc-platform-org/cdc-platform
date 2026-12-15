// 1200x630 share card of a public children's book (/book/<token>): cover, title and "Created on CDC" badge stacked in a
// centered 580px safe column (mobile Facebook center-crops to a square). Facebook/Messenger/WhatsApp/LinkedIn crawlers fetch this URL from the
// og:image tag of pages/book/[token].tsx. The cover is read server-side from the public share endpoint and
// embedded as a data URL, so the crawler never needs a (possibly expiring) storage link.
// Unknown or switched-off tokens redirect to the generic site banner and leak nothing.
import type { NextApiRequest, NextApiResponse } from 'next';
import { ImageResponse } from 'next/og';
import { promises as fs } from 'fs';
import path from 'path';
import { fetchSharedBookCover, fetchSharedBookMeta, isValidShareToken } from '../../../../lib/sharedBookMeta';

const WIDTH = 1200;
const HEIGHT = 630;
const SAFE_WIDTH = 580;
const FALLBACK_IMAGE = '/images/og-default.jpg';
// satori reads TTF/OTF only (no woff2). noto-serif-georgian-bold covers Georgian titles; bpg-sans the small text.
const FONTS = [
  { name: 'NotoSerifGeorgian', file: 'noto-serif-georgian-bold.ttf', weight: 700 as const },
  { name: 'BpgSans', file: 'bpg-sans.ttf', weight: 400 as const },
];
const fontCache = new Map<string, Promise<ArrayBuffer>>();

function loadFont(file: string): Promise<ArrayBuffer> {
  let cached = fontCache.get(file);
  if (!cached) {
    cached = (async () => {
      try {
        const buf = await fs.readFile(path.join(process.cwd(), 'public', 'fonts', 'cnc', file));
        return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
      } catch {
        // Bundles without the public folder next to the server: fetch it from the site itself.
        const site = (process.env.NEXT_PUBLIC_SITE_URL || 'https://cdc.org.ge').replace(/\/+$/, '');
        const res = await fetch(`${site}/fonts/cnc/${file}`);
        if (!res.ok) throw new Error(`font ${file} unavailable`);
        return res.arrayBuffer();
      }
    })();
    cached.catch(() => fontCache.delete(file));
    fontCache.set(file, cached);
  }
  return cached;
}

// satori renders png/jpeg/gif/svg but not webp; convert (and shrink) with sharp when the cover needs it.
async function coverDataUrl(buffer: Buffer, mime: string): Promise<string | null> {
  try {
    const sharp = (await import('sharp')).default;
    const png = await sharp(buffer).resize({ width: 900, height: 900, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    return `data:image/png;base64,${png.toString('base64')}`;
  } catch {
    return mime === 'image/png' || mime === 'image/jpeg' ? `data:${mime};base64,${buffer.toString('base64')}` : null;
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const token = req.query.token;
  const [meta, cover] = isValidShareToken(token) ? await Promise.all([fetchSharedBookMeta(token), fetchSharedBookCover(token)]) : [null, null];
  if (!meta) {
    res.setHeader('Cache-Control', 'no-store');
    return res.redirect(302, FALLBACK_IMAGE);
  }

  const coverUrl = cover ? await coverDataUrl(cover.buffer, cover.mime) : null;
  const fonts = await Promise.all(FONTS.map(async (f) => ({ name: f.name, data: await loadFont(f.file), weight: f.weight, style: 'normal' as const })));
  const isEn = meta.language === 'EN';
  const byline = isEn ? 'Created on CDC' : 'შექმნილია CDC-ზე';
  // Titles wrap to at most 3 lines; the size steps down with length so 45-70 Georgian characters still fit.
  const titleSize = meta.title.length > 50 ? 28 : meta.title.length > 34 ? 31 : 34;

  // Mobile Facebook center-crops 1200x630 to a 630x630 square (x 285..915). Everything lives in a centered
  // 580px column (x 310..890), so no text and no cover pixel is cut, while the gradient stays edge-to-edge.
  const image = new ImageResponse(
    (
      <div style={{ width: WIDTH, height: HEIGHT, display: 'flex', justifyContent: 'center', background: 'linear-gradient(135deg,#fff4e0 0%,#ffe3c2 55%,#f5d3f0 100%)', fontFamily: 'BpgSans' }}>
        <div style={{ width: SAFE_WIDTH, height: HEIGHT, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '20px 0' }}>
          <div style={{ width: 400, height: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 18, border: '6px solid #ffffff', background: '#ffffff', boxShadow: '0 18px 44px rgba(90,50,20,0.35)', overflow: 'hidden' }}>
            {coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={coverUrl} width={388} height={288} style={{ objectFit: 'contain' }} alt="" />
            ) : (
              <div style={{ width: 388, height: 288, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#7e3aa8', color: '#ffffff', fontSize: 72, fontFamily: 'NotoSerifGeorgian' }}>CDC</div>
            )}
          </div>
          <div style={{ marginTop: 26, width: SAFE_WIDTH, display: 'flex', justifyContent: 'center', textAlign: 'center', fontFamily: 'NotoSerifGeorgian', fontWeight: 700, fontSize: titleSize, lineHeight: 1.25, color: '#3b1d0e', lineClamp: 3, wordBreak: 'break-word', overflowWrap: 'break-word' }}>{meta.title}</div>
          <div style={{ marginTop: 16, display: 'flex', padding: '8px 24px', borderRadius: 999, background: '#7e3aa8', color: '#ffffff', fontSize: 22 }}>{byline}</div>
          <div style={{ marginTop: 14, fontSize: 20, color: '#9a6b4a', display: 'flex' }}>cdc.org.ge</div>
        </div>
      </div>
    ),
    { width: WIDTH, height: HEIGHT, fonts },
  );

  const png = Buffer.from(await image.arrayBuffer());
  res.setHeader('Content-Type', 'image/png');
  // A parent can switch sharing off or change the cover, so keep the card short-lived at the CDN.
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
  res.setHeader('X-Robots-Tag', 'noindex');
  return res.status(200).send(png);
}
