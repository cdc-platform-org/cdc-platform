// A small 16:9 preview of one slide as it will look in the rendered video (same four kinds as the backend's slideSvg.ts).
import type { TutorialSlide } from '../../../services/adminVideoTutorialService';

const LABEL: Record<TutorialSlide['kind'], string> = { title: '', bullets: 'KEY TAKEAWAYS', steps: 'STEPS', callout: 'TIP' };

export default function SlidePreview({ slide, index, count }: { slide: TutorialSlide; index: number; count: number }) {
  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-gradient-to-br from-[#0A0F24] via-[#1E1B4B] to-[#0E4A5C] p-[6%] text-white select-none" aria-label={`Slide ${index + 1}`}>
      <span className="absolute right-[4%] top-[5%] text-[9px] text-slate-400">{index + 1}/{count}</span>
      {slide.kind === 'title' ? (
        <div className="flex h-full flex-col justify-center">
          <p className="text-[clamp(14px,3.2vw,26px)] font-bold leading-tight">{slide.title}</p>
          <span className="mt-2 h-1 w-10 rounded bg-cyan-400" />
          {slide.bullets[0] && <p className="mt-2 text-[10px] text-slate-300">{slide.bullets[0]}</p>}
        </div>
      ) : (
        <div className="space-y-1.5">
          <p className="text-[8px] font-bold tracking-widest text-cyan-400">{LABEL[slide.kind]}</p>
          <p className="text-[clamp(11px,2.2vw,17px)] font-bold leading-tight">{slide.title}</p>
          {slide.kind === 'callout' ? (
            <div className="rounded-md border-l-4 border-cyan-400 bg-white/10 p-2 text-[10px] leading-snug">{slide.bullets.join(' ')}</div>
          ) : (
            <ul className="space-y-1">
              {slide.bullets.map((b, i) => (
                <li key={i} className="flex items-start gap-1.5 text-[10px] leading-snug">
                  <span className={`mt-px flex h-3 w-3 shrink-0 items-center justify-center rounded-full text-[7px] font-bold ${slide.kind === 'steps' ? 'bg-violet-600' : 'bg-cyan-400'}`}>{slide.kind === 'steps' ? i + 1 : ''}</span>
                  {b}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="absolute inset-x-[8%] bottom-[8%] rounded bg-slate-950/70 px-2 py-1 text-center text-[8px] text-slate-200">{slide.narration.split(/(?<=[.!?])\s/)[0].slice(0, 90)}</div>
    </div>
  );
}
