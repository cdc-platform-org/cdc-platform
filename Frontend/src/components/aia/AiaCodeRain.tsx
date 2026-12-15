// Page background of the Aia site: a light "code rain", columns of code glyphs falling vertically like in the Matrix, but in the
// brand colors (violet, cyan, indigo) and almost transparent, so it decorates the page without competing with the text.
// Home page only (AiaShell codeRain prop). One fixed canvas behind the page (AiaShell puts the content above it). It is deliberately cheap: ~24 frames per second, a fixed
// glyph grid, fewer columns on phones, a device-pixel-ratio cap, paused while the tab is hidden, and not drawn at all when the
// visitor asks for reduced motion.
// Two variants: 'page' (the Aia site: one fixed canvas over the whole window) and 'edges' (the CDC home hero: a fainter rain that fills ONLY the two side margins
// next to the 1280px content column, fading out toward the text, so it never covers a heading, a button or the poster window; narrow screens, where there
// is no free margin, get no rain at all). Trails come from fading the canvas toward transparent each frame, so the page behind shows through.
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

const CONTENT_MAX = 1280; // the hero's content column (HeroSection.module.css .wrap)
const EDGE_MAX = 240; // widest rain strip on each side, in CSS pixels

export default function AiaCodeRain({ variant = 'page' }: { variant?: 'page' | 'edges' }) {
  const edges = variant === 'edges';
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
      const host = edges ? canvas.parentElement?.getBoundingClientRect() : null;
      width = host ? host.width : window.innerWidth;
      height = host ? host.height : window.innerHeight;
      cell = width < 640 ? 26 : 22; // fewer, wider columns on phones
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = `600 ${cell - 6}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const rows = Math.ceil(height / cell);
      // Edges: only the free margins beside the content column; the strip fades toward the text (mask), so its inner edge is soft.
      const strip = edges ? Math.min(EDGE_MAX, Math.floor((width - CONTENT_MAX) / 2) - 8) : width;
      const inStrip = (x: number) => !edges || (strip >= cell && (x < strip || x > width - strip));
      if (edges) {
        const pct = width > 0 ? Math.max(strip, 0) / width * 100 : 0;
        canvas.style.maskImage = `linear-gradient(90deg, #000 0, #000 ${pct * 0.45}%, transparent ${pct}%, transparent ${100 - pct}%, #000 ${100 - pct * 0.45}%, #000 100%)`;
        canvas.style.webkitMaskImage = canvas.style.maskImage;
      }
      columns = Array.from({ length: Math.ceil(width / cell) }, (_, i) => ({
        x: i * cell + cell / 2,
        row: -Math.random() * rows, // start above the screen at different heights, so the columns do not fall in step
        speed: 5 + Math.random() * 8, // rows per second
        color: Math.floor(Math.random() * COLORS.light.length),
      })).filter((col) => inStrip(col.x));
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
    // The hero grows and shrinks with its content (fonts, images, language): follow the host box, not only the window.
    const observer = edges && canvas.parentElement && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (observer && canvas.parentElement) observer.observe(canvas.parentElement);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      observer?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, edges]);

  if (!enabled) return null;
  // Behind the page (z-0, content is z-10), never catches a click, hidden from screen readers; the CSS opacity keeps it faint.
  const cls = edges ? 'pointer-events-none absolute inset-0 z-[1] h-full w-full opacity-[0.3] dark:opacity-[0.28]' : 'pointer-events-none fixed inset-0 z-0 h-full w-full opacity-[0.45] dark:opacity-40';
  return <canvas ref={canvasRef} aria-hidden className={cls} data-testid={edges ? 'home-code-rain' : 'aia-code-rain'} />;
}
