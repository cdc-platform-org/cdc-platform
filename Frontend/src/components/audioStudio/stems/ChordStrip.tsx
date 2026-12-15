/**
 * The chord lane above the stem waveforms: the recognised chords as blocks on the same time axis (Am, F, C, G ...), the
 * chord that is playing now, and the next one. The names follow the key change: shift the stems up two semitones and
 * Am reads Bm, spelled with sharps or flats to suit the new key. The lane is time-scaled with the speed, like the waveforms.
 * Not here: recognising the chords (engine/chords.ts), the playhead (StemMixerPanel.tsx moves every [data-playhead]).
 */
import { useMemo } from 'react';
import { Loader2 } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { chordAt, chordName, prefersFlats, type ChordAnalysis } from '../engine/chords';
import { transposeKey } from '../engine/units';

interface Props {
  analysis: ChordAnalysis | null;
  analyzing: boolean;
  /** The key change the stems are currently rendered with. */
  semitones: number;
  /** The speed the stems are currently rendered with (the lane is on the stretched timeline). */
  speed: number;
  /** Length of the timeline the waveforms show, seconds. */
  duration: number;
  /** Seconds of that timeline playing now (refreshed a few times a second). */
  position: number;
}

export default function ChordStrip({ analysis, analyzing, semitones, speed, duration, position }: Props) {
  const { t } = useTranslation('audioStudioPro');
  const flats = useMemo(() => prefersFlats(analysis?.key ? transposeKey(analysis.key.key, semitones) : null), [analysis, semitones]);
  const segments = analysis?.segments ?? [];
  const name = (root: number, quality: 'maj' | 'min') => chordName(root, quality, semitones, flats);

  const originalTime = position * speed;
  const now = chordAt(segments, originalTime);
  const upcoming = segments.find((s) => s.start > originalTime) ?? null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[17rem_1fr] gap-2 lg:gap-4 items-center py-3 border-b border-cdc-border" data-testid="chord-strip">
      <div className="flex items-center gap-3">
        <div>
          <div className="text-xs font-bold text-cdc-muted">{t('chords.title')}</div>
          <div className="text-3xl font-black text-cdc-ink tabular-nums leading-none mt-1" data-testid="chord-now" aria-live="off">{now ? name(now.root, now.quality) : '–'}</div>
        </div>
        {upcoming && <div className="text-xs text-cdc-muted font-bold">{t('chords.next')} <span className="text-cdc-ink text-sm" data-testid="chord-next">{name(upcoming.root, upcoming.quality)}</span></div>}
      </div>
      <div className="relative h-10 rounded-lg bg-cdc-bg border border-cdc-border overflow-hidden" role="img" aria-label={t('chords.aria', { count: segments.length })}>
        {analyzing && <div className="absolute inset-0 flex items-center justify-center gap-2 text-xs text-cdc-muted"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t('chords.analyzing')}</div>}
        {!analyzing && segments.length === 0 && <div className="absolute inset-0 flex items-center justify-center text-xs text-cdc-muted" data-testid="chords-none">{t('chords.none')}</div>}
        {duration > 0 && segments.map((seg, i) => {
          const left = (seg.start / speed / duration) * 100;
          const width = ((seg.end - seg.start) / speed / duration) * 100;
          return (
            <div
              key={`${seg.start}-${i}`}
              className={`absolute top-0 bottom-0 flex items-center justify-center overflow-hidden border-l border-cdc-border text-[11px] font-extrabold ${seg.quality === 'min' ? 'bg-sky-100 text-sky-900' : 'bg-violet-100 text-violet-900'} ${seg === now ? 'ring-2 ring-inset ring-cdc-primary' : ''}`}
              style={{ left: `${left}%`, width: `${width}%` }}
              title={name(seg.root, seg.quality)}
              data-testid="chord-block"
            >
              {width > 2.2 ? name(seg.root, seg.quality) : ''}
            </div>
          );
        })}
        <div className="absolute top-0 bottom-0 left-0 w-0.5 bg-cdc-ink pointer-events-none" data-playhead aria-hidden />
      </div>
    </div>
  );
}
