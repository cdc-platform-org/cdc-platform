// Draws the toolbar icons (violet->cyan rounded square with a white cursor arrow) as PNGs,
// dependency-free (zlib + hand-rolled PNG chunks). Run once: pnpm icons.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};

// Cursor arrow polygon in a 0..1 box.
const arrow = [[0.34, 0.24], [0.34, 0.76], [0.46, 0.64], [0.55, 0.82], [0.62, 0.79], [0.53, 0.61], [0.69, 0.61]];
const inside = (x, y) => {
  let hit = false;
  for (let i = 0, j = arrow.length - 1; i < arrow.length; j = i++) {
    const [xi, yi] = arrow[i];
    const [xj, yj] = arrow[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};

function icon(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const r = size * 0.22;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const o = y * (size * 4 + 1) + 1 + x * 4;
      const dx = Math.max(r - x - 0.5, 0, x + 0.5 - (size - r));
      const dy = Math.max(r - y - 0.5, 0, y + 0.5 - (size - r));
      const a = Math.max(0, Math.min(1, r - Math.hypot(dx, dy) + 0.5));
      const t = (x + y) / (2 * size);
      // #7C3AED -> #4F46E5 -> #0891B2
      const [c1, c2] = t < 0.55 ? [[124, 58, 237], [79, 70, 229]] : [[79, 70, 229], [8, 145, 178]];
      const k = t < 0.55 ? t / 0.55 : (t - 0.55) / 0.45;
      let px = c1.map((v, i) => Math.round(v + (c2[i] - v) * k));
      // 3x3 supersampling for the arrow edge
      let cov = 0;
      for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) if (inside((x + (sx + 0.5) / 3) / size, (y + (sy + 0.5) / 3) / size)) cov++;
      cov /= 9;
      px = px.map((v) => Math.round(v + (255 - v) * cov));
      raw[o] = px[0];
      raw[o + 1] = px[1];
      raw[o + 2] = px[2];
      raw[o + 3] = Math.round(a * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

mkdirSync(new URL('../public/icons/', import.meta.url), { recursive: true });
for (const s of [16, 32, 48, 128]) writeFileSync(new URL(`../public/icons/icon-${s}.png`, import.meta.url), icon(s));
console.log('icons written');
