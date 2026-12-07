// Page background of the Aia site: a light "code rain", columns of code glyphs falling vertically like in the Matrix, but in the
// brand colors (violet, cyan, indigo) and almost transparent, so it decorates the page without competing with the text.
// Home page only (AiaShell codeRain prop). One fixed canvas behind the page (AiaShell puts the content above it). It is deliberately cheap: ~24 frames per second, a fixed
// glyph grid, fewer columns on phones, a device-pixel-ratio cap, paused while the tab is hidden, and not drawn at all when the
// visitor asks for reduced motion. Trails come from fading the canvas toward transparent each frame, so the page behind shows through.
import { useEffect, useRef, useState } from 'react';

const GLYPHS = '01{}()[]<>/\\=;:+-*&|~^#$%?!_'.split('');
// Hex colors per theme: the darker tones read on the light page, the lighter tones on the dark page.
const COLORS = {
  light: ['#7c3aed', '#0891b2', '#6366f1'],
  dark: ['#a78bfa', '#22d3ee', '#818cf8'],
};
const FRAME_MS = 1000 / 24;
const FADE = 0.045; // share of the trail that disappears each frame (smaller = longer trails)

interface Column { x: number; row: number; speed: number; color: number }

export default function AiaCodeRain() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [enabled, setEnabled] = useState(false);

  // Decided after mount from the real preference, so the server HTML and the first client render match (both empty).
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setEnabled(!query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!enabled || !canvas || !ctx) return undefined;

    let columns: Column[] = [];
    let cell = 22; // width and height of one glyph cell, in CSS pixels
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      cell = width < 640 ? 26 : 22; // fewer, wider columns on phones
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = `600 ${cell - 6}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const rows = Math.ceil(height / cell);
      columns = Array.from({ length: Math.ceil(width / cell) }, (_, i) => ({
        x: i * cell + cell / 2,
        row: -Math.random() * rows, // start above the screen at different heights, so the columns do not fall in step
        speed: 5 + Math.random() * 8, // rows per second
        color: Math.floor(Math.random() * COLORS.light.length),
      }));
    };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = now - last;
      if (dt < FRAME_MS) return;
      last = now;
      const palette = document.documentElement.classList.contains('dark') ? COLORS.dark : COLORS.light;
      // Fade what is already drawn toward transparent (not toward a color), which makes the trails.
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = `rgba(0,0,0,${FADE})`;
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'source-over';
      // A long gap between frames (slow device, throttled tab) must not skip rows or make columns jump: cap the step, and draw every row it crossed.
      const step = Math.min(dt, 120);
      for (const col of columns) {
        const before = Math.floor(col.row);
        col.row += (col.speed * step) / 1000;
        const after = Math.floor(col.row);
        ctx.fillStyle = palette[col.color];
        for (let row = Math.max(before + 1, 0); row <= after; row++) {
          ctx.fillText(GLYPHS[Math.floor(Math.random() * GLYPHS.length)], col.x, row * cell + cell / 2);
        }
        // Past the bottom: start again from above after a random pause, with a new speed and color.
        if (col.row * cell > height + cell && Math.random() > 0.97) {
          col.row = -Math.random() * 12;
          col.speed = 5 + Math.random() * 8;
          col.color = Math.floor(Math.random() * palette.length);
        }
      }
    };

    const start = () => { cancelAnimationFrame(frame); last = 0; frame = requestAnimationFrame(tick); };
    const onVisibility = () => { if (document.hidden) cancelAnimationFrame(frame); else start(); };

    resize();
    start();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled]);

  if (!enabled) return null;
  // Behind the page (z-0, content is z-10), never catches a click, hidden from screen readers; the CSS opacity keeps it faint.
  return <canvas ref={canvasRef} aria-hidden className="pointer-events-none fixed inset-0 z-0 h-full w-full opacity-[0.45] dark:opacity-40" data-testid="aia-code-rain" />;
}
