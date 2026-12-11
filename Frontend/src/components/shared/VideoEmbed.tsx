interface VideoEmbedProps {
  url: string;
  title?: string;
}

type ParsedVideo = { kind: 'youtube'; id: string } | { kind: 'vimeo'; id: string; hash?: string } | { kind: 'bunny'; library: string; id: string; auth: string } | { kind: 'file' } | null;

// Accepts the handful of URL shapes an admin is realistically going to
// paste: a full YouTube watch/share/embed link, youtu.be, a Vimeo link, or a
// direct .mp4/.webm/.ogg file. Anything else (typo, unsupported host,
// private/unlisted link that still resolves) falls through to `null` and
// the caller renders nothing rather than a broken iframe — see
// pages/cases/[slug].tsx, which only shows this section when parse succeeds.
export function parseVideoUrl(url: string): ParsedVideo {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) return null;
  const host = parsed.hostname.replace(/^www\./, '');

  if (host === 'youtu.be') {
    const id = parsed.pathname.slice(1);
    return /^[\w-]{11}$/.test(id) ? { kind: 'youtube', id } : null;
  }
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
    if (parsed.pathname === '/watch') {
      const id = parsed.searchParams.get('v');
      return id && /^[\w-]{11}$/.test(id) ? { kind: 'youtube', id } : null;
    }
    const embedMatch = parsed.pathname.match(/^\/(embed|shorts|live)\/([\w-]{11})\/?$/);
    if (embedMatch) return { kind: 'youtube', id: embedMatch[2] };
    return null;
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const match = parsed.pathname.match(/^\/(?:video\/)?(\d+)(?:\/([\da-f]+))?\/?$/i);
    const hash = match?.[2] || parsed.searchParams.get('h');
    return match ? { kind: 'vimeo', id: match[1], ...(hash && /^[\da-f]+$/i.test(hash) ? { hash } : {}) } : null;
  }
  // Bunny Stream player links (iframe.mediadelivery.net / player.mediadelivery.net
  // /embed|play/<libraryId>/<videoGuid>) — https only, like the AI tool
  // instruction videos the admin pastes in /admin/tools.
  if ((host === 'iframe.mediadelivery.net' || host === 'player.mediadelivery.net') && parsed.protocol === 'https:') {
    const match = parsed.pathname.match(/^\/(?:embed|play)\/(\d+)\/([\da-f-]{36})\/?$/i);
    // A signed link (backend services/integrations/bunnySignedEmbed.ts) must keep its signature when rebuilt.
    const token = parsed.searchParams.get('token');
    const expires = parsed.searchParams.get('expires');
    const auth = token && expires && /^[\da-f]{64}$/i.test(token) && /^\d+$/.test(expires) ? `&token=${token}&expires=${expires}` : '';
    return match ? { kind: 'bunny', library: match[1], id: match[2], auth } : null;
  }
  if (/\.(mp4|webm|ogg|mov)$/i.test(parsed.pathname)) {
    return { kind: 'file' };
  }
  return null;
}

// Responsive 16:9 video embed — YouTube/Vimeo render as an iframe, a direct
// file link renders as a native <video>. Renders nothing when the URL
// doesn't match a known shape (see parseVideoUrl above).
export default function VideoEmbed({ url, title }: VideoEmbedProps) {
  const parsed = parseVideoUrl(url);
  if (!parsed) return null;

  return (
    <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-black border border-slate-200 dark:border-slate-800">
      {parsed.kind === 'youtube' && (
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${parsed.id}`}
          title={title ?? 'Video'}
          loading="lazy"
          className="absolute inset-0 w-full h-full border-none"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      )}
      {parsed.kind === 'vimeo' && (
        <iframe
          src={`https://player.vimeo.com/video/${parsed.id}${parsed.hash ? `?h=${parsed.hash}` : ''}`}
          title={title ?? 'Video'}
          loading="lazy"
          className="absolute inset-0 w-full h-full border-none"
          allow="autoplay; fullscreen; picture-in-picture"
          allowFullScreen
        />
      )}
      {parsed.kind === 'bunny' && (
        <iframe
          src={`https://iframe.mediadelivery.net/embed/${parsed.library}/${parsed.id}?autoplay=false${parsed.auth}`}
          title={title ?? 'Video'}
          loading="lazy"
          className="absolute inset-0 w-full h-full border-none"
          allow="accelerometer; gyroscope; encrypted-media; picture-in-picture"
          allowFullScreen
        />
      )}
      {parsed.kind === 'file' && (
        // eslint-disable-next-line jsx-a11y/media-has-caption
        <video src={url} aria-label={title ?? 'Video'} controls preload="metadata" className="absolute inset-0 w-full h-full object-contain bg-black" />
      )}
    </div>
  );
}
