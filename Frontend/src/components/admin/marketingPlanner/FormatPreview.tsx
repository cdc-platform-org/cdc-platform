// Media preview of one planner post by format: carousel slide strip (arrows +
// swipe via scroll-snap), reel video player (9:16), story 9:16 preview, plain
// image otherwise; plus the format badge and the brand-kit visuals state.
// Used by PlannerPostCard.tsx; data from adminMarketingPlannerService.ts
// (mediaItems are rendered by Backend services/brandKit/).
import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Clapperboard, GalleryHorizontal, Image as ImageIcon, LoaderCircle, Pin, Smartphone, TriangleAlert } from 'lucide-react';
import type { PlannerMediaType, PlannerPost } from '../../../services/adminMarketingPlannerService';
import { at, atf } from '../../../i18n/admin';

const BADGE: Record<PlannerMediaType, { icon: typeof ImageIcon; label: () => string; cls: string }> = {
  IMAGE: { icon: ImageIcon, label: () => at('Image'), cls: 'bg-gray-100 text-gray-700' },
  CAROUSEL: { icon: GalleryHorizontal, label: () => at('Carousel'), cls: 'bg-amber-100 text-amber-800' },
  REEL: { icon: Clapperboard, label: () => at('Reel'), cls: 'bg-violet-100 text-violet-800' },
  VIDEO: { icon: Clapperboard, label: () => at('Video'), cls: 'bg-violet-100 text-violet-800' },
  STORY: { icon: Smartphone, label: () => at('Story'), cls: 'bg-teal-100 text-teal-800' },
  PIN: { icon: Pin, label: () => at('Pin'), cls: 'bg-rose-100 text-rose-800' },
};

export function FormatBadge({ type }: { type?: PlannerMediaType }) {
  const b = BADGE[type ?? 'IMAGE'] ?? BADGE.IMAGE;
  const Icon = b.icon;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${b.cls}`}>
      <Icon className="w-3.5 h-3.5" aria-hidden /> {b.label()}
    </span>
  );
}

function SlideStrip({ urls, alt }: { urls: string[]; alt: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const go = (i: number) => {
    const el = ref.current;
    if (!el) return;
    const next = Math.max(0, Math.min(urls.length - 1, i));
    el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' });
    setIndex(next);
  };
  return (
    <div className="relative w-full aspect-[4/5] bg-gray-50">
      <div
        ref={ref}
        className="flex w-full h-full overflow-x-auto snap-x snap-mandatory scroll-smooth [scrollbar-width:none]"
        onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
      >
        {urls.map((u, i) => (
          <img key={u} src={u} alt={`${alt} ${i + 1}`} loading="lazy" className="w-full h-full object-cover flex-shrink-0 snap-center" />
        ))}
      </div>
      {urls.length > 1 && (
        <>
          <button type="button" aria-label={at('Previous slide')} disabled={index === 0} onClick={() => go(index - 1)} className="absolute left-1.5 top-1/2 -translate-y-1/2 p-1 rounded-full bg-white/85 shadow disabled:opacity-30">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button type="button" aria-label={at('Next slide')} disabled={index === urls.length - 1} onClick={() => go(index + 1)} className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-full bg-white/85 shadow disabled:opacity-30">
            <ChevronRight className="w-4 h-4" />
          </button>
          <span className="absolute bottom-1.5 right-2 text-[11px] font-medium px-1.5 py-0.5 rounded bg-black/55 text-white">
            {atf('{0} / {1}', index + 1, urls.length)}
          </span>
        </>
      )}
    </div>
  );
}

export default function FormatPreview({ post }: { post: PlannerPost }) {
  const alt = post.product?.title ?? '';
  const images = post.mediaItems?.filter((m) => m.type === 'image').map((m) => m.url) ?? (post.mediaUrls?.length ? post.mediaUrls : post.imageUrl ? [post.imageUrl] : []);
  const video = post.mediaItems?.find((m) => m.type === 'video')?.url ?? post.videoUrl ?? null;

  let body: JSX.Element | null = null;
  if (post.visualsStatus === 'PENDING') {
    body = (
      <div className="w-full aspect-[4/5] flex flex-col items-center justify-center gap-2 bg-gray-50 text-sm text-gray-500">
        <LoaderCircle className="w-5 h-5 animate-spin" aria-hidden /> {at('Generating visuals…')}
      </div>
    );
  } else if (post.visualsStatus === 'FAILED') {
    body = (
      <div className="w-full aspect-[4/5] flex flex-col items-center justify-center gap-2 bg-red-50 text-sm text-red-700 p-3 text-center">
        <TriangleAlert className="w-5 h-5" aria-hidden /> {at('Visuals failed')}
        {post.visualsError && <span className="text-xs break-words">{post.visualsError}</span>}
      </div>
    );
  } else if ((post.mediaType === 'REEL' || post.mediaType === 'VIDEO') && video) {
    body = <video src={video} controls playsInline preload="metadata" poster={images[0]} className="w-full aspect-[9/16] bg-black object-contain" />;
  } else if (post.mediaType === 'STORY' && (images[0] || video)) {
    body = video ? (
      <video src={video} controls playsInline preload="metadata" className="w-full aspect-[9/16] bg-black object-contain" />
    ) : (
      <img src={images[0]} alt={alt} className="w-full aspect-[9/16] object-cover bg-gray-50" />
    );
  } else if (images.length > 1) {
    body = <SlideStrip urls={images} alt={alt} />;
  } else if (images[0]) {
    body = <img src={images[0]} alt={alt} className="w-full aspect-[4/5] object-cover bg-gray-50" />;
  }

  return (
    <div className="w-full md:w-60 flex-shrink-0 bg-gray-50">
      {body}
      {post.mediaType === 'STORY' && <p className="px-2 py-1.5 text-[11px] leading-snug text-gray-500">{at('Link stickers are not available through the API, so the story CTA is text on the image.')}</p>}
    </div>
  );
}
