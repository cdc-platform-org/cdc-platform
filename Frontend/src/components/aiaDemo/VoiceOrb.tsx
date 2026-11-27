// The animated voice orb of the Aia stage demo (Canvas 2D, no libraries): a soft
// glowing sphere whose colour and motion follow the conversation state
//   ready (slow breathing) -> listening (ripples) -> thinking (orbiting dots) -> speaking (pulses with the voice).
// While Aia speaks the pulse follows the real loudness of the audio being played
// (levelRef, see useAiaDemo.ts). With "reduce motion" on, it draws a still frame
// per state instead of animating. The state is also exposed as data-state.
import { MutableRefObject, useEffect, useRef } from 'react';
import { OrbState } from './useAiaDemo';

type Rgb = [number, number, number];
interface Palette {
  core: Rgb;
  edge: Rgb;
  glow: Rgb;
}

const PALETTE: Record<OrbState, Palette> = {
  ready: { core: [129, 140, 248], edge: [67, 56, 202], glow: [34, 211, 238] },
  listening: { core: [52, 211, 153], edge: [13, 148, 136], glow: [45, 212, 191] },
  thinking: { core: [192, 132, 252], edge: [126, 34, 206], glow: [232, 121, 249] },
  speaking: { core: [103, 232, 249], edge: [37, 99, 235], glow: [56, 189, 248] },
};

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const mix = (from: Rgb, to: Rgb, k: number): Rgb => [lerp(from[0], to[0], k), lerp(from[1], to[1], k), lerp(from[2], to[2], k)];
const rgba = (c: Rgb, a: number) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;

interface Props {
  state: OrbState;
  levelRef: MutableRefObject<number>;
  label: string;
}

export default function VoiceOrb({ state, levelRef, label }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<OrbState>(state);
  stateRef.current = state;
  const colorsRef = useRef<Palette>(PALETTE[state]);
  const redrawRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let size = 0;

    const fit = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      size = Math.max(1, rect.width);
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (time: number) => {
      const s = stateRef.current;
      const target = PALETTE[s];
      const k = reduced ? 1 : 0.06; // colours glide from state to state
      const c = colorsRef.current;
      colorsRef.current = { core: mix(c.core, target.core, k), edge: mix(c.edge, target.edge, k), glow: mix(c.glow, target.glow, k) };
      const { core, edge, glow } = colorsRef.current;

      const t = reduced ? 0 : time / 1000;
      const level = reduced ? 0 : levelRef.current;
      const cx = size / 2;
      const cy = size / 2;
      const base = size * 0.25;
      const breathe = 0.5 + 0.5 * Math.sin(t * (s === 'ready' ? 1.1 : 2.2));
      const amp = s === 'speaking' ? 0.05 + level * 0.3 : s === 'listening' ? 0.07 : s === 'thinking' ? 0.06 : 0.03;
      const radius = base * (1 + (s === 'speaking' ? level * 0.12 : breathe * 0.04));

      ctx.clearRect(0, 0, size, size);

      // soft glow behind everything
      const glowGradient = ctx.createRadialGradient(cx, cy, radius * 0.3, cx, cy, size * 0.5);
      glowGradient.addColorStop(0, rgba(glow, 0.32 + 0.22 * (s === 'speaking' ? level : breathe)));
      glowGradient.addColorStop(1, rgba(glow, 0));
      ctx.fillStyle = glowGradient;
      ctx.fillRect(0, 0, size, size);

      // ripples while listening
      if (s === 'listening') {
        for (let i = 0; i < 3; i++) {
          const phase = reduced ? i / 3 : (t * 0.5 + i / 3) % 1;
          ctx.beginPath();
          ctx.arc(cx, cy, radius * (1.15 + phase * 0.6), 0, Math.PI * 2);
          ctx.strokeStyle = rgba(glow, 0.5 * (1 - phase));
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }

      // the orb: a closed curve whose radius wobbles with a few slow sine waves
      const points = 80;
      ctx.beginPath();
      for (let i = 0; i <= points; i++) {
        const a = (i / points) * Math.PI * 2;
        const wobble = Math.sin(a * 3 + t * 1.6) * 0.5 + Math.sin(a * 5 - t * 1.1) * 0.3 + Math.sin(a * 2 + t * 0.7) * 0.2;
        const r = radius * (1 + amp * wobble);
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      const body = ctx.createRadialGradient(cx - radius * 0.3, cy - radius * 0.35, radius * 0.1, cx, cy, radius * 1.15);
      body.addColorStop(0, 'rgba(255,255,255,0.95)');
      body.addColorStop(0.25, rgba(core, 1));
      body.addColorStop(1, rgba(edge, 1));
      ctx.fillStyle = body;
      ctx.shadowColor = rgba(glow, 0.7);
      ctx.shadowBlur = size * 0.08;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // thinking: three dots orbiting the orb
      if (s === 'thinking') {
        for (let i = 0; i < 3; i++) {
          const a = t * 1.8 + (i * Math.PI * 2) / 3;
          ctx.beginPath();
          ctx.arc(cx + Math.cos(a) * radius * 1.5, cy + Math.sin(a) * radius * 1.5, size * 0.016, 0, Math.PI * 2);
          ctx.fillStyle = rgba(core, 0.95);
          ctx.fill();
        }
      }

      if (!reduced) raf = requestAnimationFrame(draw);
    };

    redrawRef.current = () => draw(0);
    fit();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { fit(); if (reduced) draw(0); }) : null;
    observer?.observe(canvas);
    if (reduced) draw(0);
    else raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, [levelRef]);

  // With reduced motion there is no loop: redraw the still frame when the state changes.
  useEffect(() => {
    redrawRef.current();
  }, [state]);

  return (
    <div data-testid="voice-orb" data-state={state} role="img" aria-label={label} className="relative mx-auto aspect-square w-full max-w-[340px]">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden="true" />
    </div>
  );
}
