// The animated voice orb of the Aia stage demo (Canvas 2D, no libraries): an organic
// "plasma" sphere - a soft bloom, four layered contours that deform with a few slow harmonics,
// a luminous core and a glass rim, ringed by a thin orbit with three tiny satellites - whose colour and
// motion follow the conversation state, in the CDC logo's colours
//   ready (slow breathing, cyan + violet) -> listening (cyan, ripples) -> thinking (indigo + magenta, faster flow) -> speaking (violet + magenta + cyan, ripples, pulses with the voice).
// While Aia speaks the pulse follows the real loudness of the audio being played (levelRef, see
// useAiaDemo.ts). The orb itself is a button (a click toggles the microphone). With "reduce motion"
// on it draws a still frame per state. The state is also exposed as data-state.
import { MutableRefObject, useEffect, useRef } from 'react';
import { OrbState } from './useAiaDemo';

type Rgb = [number, number, number];
interface Palette {
  primary: Rgb;
  secondary: Rgb;
  tertiary: Rgb;
}

const CYAN: Rgb = [34, 211, 238];
const INDIGO: Rgb = [99, 102, 241];
const SKY: Rgb = [103, 232, 249];
const VIOLET: Rgb = [139, 92, 246];
const MAGENTA: Rgb = [217, 70, 239];

