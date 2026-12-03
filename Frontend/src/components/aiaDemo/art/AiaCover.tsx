// The "cover art" behind the voice orb on the left card of the Aia stage page, drawn as one vector
// scene in the CDC logo's world: three soft neon glows (cyan, violet, magenta), a perspective grid floor
// that runs to a vanishing point (the neon floor of the logo), a few stars and four small Lego bricks
// that float slowly (`aia-float`, defined in pages/dashboard/aia-demo.tsx and off for "reduce motion").
// It is decoration only (aria-hidden) and fades out towards the bottom so the text below stays clean.
import { useId } from 'react';
import { Brick } from './Brick';

const VANISH = { x: 240, y: 212 };
const BOTTOM = 400;
const FLOOR_X = [-320, -200, -100, -20, 60, 140, 190, 240, 290, 340, 420, 500, 580, 680, 800];
// Each line runs from the vanishing point to where it leaves the picture (the bottom or a side edge), never beyond the 480x400 box.
const FLOOR_ENDS = FLOOR_X.map((x) => {
  const dx = x - VANISH.x;
  const t = Math.abs(dx) > VANISH.x ? VANISH.x / Math.abs(dx) : 1;
  return { x: Math.round(VANISH.x + dx * t), y: VANISH.y + (BOTTOM - VANISH.y) * t };
});
const FLOOR_Y = [1, 2, 3, 4, 5, 6, 7].map((k) => VANISH.y + (BOTTOM - VANISH.y) * (k / 7) ** 2);
const STARS: Array<[number, number, number]> = [
  [34, 60, 1.4], [96, 34, 1], [168, 70, 1.2], [214, 22, 1], [308, 46, 1.4], [352, 98, 1], [432, 40, 1.2], [452, 120, 1],
  [58, 176, 1], [412, 204, 1.3], [128, 138, 0.9], [330, 150, 0.9],
];
const BRICKS = [
  { x: 52, y: 112, w: 46, h: 22, rot: -14, fill: '#22D3EE', delay: '0s', opacity: 0.85 },
  { x: 396, y: 136, w: 40, h: 20, rot: 12, fill: '#A78BFA', delay: '-1.6s', opacity: 0.85 },
  { x: 84, y: 232, w: 30, h: 16, rot: 9, fill: '#E879F9', delay: '-3.1s', opacity: 0.7 },
  { x: 372, y: 52, w: 28, h: 14, rot: -8, fill: '#38BDF8', delay: '-2.2s', opacity: 0.7 },
];

export default function AiaCover({ className = '' }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 480 400"
      preserveAspectRatio="xMidYMin slice"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={{ maskImage: 'linear-gradient(to bottom, #000 55%, transparent 100%)', WebkitMaskImage: 'linear-gradient(to bottom, #000 55%, transparent 100%)' }}
    >
      <defs>
        <radialGradient id={`${id}-cyan`} cx="110" cy="90" r="200" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#22D3EE" stopOpacity="0.34" />
          <stop offset="1" stopColor="#22D3EE" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-violet`} cx="392" cy="70" r="220" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#8B5CF6" stopOpacity="0.42" />
          <stop offset="1" stopColor="#8B5CF6" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-magenta`} cx="240" cy="330" r="230" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#D946EF" stopOpacity="0.22" />
          <stop offset="1" stopColor="#D946EF" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-floor`} x1="0" y1={VANISH.y} x2="0" y2={BOTTOM} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#22D3EE" stopOpacity="0" />
          <stop offset="0.35" stopColor="#8B5CF6" stopOpacity="0.5" />
          <stop offset="1" stopColor="#D946EF" stopOpacity="0.55" />
        </linearGradient>
      </defs>

      <rect width="480" height="400" fill={`url(#${id}-cyan)`} />
      <rect width="480" height="400" fill={`url(#${id}-violet)`} />
      <rect width="480" height="400" fill={`url(#${id}-magenta)`} />

      <g stroke={`url(#${id}-floor)`} strokeWidth="1" fill="none">
        {FLOOR_ENDS.map((end) => (
          <line key={`${end.x}-${end.y}`} x1={VANISH.x} y1={VANISH.y} x2={end.x} y2={end.y} />
        ))}
        {FLOOR_Y.map((y) => (
          <line key={y} x1="0" y1={y} x2="480" y2={y} />
        ))}
      </g>

      <g fill="#CFFAFE">
        {STARS.map(([x, y, r]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r={r} opacity={0.55} />
        ))}
      </g>

      {BRICKS.map((b) => (
        <g key={b.fill} className="aia-float" style={{ animationDelay: b.delay }} opacity={b.opacity}>
          <g transform={`translate(${b.x} ${b.y}) rotate(${b.rot} ${b.w / 2} ${b.h / 2})`}>
            <Brick x={0} y={0} w={b.w} h={b.h} fill={b.fill} />
          </g>
        </g>
      ))}
    </svg>
  );
}
