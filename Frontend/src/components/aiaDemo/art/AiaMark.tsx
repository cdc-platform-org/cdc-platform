// The brand mark of the Aia stage page's top bar: a vector Lego brick (two studs on a rounded body)
// in the logo gradient - cyan, violet, magenta - with a glossy cap. A fresh gradient id per instance
// (useId), so two marks on one page never share or lose a <defs>. The wordmark itself is text in
// AiaDemoHeader.tsx.
import { useId } from 'react';

export default function AiaMark({ className = 'h-8 w-8' }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}-g`} x1="4" y1="4" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#22D3EE" />
          <stop offset="0.55" stopColor="#8B5CF6" />
          <stop offset="1" stopColor="#D946EF" />
        </linearGradient>
      </defs>
      <rect x={6} y={3} width={8} height={7} rx={3} fill={`url(#${id}-g)`} opacity={0.85} />
      <rect x={18} y={3} width={8} height={7} rx={3} fill={`url(#${id}-g)`} opacity={0.85} />
      <rect x={3} y={8} width={26} height={21} rx={7} fill={`url(#${id}-g)`} />
      <path d="M3 18 V15 a7 7 0 0 1 7 -7 H22 a7 7 0 0 1 7 7 V18 Z" fill="#fff" opacity={0.22} />
      <circle cx={16} cy={20} r={3.4} fill="#06051A" opacity={0.85} />
    </svg>
  );
}
