// What InteractiveVideoPlayer.tsx draws over a lesson video in time with the voice: the caption line and the small callout card (key term,
// takeaway or the source a slide is based on). Neither stops the video. The card is a one-line pill over the slide's header strip; it goes
// away by itself, can be closed, and opens on a click to show the definition / excerpt, then stays until closed or until the next card.
// A phone's small picture has no room for that text between the pill and the captions: there it opens under the video (CalloutBelow).
// Text sizes follow the player's width (cqw), so they grow in fullscreen. Which line/card belongs to a moment: overlayCues.ts.
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import { BookOpen, ChevronDown, KeyRound, Lightbulb, X } from 'lucide-react';
import { CalloutKind, CaptionCue, VideoCallout, calloutAt, captionAt } from './overlayCues';

export function CaptionLine({ captions, time, language }: { captions: CaptionCue[]; time: number; language?: string }) {
  const cue = captionAt(captions, time);
  if (!cue) return null;
  return (
    <p lang={language} data-testid="player-caption" className="pointer-events-none mx-auto mb-1 w-fit max-w-[96%] rounded-lg bg-slate-950/80 px-2 py-0.5 text-center text-sm font-medium leading-snug text-white sm:mb-2 sm:max-w-[82%] sm:px-3 sm:py-1"
      style={{ fontSize: 'clamp(0.75rem, 2.2cqw, 2.25rem)' }}>
      {cue.text}
    </p>
  );
}

const KIND: Record<CalloutKind, { icon: typeof BookOpen; label: string }> = {
  term: { icon: KeyRound, label: 'calloutTerm' },
  takeaway: { icon: Lightbulb, label: 'calloutTakeaway' },
  source: { icon: BookOpen, label: 'calloutSource' },
};

export interface ShownCallout { card: VideoCallout; reading: boolean; toggle: () => void; close: () => void }

/** The card on screen now (null: none) and what the learner did with it. */
export function useCallout(callouts: VideoCallout[] | undefined, time: number): ShownCallout | null {
  // Belongs to one list: another language or voice brings its own cards, so what was opened or closed before no longer applies.
  const [touched, setTouched] = useState<{ list?: VideoCallout[]; open: number; closed: number[] }>({ open: -1, closed: [] });
  if (!callouts?.length) return null;
  const { open, closed } = touched.list === callouts ? touched : { open: -1, closed: [] as number[] };
  const now = calloutAt(callouts, time);
  // An opened card outlives its time, until the next one comes or the learner goes back to before it.
  const reading = open >= 0 && time >= callouts[open].start && (now < 0 || now === open);
  const index = reading ? open : now;
  if (index < 0 || closed.includes(index)) return null;
  return {
    card: callouts[index],
    reading,
    toggle: () => setTouched({ list: callouts, open: reading ? -1 : index, closed }),
    close: () => setTouched({ list: callouts, open: -1, closed: [...closed, index] }),
  };
}

function CalloutText({ card, language }: { card: VideoCallout; language?: string }) {
  const { t } = useTranslation('videoTutorial');
  return (
    <>
      <p lang={language}>{card.text}</p>
      {card.source && card.kind !== 'source' && <p className="mt-1 text-[11px] text-cyan-200">{t('calloutFrom', { title: card.source })}</p>}
    </>
  );
}

export function CalloutCard({ shown, language }: { shown: ShownCallout; language?: string }) {
  const { t } = useTranslation('videoTutorial');
  const { card, reading, toggle, close } = shown;
  const { icon: Icon, label } = KIND[card.kind];
  return (
    <div data-testid="player-callout" className="pointer-events-auto flex max-h-full min-h-0 w-fit max-w-full flex-col overflow-hidden rounded-xl border border-cyan-300/30 bg-slate-950/85 text-white shadow-lg backdrop-blur sm:max-w-md">
      <div className="flex shrink-0 items-center">
        <button type="button" aria-expanded={reading} onClick={toggle}
          className="flex min-w-0 items-center gap-2 py-1.5 pl-2.5 text-left focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-white">
          <Icon className="h-4 w-4 shrink-0 text-cyan-300" aria-hidden />
          <span className="min-w-0">
            <span className="sr-only text-[10px] font-bold uppercase leading-tight tracking-wide text-cyan-200 sm:not-sr-only sm:block">{t(label)}</span>
            <span lang={language} className={`block text-xs font-semibold leading-snug ${reading ? 'truncate sm:line-clamp-2 sm:whitespace-normal' : 'truncate'}`}>{card.title}</span>
          </span>
          <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-slate-300 ${reading ? 'rotate-180' : ''}`} aria-hidden />
        </button>
        <button type="button" onClick={close} aria-label={t('calloutClose')} className="shrink-0 px-2 py-1.5 text-slate-300 hover:text-white focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-white sm:p-2">
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      {reading && (
        // On a phone only in fullscreen, where the picture leaves room (the text under the video is not visible then).
        <div tabIndex={0} data-testid="player-callout-text" className="hidden min-h-0 overflow-y-auto border-t border-white/10 px-3 py-2 text-xs leading-relaxed text-slate-100 sm:block [:fullscreen_&]:block">
          <CalloutText card={card} language={language} />
        </div>
      )}
    </div>
  );
}

/** The opened card's text on a phone, under the video. */
export function CalloutBelow({ shown, language }: { shown: ShownCallout; language?: string }) {
  if (!shown.reading) return null;
  return (
    <div data-testid="player-callout-text" className="mt-2 rounded-xl border border-cyan-300/30 bg-slate-950 px-3 py-2 text-sm leading-relaxed text-slate-100 sm:hidden">
      <p lang={language} className="mb-1 font-semibold text-white">{shown.card.title}</p>
      <CalloutText card={shown.card} language={language} />
    </div>
  );
}
