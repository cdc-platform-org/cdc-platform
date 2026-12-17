// Motion math for the recorder (lib/recorder.mjs): how long and along which path the cursor glides, and how
// slowly the page scrolls. Pure functions, so the timing a viewer sees is unit-tested without a browser.
// The browser side (moving the mouse, scrolling) lives in recorder.mjs; the drawn cursor in overlay.mjs.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** A viewer's eye follows a cursor that needs ~0.5 s for a short hop and ~1 s across the screen. */
export function glideDurationMs(from, to) {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  return Math.round(clamp(480 + distance * 0.75, 550, 1100));
}

/**
 * Points of one glide: a quadratic curve that bows slightly to one side (a hand never moves in a ruler-straight
 * line), eased in and out. The bow is 10% of the distance, at most 60 px; the last point is exactly `to`.
 */
export function glidePath(from, to, steps) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  const bow = Math.min(distance * 0.1, 60);
  // Control point: the midpoint pushed sideways (perpendicular to the trip).
  const cx = from.x + dx / 2 + (distance ? (-dy / distance) * bow : 0);
  const cy = from.y + dy / 2 + (distance ? (dx / distance) * bow : 0);
  const points = [];
  for (let i = 1; i <= steps; i += 1) {
    const t = easeInOutCubic(i / steps);
    const u = 1 - t;
    points.push({ x: u * u * from.x + 2 * u * t * cx + t * t * to.x, y: u * u * from.y + 2 * u * t * cy + t * t * to.y });
  }
  if (points.length) points[points.length - 1] = { x: to.x, y: to.y };
  return points;
}

/** Slow, readable scroll: 0.7 s for a nudge up to 2.2 s for a long way; an explicit `ms` from the storyboard wins. */
export function scrollDurationMs(distance, ms) {
  if (ms) return ms;
  const d = Math.abs(distance);
  if (d < 1) return 0;
  return Math.round(clamp(500 + d * 1.1, 700, 2200));
}

/** Where a scroll by `delta` ends, kept inside 0..max (the page's scrollable height). */
export function scrollTarget({ current, delta, max }) {
  return clamp(current + delta, 0, Math.max(0, max));
}

/**
 * How a `fill` is typed: at most 24 chunks (a long Georgian line would otherwise take ~7 s, since every keystroke
 * re-renders the form), 45 ms apart or less, so typing stays visible but fits in about 1.6 s.
 */
export function typingPlan(text) {
  const chars = [...String(text ?? '')];
  if (!chars.length) return { chunks: [], delayMs: 0 };
  const size = Math.ceil(chars.length / 24);
  const chunks = [];
  for (let i = 0; i < chars.length; i += size) chunks.push(chars.slice(i, i + size).join(''));
  return { chunks, delayMs: Math.min(45, Math.floor(1600 / chunks.length)) };
}
