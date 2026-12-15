// 1200x630 share card of a public children's book (/book/<token>): the cover framed on the left, title and
// "Created on CDC" branding on the right. Facebook/Messenger/WhatsApp/LinkedIn crawlers fetch this URL from the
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
  const cta = isEn ? 'Read & listen free' : 'წაიკითხე და მოისმინე';
  const titleSize = meta.title.length > 60 ? 48 : meta.title.length > 34 ? 58 : 70;

  const image = new ImageResponse(
    (
      <div style={{ width: WIDTH, height: HEIGHT, display: 'flex', background: 'linear-gradient(135deg,#fff4e0 0%,#ffe3c2 55%,#f5d3f0 100%)', fontFamily: 'BpgSans' }}>
        <div style={{ width: 520, height: HEIGHT, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 40 }}>
          <div style={{ display: 'flex', borderRadius: 20, overflow: 'hidden', border: '8px solid #ffffff', boxShadow: '0 24px 60px rgba(90,50,20,0.35)', background: '#ffffff' }}>
            {coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={coverUrl} width={420} height={500} style={{ objectFit: 'cover' }} alt="" />
            ) : (
              <div style={{ width: 420, height: 500, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#7e3aa8', color: '#ffffff', fontSize: 96, fontFamily: 'NotoSerifGeorgian' }}>CDC</div>
            )}
          </div>
        </div>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '40px 64px 40px 16px' }}>
          <div style={{ fontFamily: 'NotoSerifGeorgian', fontWeight: 700, fontSize: titleSize, lineHeight: 1.2, color: '#3b1d0e', display: 'flex' }}>{meta.title}</div>
          <div style={{ marginTop: 28, fontSize: 32, color: '#7a4a2a', display: 'flex' }}>{byline}</div>
          <div style={{ marginTop: 40, display: 'flex' }}>
            <div style={{ display: 'flex', padding: '14px 30px', borderRadius: 999, background: '#7e3aa8', color: '#ffffff', fontSize: 28 }}>{cta}</div>
          </div>
          <div style={{ marginTop: 36, fontSize: 24, color: '#9a6b4a', display: 'flex' }}>cdc.org.ge</div>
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
