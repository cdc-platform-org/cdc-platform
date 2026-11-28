// The little "now playing" equalizer of the status pill (the Spotify cue): four rounded bars that dance
// while Aia listens, thinks or speaks and rest low when she is ready. The motion is the `aia-eq`
// keyframes of the page (pages/dashboard/aia-demo.tsx), which are switched off for "reduce motion".
// The colour follows the surrounding text colour (currentColor).

const DELAYS = ['0ms', '180ms', '90ms', '270ms'];

export default function EqBars({ active, className = '' }: { active: boolean; className?: string }) {
  return (
    <span aria-hidden="true" className={`inline-flex h-3.5 items-end gap-[2.5px] ${className}`}>
      {DELAYS.map((delay) => (
        <i
          key={delay}
          className={`block h-full w-[3px] origin-bottom rounded-full bg-current ${active ? 'aia-eq' : ''}`}
          style={active ? { animationDelay: delay } : { transform: 'scaleY(0.32)' }}
        />
      ))}
    </span>
  );
}
