// Photo stencil filter (photoStencil.ts): photos vs graphics are told apart, a logo's large black area stays solid,
// a faint thin line on a photo survives (and is widened to the machine's minimum), skin-like noise draws nothing,
// and every mask comes back supersampled x2.
import { graphicToMask, looksLikePhoto, photoToMask } from '../photoStencil';
import type { Gray, Mask } from '../trace';

const W = 400; const H = 300;
function gray(fn: (x: number, y: number) => number): Gray {
  const data = new Uint8Array(W * H);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) data[y * W + x] = Math.max(0, Math.min(255, Math.round(fn(x, y))));
  return { width: W, height: H, data };
}
const at = (m: Mask, x: number, y: number) => m.data[Math.round(y) * m.width + Math.round(x)];
const inkShare = (m: Mask, x0: number, y0: number, x1: number, y1: number) => {
  let n = 0; let ink = 0;
  for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) { n += 1; ink += m.data[y * m.width + x]; }
  return ink / n;
};
// Seeded noise, so the test is deterministic.
let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

test('a photo (mid tones) and a logo (black and white) are told apart', () => {
  expect(looksLikePhoto(gray((x) => 40 + (x / W) * 180))).toBe(true);
  expect(looksLikePhoto(gray((x, y) => (x > 100 && x < 300 && y > 80 && y < 220 ? 10 : 250)))).toBe(false);
});

test('graphic: a large black square stays solid, not hollow; the mask is x2', () => {
  const m = graphicToMask(gray((x, y) => (x > 100 && x < 300 && y > 80 && y < 220 ? 10 : 250)), 128);
  expect(m.width).toBe(W * 2);
  expect(m.height).toBe(H * 2);
  expect(inkShare(m, 260, 220, 540, 380)).toBe(1); // the middle of the square
  expect(inkShare(m, 0, 0, 150, 120)).toBe(0);
});

test('photo: a faint thin line on a soft gradient is kept and widened; noise alone draws nothing', () => {
  // Skin-like: a gentle light gradient with fine noise, one faint 2 px darker line (a glasses rim) across it,
  // and a dark block (hair) so the subject has real tone.
  const g = gray((x, y) => {
    const skin = 205 + (y / H) * 20 + (rand() - 0.5) * 10;
    if (x < 60) return 35 + (rand() - 0.5) * 10;
    if (Math.abs(y - 150) <= 1 && x > 120 && x < 360) return skin - 45;
    return skin;
  });
  const m = photoToMask(g, 6, { smoothing: 4, minLinePx: 8 });
  expect(m.width).toBe(W * 2);
  // The line, in x2 pixels around y = 300: continuous along its length.
  let covered = 0;
  for (let x = 300; x < 680; x += 4) {
    let hit = false;
    for (let dy = -6; dy <= 6; dy += 1) if (at(m, x, 300 + dy)) hit = true;
    if (hit) covered += 1;
  }
  expect(covered / 95).toBeGreaterThan(0.9);
  // Widened to the machine minimum (8 px): at least ~6 px of ink across the line in its middle.
  let across = 0;
  for (let dy = -12; dy <= 12; dy += 1) across += at(m, 480, 300 + dy);
  expect(across).toBeGreaterThanOrEqual(6);
  // Away from the line the noisy skin stays clean, the hair is ink.
  expect(inkShare(m, 300, 60, 700, 200)).toBeLessThan(0.01);
  expect(inkShare(m, 10, 100, 90, 500)).toBeGreaterThan(0.95);
});
