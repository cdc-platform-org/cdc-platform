/**
 * Focus Guard - a light, non-interactive watermark with the learner's email / id and the time, tiled across the
 * screen, so a photo or screen recording made with another device still points back to the account.
 * It moves a little every half minute (a fixed crop would remove a fixed mark) and never intercepts a click.
 */
import { useEffect, useMemo, useState } from 'react';
import { watermarkLabel } from './focusGuardCore';

const TILE_W = 360;
const TILE_H = 220;
const TICK_MS = 30_000;

const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export default function FocusGuardWatermark({ user }: { user: { id?: string | null; email?: string | null } | null | undefined }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const style = useMemo(() => {
    const label = escapeXml(watermarkLabel(user, new Date()));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE_W}" height="${TILE_H}"><text x="${TILE_W / 2}" y="${TILE_H / 2}" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="600" fill="#64748b" fill-opacity="0.13" transform="rotate(-24 ${TILE_W / 2} ${TILE_H / 2})">${label}</text></svg>`;
    return {
      backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`,
      backgroundPosition: `${(tick * 47) % TILE_W}px ${(tick * 31) % TILE_H}px`,
    };
    // tick is a deliberate dependency: it refreshes the time shown in the label and moves the tiles.
  }, [user, tick]);

  return <div aria-hidden="true" data-focus-guard-watermark className="pointer-events-none fixed inset-0 z-40 select-none" style={style} />;
}
