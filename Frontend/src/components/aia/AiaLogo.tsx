// The Aia logo: the circuit-style "AIA" wordmark (public/aia/aia-logo.webp, transparent background, 640x349). One image for
// every Aia top bar (the standalone site in AiaShell and the stage page in aiaDemo/AiaDemoHeader), so the brand is the same
// everywhere. Height comes from the class; the width follows the picture's proportions.
import Image from 'next/image';

export default function AiaLogo({ className = 'h-9 w-auto', alt, priority = false }: { className?: string; alt: string; priority?: boolean }) {
  // unoptimized: it is already a small WebP, so the image optimizer would only add a round trip.
  return <Image src="/aia/aia-logo.webp" alt={alt} width={640} height={349} unoptimized priority={priority} className={className} />;
}