const PALETTE: Record<OrbState, Palette> = {
  ready: { primary: CYAN, secondary: VIOLET, tertiary: SKY },
  listening: { primary: CYAN, secondary: SKY, tertiary: SKY },
  thinking: { primary: INDIGO, secondary: MAGENTA, tertiary: SKY },
  speaking: { primary: VIOLET, secondary: MAGENTA, tertiary: CYAN },
};
const SPEED: Record<OrbState, number> = { ready: 0.016, listening: 0.032, thinking: 0.044, speaking: 0.036 };

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const mix = (from: Rgb, to: Rgb, k: number): Rgb => [lerp(from[0], to[0], k), lerp(from[1], to[1], k), lerp(from[2], to[2], k)];
const rgba = (c: Rgb, a: number) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${Math.max(0, Math.min(1, a))})`;

const LAYERS = [
  { useSecondary: false, freqA: 3, freqB: 5, speed: 1.0, scale: 1.02, alpha: 0.22, stroke: 0.45 },
  { useSecondary: false, freqA: 4, freqB: 6, speed: -1.3, scale: 0.98, alpha: 0.18, stroke: 0.42 },
  { useSecondary: true, freqA: 2, freqB: 5, speed: 1.5, scale: 0.94, alpha: 0.2, stroke: 0.48 },
  { useSecondary: false, freqA: 5, freqB: 3, speed: -0.9, scale: 0.9, alpha: 0.14, stroke: 0.35 },
];

interface Props {
  state: OrbState;
  levelRef: MutableRefObject<number>;
  /** Accessible name of the orb button. */
  label: string;
  /** Small hint shown on hover/focus ("click for the microphone"). */
  hint: string;
  onClick: () => void;
  disabled?: boolean;
}

export default function VoiceOrb({ state, levelRef, label, hint, onClick, disabled }: Props) {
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
    let clock = 0;
    let energy = 0;

    const fit = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      size = Math.max(1, rect.width);
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = () => {
      const s = stateRef.current;
      const target = PALETTE[s];
      const k = reduced ? 1 : 0.05; // colours glide from state to state
      const c = colorsRef.current;
      colorsRef.current = { primary: mix(c.primary, target.primary, k), secondary: mix(c.secondary, target.secondary, k), tertiary: mix(c.tertiary, target.tertiary, k) };
      const { primary, secondary, tertiary } = colorsRef.current;

      if (!reduced) clock += SPEED[s];
      energy += ((reduced ? 0 : levelRef.current) - energy) * 0.14;
      const cx = size / 2;
      const cy = size / 2;
      const baseR = size * 0.3;
      const radius = baseR + energy * size * 0.07 + Math.sin(clock * 1.2) * size * 0.01;

      ctx.clearRect(0, 0, size, size);

      // 1. atmospheric bloom
      const bloomR = radius * (1.72 + energy * 0.35);
      const bloom = ctx.createRadialGradient(cx, cy, radius * 0.2, cx, cy, bloomR);
      bloom.addColorStop(0, rgba(tertiary, 0.26 + energy * 0.18));
      bloom.addColorStop(0.48, rgba(primary, 0.12 + energy * 0.12));
      bloom.addColorStop(0.75, rgba(secondary, 0.06 + energy * 0.06));
      bloom.addColorStop(1, 'rgba(6,5,26,0)');
      ctx.fillStyle = bloom;
      ctx.beginPath();
      ctx.arc(cx, cy, bloomR, 0, Math.PI * 2);
      ctx.fill();

      // 2. ripples while listening or speaking
      if (s === 'listening' || s === 'speaking') {
        for (let r = 0; r < 2; r++) {
          const phase = reduced ? r * 0.5 : (clock * 0.38 + r * 0.5) % 1;
          ctx.strokeStyle = rgba(r === 0 ? primary : secondary, (1 - phase) * (0.28 + energy * 0.35));
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.arc(cx, cy, radius + 4 + phase * (size * 0.13 + energy * size * 0.09), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // 2b. the orbit: one hairline ring with three satellites in the logo colours (still when motion is reduced)
      const orbitR = radius * 1.34;
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, orbitR, 0, Math.PI * 2);
      ctx.stroke();
      [primary, secondary, tertiary].forEach((rgb, k) => {
        const angle = (reduced ? 0 : clock * 0.5) + (k * Math.PI * 2) / 3 - 0.9;
        const px = cx + Math.cos(angle) * orbitR;
        const py = cy + Math.sin(angle) * orbitR;
        ctx.fillStyle = rgba(rgb, 0.22 + energy * 0.2);
        ctx.beginPath();
        ctx.arc(px, py, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rgba(rgb, 0.95);
        ctx.beginPath();
        ctx.arc(px, py, 2.4, 0, Math.PI * 2);
        ctx.fill();
      });

      // 3. four layered plasma contours
      LAYERS.forEach((layer, idx) => {
        const rgb = layer.useSecondary ? secondary : idx === 1 ? tertiary : primary;
        const deform = size * (0.009 + energy * (0.05 + idx * 0.007)) + (s === 'thinking' ? size * 0.017 : 0);
        ctx.beginPath();
        for (let i = 0; i <= 96; i++) {
          const theta = (i / 96) * Math.PI * 2;
          const w1 = Math.sin(theta * layer.freqA + clock * layer.speed + idx) * deform;
          const w2 = Math.cos(theta * layer.freqB - clock * layer.speed * 0.75) * deform * 0.55;
          const rad = radius * layer.scale + w1 + w2;
          const x = cx + Math.cos(theta) * rad;
          const y = cy + Math.sin(theta) * rad;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        const grad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
        grad.addColorStop(0, rgba(rgb, layer.alpha + energy * 0.12));
        grad.addColorStop(1, rgba(secondary, layer.alpha * 0.45));
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.strokeStyle = rgba(rgb, layer.stroke + energy * 0.25);
        ctx.lineWidth = 1.15;
        ctx.stroke();
      });

      // 4. luminous core
      const ox = Math.cos(clock * 0.9) * (size * 0.023 + energy * size * 0.03);
      const oy = Math.sin(clock * 1.1) * (size * 0.023 + energy * size * 0.03);
      const core = ctx.createRadialGradient(cx - radius * 0.22 + ox, cy - radius * 0.24 + oy, 4, cx, cy, radius * 0.92);
      core.addColorStop(0, `rgba(255,255,255,${0.42 + energy * 0.22})`);
      core.addColorStop(0.28, rgba(tertiary, 0.46));
      core.addColorStop(0.62, rgba(primary, 0.34));
      core.addColorStop(0.88, rgba(secondary, 0.24));
      core.addColorStop(1, 'rgba(6,5,26,0.45)');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 0.84, 0, Math.PI * 2);
      ctx.fill();

      // 5. glass rim
      ctx.strokeStyle = `rgba(255,255,255,${0.14 + energy * 0.16})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 0.84, 0, Math.PI * 2);
      ctx.stroke();

      if (!reduced) raf = requestAnimationFrame(draw);
    };

    redrawRef.current = draw;
    fit();
    const observer =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            fit();
            if (reduced) draw();
          })
        : null;
    observer?.observe(canvas);
    if (reduced) draw();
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
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-testid="voice-orb"
      data-state={state}
      aria-label={label}
      // The size follows the window height as well (a 768px laptop must still see the whole card).
      className="group relative mx-auto my-1 block aspect-square w-[clamp(170px,28vh,290px)] rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-aia-cyan/70 disabled:cursor-wait"
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden="true" />
      <span className="pointer-events-none absolute inset-x-0 bottom-2 text-center text-[11px] font-medium text-aia-mute opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100">
        {hint}
      </span>
    </button>
  );
}
