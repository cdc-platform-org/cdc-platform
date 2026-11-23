// Store product page: the short auto-made preview video (Backend
// productAgent/video/) shown with the gallery — autoplays muted and looped,
// loads only when scrolled near, and shows just the poster (cover) for
// visitors who ask for reduced motion. Used by pages/store/[id].tsx for
// direct MP4 previews; YouTube/Vimeo demo links keep using VideoEmbed.
import { useEffect, useRef, useState } from 'react';

interface Props {
  src: string;
  poster?: string | null;
  title: string;
}

export default function ProductPreviewVideo({ src, poster, title }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    setReducedMotion(!!mq?.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq?.addEventListener?.('change', onChange);
    return () => mq?.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!el || visible) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '200px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  return (
    <div ref={box} className="rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 aspect-square">
      {reducedMotion || !visible ? (
        poster ? <img src={poster} alt={title} loading="lazy" className="w-full h-full object-cover" /> : null
      ) : (
        <video
          src={src}
          poster={poster ?? undefined}
          autoPlay
          loop
          muted
          playsInline
          preload="metadata"
          aria-label={title}
          className="w-full h-full object-cover"
        />
      )}
    </div>
  );
}
