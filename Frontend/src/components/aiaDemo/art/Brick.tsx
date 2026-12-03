// Vector Lego bricks of the Aia stage page: the numbered badge of a module row (BrickBadge) and the
// three-brick stack that is the cover of the course header (BrickStack). Pure SVG, flat colours with a
// soft glossy cap, no images - so they stay crisp at any size and in any theme. The colours are passed
// in (the stage palette lives in tailwind.config.js, `aia`); the mark of the top bar is in AiaMark.tsx,
// the big floating bricks behind the orb are in AiaCover.tsx.
import { useId } from 'react';

/** A stud row on top of a brick: as many 14px studs as fit, centred. */
function studs(x: number, y: number, w: number): Array<{ cx: number; y: number }> {
  const count = Math.max(1, Math.floor(w / 24));
  const gap = w / count;
  return Array.from({ length: count }, (_, i) => ({ cx: x + gap * (i + 0.5), y }));
}

interface BrickProps {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
}

/** One brick: studs, body, a lighter cap and a darker foot. Drawn upper bricks after lower ones. */
export function Brick({ x, y, w, h, fill }: BrickProps) {
  const r = Math.min(9, h / 3);
  return (
    <g>
      {studs(x, y - 6, w).map((s) => (
        <rect key={s.cx} x={s.cx - 7} y={s.y} width={14} height={8} rx={3.5} fill={fill} opacity={0.82} />
      ))}
      <rect x={x} y={y} width={w} height={h} rx={r} fill={fill} />
      <path d={`M${x} ${y + h * 0.45} V${y + r} a${r} ${r} 0 0 1 ${r} -${r} H${x + w - r} a${r} ${r} 0 0 1 ${r} ${r} V${y + h * 0.45} Z`} fill="#fff" opacity={0.2} />
      <rect x={x} y={y + h - 5} width={w} height={5} rx={2.5} fill="#06051A" opacity={0.18} />
    </g>
  );
}

/** The number badge of a module row: one brick with a stud on top and the (1-based) number on it. */
export function BrickBadge({ n, color, className = 'h-9 w-9' }: { n: number; color: string; className?: string }) {
  return (
    <svg viewBox="0 0 36 38" className={className} aria-hidden="true" focusable="false">
      <rect x={12} y={1} width={12} height={8} rx={3.5} fill={color} opacity={0.8} />
      <rect x={2} y={6} width={32} height={30} rx={9} fill={color} />
      <path d="M2 18 V15 a9 9 0 0 1 9 -9 H25 a9 9 0 0 1 9 9 V18 Z" fill="#fff" opacity={0.22} />
      <rect x={2} y={31} width={32} height={5} rx={2.5} fill="#06051A" opacity={0.16} />
      <text x={18} y={26} textAnchor="middle" fontSize={14} fontWeight={700} fill="#06051A">
        {n}
      </text>
    </svg>
  );
}

/** The cover of the course header: a small stack of three bricks in the three logo colours. */
export function BrickStack({ className = 'h-28 w-28' }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={`${id}-shadow`} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#8B5CF6" stopOpacity="0.5" />
          <stop offset="1" stopColor="#8B5CF6" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx={60} cy={110} rx={50} ry={8} fill={`url(#${id}-shadow)`} />
      <Brick x={12} y={78} w={96} h={28} fill="#8B5CF6" />
      <Brick x={24} y={50} w={72} h={28} fill="#22D3EE" />
      <Brick x={38} y={22} w={44} h={28} fill="#E879F9" />
    </svg>
  );
}
